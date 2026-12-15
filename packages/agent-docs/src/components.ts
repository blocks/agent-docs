import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cssVarName, tokens } from '@blocks/design-system/tokens'
import type { RootContent } from 'mdast'
import { toString as textOf } from 'mdast-util-to-string'
import { all as propDocs, groups } from '../components/props-table'
import { categories } from '../components/token-tables'
import { absoluteUrl } from '../site'
import { mcpSetups } from './setup'

/** The parts of an MDX JSX element this module reads. */
export interface JsxElement {
  type: 'mdxJsxFlowElement' | 'mdxJsxTextElement'
  name: string | null
  attributes: { type: string; name?: string; value?: unknown }[]
  children: RootContent[]
}

// Read at request time by the MCP server as well as at build time, so the
// path comes from the working directory, which is apps/docs for both.
const examplesDir = path.join(process.cwd(), 'examples')

/** A file under apps/docs/examples, as <Example> and <Source> show it. */
export function exampleSource(src: string): string {
  const file = path.resolve(examplesDir, src)
  if (!file.startsWith(examplesDir + path.sep)) throw new Error(`${src} is not under examples/`)
  return readFileSync(/*turbopackIgnore: true*/ file, 'utf8').trimEnd()
}

function stringAttribute(node: JsxElement, name: string): string | undefined {
  const value = node.attributes.find((attribute) => attribute.type === 'mdxJsxAttribute' && attribute.name === name)?.value
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`<${node.name} ${name}={…}> needs a string, which has a Markdown form`)
  return value
}

function requiredAttribute(node: JsxElement, name: string): string {
  const value = stringAttribute(node, name)
  if (!value) throw new Error(`<${node.name}> needs a string \`${name}\``)
  return value
}

const languages: Record<string, string> = { '.tsx': 'tsx', '.ts': 'ts', '.css': 'css', '.mjs': 'js', '.js': 'js', '.sh': 'sh' }

/** A fenced code block that no run of backticks in the code can close. */
function fenced(code: string, file: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map(([run]) => run.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${languages[path.extname(file)] ?? ''}\n${code}\n${fence}`
}

/** Inline code that may contain backticks. */
function code(text: string): string {
  const fence = text.includes('`') ? '``' : '`'
  return fence === '``' ? `\`\` ${text} \`\`` : `\`${text}\``
}

/** A table cell: one line, with pipes escaped (GFM unescapes them inside code too). */
const cell = (text: string) => text.replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|')

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n')
}

/** `<PropsTable of>` as a Markdown table, from the same props.json. */
function propsTableMarkdown(of: string, link: (href: string) => string): string {
  const doc = propDocs[of]
  if (!doc) throw new Error(`props.json has no component named ${of}`)
  const parts = [
    doc.props.length > 0
      ? [
          `**${code(of)} props**`,
          table(
            ['Prop', 'Type', 'Default', 'Description'],
            doc.props.map((prop) => [
              `${code(prop.name)}${prop.required ? ' (required)' : ''}`,
              code(prop.type),
              prop.default === undefined ? '—' : code(prop.default),
              prop.description,
            ]),
          ),
        ].join('\n\n')
      : `${code(of)} has no props of its own.`,
  ]
  if (doc.groups.length > 0) {
    const names = doc.groups.map((group) => {
      const target = groups[group]
      return target ? `[${target.label}](${link(target.href)})` : group
    })
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    parts.push(`Also accepts ${list}, and the native attributes of the element it renders.`)
  }
  return parts.join('\n\n')
}

/** `<ScalarTokenTables />`: every scalar token category as a table. */
function scalarTokensMarkdown(): string {
  return categories
    .map(({ key, title }) =>
      [
        `**${title}**`,
        table(
          ['Token', 'Custom property', 'Value'],
          Object.entries(tokens[key]).map(([name, value]) => [code(name), code(cssVarName(key, name)), code(String(value))]),
        ),
      ].join('\n\n'),
    )
    .join('\n\n')
}

/** `<SemanticColorTable />`: each semantic color in both themes. */
function semanticColorsMarkdown(): string {
  return [
    '**Semantic colors**',
    table(
      ['Token', 'Light', 'Dark'],
      Object.entries(tokens.colors).map(([name, value]) => [
        code(`--ds-color-${name}`),
        code(value.light),
        code(value.dark),
      ]),
    ),
  ].join('\n\n')
}

/**
 * The Markdown for one of a docs page's JSX elements. Each component the docs
 * MDX uses has a Markdown form here; an unknown one fails the build, so a new
 * component can't silently vanish from the Markdown representation.
 */
export function jsxMarkdown(node: JsxElement, link: (href: string) => string): string {
  switch (node.name) {
    case 'Example': {
      const src = requiredAttribute(node, 'src')
      const title = stringAttribute(node, 'title')
      return `**Example: ${title ?? src}** (${code(`examples/${src}`)})\n\n${fenced(exampleSource(src), src)}`
    }
    case 'Source': {
      const src = requiredAttribute(node, 'src')
      return `${code(`examples/${src}`)}:\n\n${fenced(exampleSource(src), src)}`
    }
    case 'PropsTable':
      return propsTableMarkdown(requiredAttribute(node, 'of'), link)
    case 'ScalarTokenTables':
      return scalarTokensMarkdown()
    case 'SemanticColorTable':
      return semanticColorsMarkdown()
    case 'DocsUrl': {
      const url = absoluteUrl(requiredAttribute(node, 'path'))
      return `[${url}](${url})`
    }
    case 'McpSetup':
      return mcpSetups()
        .map(({ client, file, language, code: text }) => `${client}${file ? `, in ${code(file)}` : ''}:\n\n\`\`\`${language}\n${text}\n\`\`\``)
        .join('\n\n')
    case 'kbd':
      // Inline HTML is Markdown too.
      return `<kbd>${textOf(node as Parameters<typeof textOf>[0])}</kbd>`
    default:
      throw new Error(`<${node.name}> has no Markdown form. Add one in apps/docs/agents/components.ts.`)
  }
}
