// Adapted from johno/june@33402905 apps/www/mdx/remark-markdown-alternate.mjs.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { markdownPath, metadataObject, openingParagraph, stringProperties } from './page-metadata.mjs'

const docsDir = fileURLToPath(new URL('../app/(docs)/', import.meta.url))

/**
 * The route of a docs page.mdx file: `/reference/api` for
 * `app/(docs)/reference/api/page.mdx`. Undefined for any other file.
 *
 * @param {string} file
 * @returns {string | undefined}
 */
function routeOfPageFile(file) {
  const relative = path.relative(docsDir, path.resolve(file))
  if (relative.startsWith('..') || path.basename(relative) !== 'page.mdx') return undefined
  const route = path.dirname(relative).split(path.sep).join('/')
  return route === '.' ? '/' : `/${route}`
}

/** @param {unknown} value */
const literal = (value) => ({ type: 'Literal', value, raw: JSON.stringify(value) })

/** @param {string} name @param {object} value */
const property = (name, value) => ({
  type: 'Property',
  key: /^[A-Za-z_$][\w$]*$/.test(name) ? { type: 'Identifier', name } : literal(name),
  value,
  kind: 'init',
  computed: false,
  method: false,
  shorthand: false,
})

/** @param {Record<string, object>} entries */
const object = (entries) => ({
  type: 'ObjectExpression',
  properties: Object.entries(entries).map(([name, value]) => property(name, value)),
})

/**
 * Completes a docs page's `export const metadata` the way its Markdown
 * representation reads it: the page's opening paragraph becomes its
 * `description` when it has none, and `alternates` names its canonical URL
 * and its Markdown, which Next renders as
 * `<link rel="alternate" type="text/markdown">`.
 */
export default function remarkPageMetadata() {
  return (tree, file) => {
    const href = routeOfPageFile(file.path)
    if (!href) return
    const esm = tree.children.find((node) => node.type === 'mdxjsEsm' && metadataObject(node))
    const metadata = esm && metadataObject(esm)
    if (!metadata) file.fail('A docs page needs `export const metadata = { title: … }`')
    const values = stringProperties(metadata)
    if (!values.title) file.fail('A docs page needs a string `title` in its metadata')
    if (metadata.properties.some((entry) => entry.type === 'Property' && entry.key.name === 'alternates')) {
      file.fail('A docs page gets its `alternates` from remark-page-metadata; remove its own')
    }
    if (!values.description) {
      const description = openingParagraph(tree)
      if (!description) file.fail('A docs page needs a `description` or an opening paragraph after its h1')
      metadata.properties.push(property('description', literal(description)))
    }
    metadata.properties.push(
      property(
        'alternates',
        object({
          canonical: literal(href),
          types: object({ 'text/markdown': literal(markdownPath(href)) }),
        }),
      ),
    )
  }
}
