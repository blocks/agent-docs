import type { Expression, Literal, ObjectExpression, Property } from 'estree'
import type { Root } from 'mdast'
import type {} from 'mdast-util-mdx'
import type {} from 'remark-frontmatter'
import type { VFile } from 'vfile'
import { parseDocument } from 'yaml'
import { metadataObject, ownFields, type PageMetadata, pageMetadata } from './page-metadata.js'
import { markdownPath } from './site.js'

export interface RemarkAgentDocsOptions {
  /**
   * The folders whose `page.mdx` files are docs pages, such as `app/(docs)`:
   * absolute, or relative to the folder Next runs in. Defaults to `app`.
   */
  pages?: string | readonly string[]
}

const normalize = (path: string) => path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')

/**
 * The route of a docs `page.mdx` file: `/reference/api` for
 * `app/(docs)/reference/api/page.mdx`. Undefined for any other file.
 */
function routeOfPageFile(file: VFile, folders: readonly string[]): string | undefined {
  if (!file.path) return undefined
  const absolute = (path: string) => (/^(?:\/|[a-z]:)/i.test(path) ? path : `${normalize(file.cwd)}/${path}`)
  const path = absolute(normalize(file.path))
  const folder = folders.map((candidate) => absolute(normalize(candidate))).find((candidate) => path.startsWith(`${candidate}/`))
  if (!folder || !path.endsWith('/page.mdx')) return undefined
  // Routes start below `app`, and a (group) isn't part of one.
  const below = `${folder}/`.lastIndexOf('/app/')
  if (below === -1) throw new Error(`The docs pages' folder, ${folder}, isn't in an app folder`)
  const segments = path.slice(below + '/app/'.length).split('/').slice(0, -1)
  return `/${segments.filter((segment) => !/^\(.+\)$/.test(segment)).join('/')}`
}

const literal = (value: string): Literal => ({ type: 'Literal', value, raw: JSON.stringify(value) })

const property = (name: string, value: Expression): Property => ({
  type: 'Property',
  key: /^[A-Za-z_$][\w$]*$/.test(name) ? { type: 'Identifier', name } : literal(name),
  value,
  kind: 'init',
  computed: false,
  method: false,
  shorthand: false,
})

const object = (entries: Record<string, Expression>): ObjectExpression => ({
  type: 'ObjectExpression',
  properties: Object.entries(entries).map(([name, value]) => property(name, value)),
})

/**
 * Completes each docs page's metadata the way its Markdown reads it: the
 * page's opening paragraph becomes its `description` when it has none, and
 * `alternates` names its canonical route and its Markdown, which Next renders
 * as `<link rel="alternate" type="text/markdown">`.
 *
 * The metadata is the page's `export const metadata = { … }`, or its YAML
 * frontmatter when the site turns that into an export. Run it after
 * remark-frontmatter and before remark-mdx-frontmatter.
 */
export default function remarkAgentDocs({ pages = 'app' }: RemarkAgentDocsOptions = {}) {
  const folders = typeof pages === 'string' ? [pages] : pages
  return (tree: Root, file: VFile): void => {
    const href = routeOfPageFile(file, folders)
    if (!href) return
    let page: PageMetadata
    try {
      page = pageMetadata(tree)
    } catch (error) {
      file.fail(error as Error)
    }
    const { description = file.fail('A docs page needs a `description` or an opening paragraph after its h1') } = page
    const own = ownFields(tree)
    if (!own.get('title')) file.fail('A docs page needs a `title` in its metadata: `export const metadata = { title: … }`, or frontmatter')
    if (own.has('alternates')) file.fail('A docs page gets its `alternates` from @blocks/agent-docs/remark; remove its own')
    const alternates = { canonical: href, types: { 'text/markdown': markdownPath(href) } }

    for (const node of tree.children) {
      if (node.type === 'yaml') {
        const yaml = parseDocument(node.value)
        if (!own.get('description')) yaml.set('description', description)
        yaml.set('alternates', alternates)
        node.value = yaml.toString().trimEnd()
        return
      }
      const metadata = node.type === 'mdxjsEsm' && metadataObject(node)
      if (metadata) {
        if (!own.get('description')) metadata.properties.push(property('description', literal(description)))
        metadata.properties.push(
          property(
            'alternates',
            object({
              canonical: literal(alternates.canonical),
              types: object({ 'text/markdown': literal(alternates.types['text/markdown']) }),
            }),
          ),
        )
        return
      }
    }
  }
}
