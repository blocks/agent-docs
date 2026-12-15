import type { Root, RootContent } from 'mdast'
import type { MdxFlowExpression, MdxJsxFlowElement, MdxJsxTextElement, MdxTextExpression } from 'mdast-util-mdx'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Node } from 'unist'
import { SKIP, visit } from 'unist-util-visit'
import type { PageMarkdown } from './docs.js'
import { applyEdits, type Edit, removeBlock, replaceBlock, replaceDestination, span, unnest } from './edits.js'
import { expressionText, pageMetadata } from './page-metadata.js'

/** A JSX element on a page, as its component's Markdown form reads it. */
export interface PageElement {
  /** The component's name on the page, e.g. `Example`. */
  readonly name: string
  /**
   * An attribute's text, undefined when it isn't set, and empty when it has no
   * value, as in `<Note open>`. Throws for an `{expression}` that only
   * rendering the page could evaluate.
   */
  attribute(name: string): string | undefined
  /** An attribute that must be set, and not empty. */
  required(name: string): string
  /** The element's children as Markdown. */
  children(): string
  /** An absolute URL for a link, written as the page's own links are. */
  link(url: string): string
  /** The element's syntax tree, for anything the methods above don't cover. */
  readonly node: MdxJsxFlowElement | MdxJsxTextElement
  /** The page's whole source, which the tree's offsets refer to. */
  readonly source: string
}

/** The Markdown form of a component. */
export type ComponentMarkdown = (element: PageElement) => string

export interface MdxToMarkdownOptions {
  /**
   * The Markdown form of each component the pages use, by its name in the
   * MDX. One without a form throws, so a new component can't silently vanish
   * from a page's Markdown.
   */
  components?: Readonly<Record<string, ComponentMarkdown>>
  /** Rewrites each link's and image's destination. Pass the site's `link`. */
  link?: (url: string) => string
  /** Reads the source as plain Markdown with `md`, where `<`, `{` and `import` are only text. Defaults to `mdx`. */
  format?: 'mdx' | 'md'
}

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter).freeze()
const mdx = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkFrontmatter).freeze()

type LinkNode = Extract<RootContent, { type: 'link' | 'image' | 'definition' }>

const isLink = (node: { type: string }): node is LinkNode =>
  node.type === 'link' || node.type === 'image' || node.type === 'definition'

/** What an `{expression}` is in Markdown: nothing for a comment, and its text when it's written out. */
function expressionMarkdown(node: MdxFlowExpression | MdxTextExpression): string {
  const { estree } = node.data ?? {}
  if (estree?.body.length === 0) return ''
  const text = expressionText(estree)
  if (text === undefined) {
    throw new Error(`{${node.value}} has no Markdown form. Write its value on the page, or use a component.`)
  }
  return text
}

/**
 * A docs page's MDX as Markdown: its metadata and imports removed, each
 * component replaced by its Markdown form, its links absolute, and every
 * other byte as its author wrote it.
 */
export function mdxToMarkdown(
  source: string,
  { components = {}, link = (url) => url, format = 'mdx' }: MdxToMarkdownOptions = {},
): PageMarkdown {
  const tree: Root = (format === 'md' ? markdown : mdx).parse(source)

  function editsOf(nodes: RootContent[]): Edit[] {
    const edits: Edit[] = []
    const blocks = new Map<Node, string>()
    visit({ type: 'root', children: nodes } as Root, (node, index = 0, parent) => {
      switch (node.type) {
        case 'yaml':
        case 'mdxjsEsm':
          edits.push(removeBlock(source, node))
          return SKIP
        case 'mdxJsxFlowElement': {
          const text = elementMarkdown(node)
          blocks.set(node, text)
          // Two blocks can share a line, like <Example /><Example />. Unless
          // each is one line of Markdown too, they're kept apart.
          const before = parent?.children[index - 1]
          const beside = before?.position?.end.line === node.position?.start.line ? before : undefined
          const apart = beside && `${blocks.get(beside) ?? ''}${text}`.includes('\n')
          edits.push(replaceBlock(source, node, apart ? `\n\n${text}` : text))
          return SKIP
        }
        case 'mdxJsxTextElement':
          edits.push({ ...span(node), text: elementMarkdown(node) })
          return SKIP
        case 'mdxFlowExpression': {
          const text = expressionMarkdown(node)
          edits.push(text ? replaceBlock(source, node, text) : removeBlock(source, node))
          return SKIP
        }
        case 'mdxTextExpression':
          edits.push({ ...span(node), text: expressionMarkdown(node) })
          return SKIP
      }
      if (isLink(node)) {
        const url = link(node.url)
        if (url !== node.url) edits.push(replaceDestination(source, node, url))
      }
    })
    return edits
  }

  /** The Markdown of an element's children, without the indentation they have inside it. */
  function childrenMarkdown(node: MdxJsxFlowElement | MdxJsxTextElement): string {
    const [first] = node.children
    const last = node.children.at(-1)
    if (!first || !last) return ''
    const text = applyEdits(source, editsOf(node.children), { start: span(first).start, end: span(last).end })
    return node.type === 'mdxJsxTextElement' ? text : unnest(source, first, text).trim()
  }

  function elementMarkdown(node: MdxJsxFlowElement | MdxJsxTextElement): string {
    const { name } = node
    // A fragment is only its children.
    if (name === null) return childrenMarkdown(node)
    const form = Object.hasOwn(components, name) ? components[name] : undefined
    if (!form) throw new Error(`<${name}> has no Markdown form. Add one to \`components\`.`)

    const attribute = (key: string) => {
      const found = node.attributes.find((candidate) => candidate.type === 'mdxJsxAttribute' && candidate.name === key)
      if (!found) return undefined
      if (typeof found.value === 'string') return found.value
      if (!found.value) return ''
      const text = expressionText(found.value.data?.estree)
      if (text === undefined) {
        throw new Error(`<${name} ${key}={${found.value.value}}> has no Markdown form. Write its value on the page.`)
      }
      return text
    }
    return form({
      name,
      attribute,
      required(key) {
        const value = attribute(key)
        if (!value) throw new Error(`<${name}> needs a \`${key}\``)
        return value
      },
      children: () => childrenMarkdown(node),
      link,
      node,
      source,
    })
  }

  const { title, description } = pageMetadata(tree)
  if (!title) throw new Error('A docs page needs a title, in its metadata or as an h1')
  if (!description) throw new Error('A docs page needs a description, in its metadata or as an opening paragraph')
  return { title, description, markdown: applyEdits(source, editsOf(tree.children)) }
}
