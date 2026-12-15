// What a docs page says about itself, read the same way by the MDX build
// (remark-page-metadata.mjs, for the HTML <head>) and by the Markdown
// representations (agents/representation.ts), so the two can't disagree.
import { toString as textOf } from 'mdast-util-to-string'

/**
 * A route's explicit Markdown URL path: `/reference/api.md`, and
 * `/index.md` for the homepage.
 *
 * @param {string} href
 */
export const markdownPath = (href) => (href === '/' ? '/index.md' : `${href}.md`)

/**
 * The `export const metadata = { … }` object of an MDX ESM node, if it is one.
 *
 * @param {{ data?: { estree?: import('estree').Program } }} node
 * @returns {import('estree').ObjectExpression | undefined}
 */
export function metadataObject(node) {
  for (const statement of node.data?.estree?.body ?? []) {
    if (statement.type !== 'ExportNamedDeclaration' || statement.declaration?.type !== 'VariableDeclaration') continue
    for (const declarator of statement.declaration.declarations) {
      if (
        declarator.id.type === 'Identifier' &&
        declarator.id.name === 'metadata' &&
        declarator.init?.type === 'ObjectExpression'
      ) {
        return declarator.init
      }
    }
  }
  return undefined
}

/**
 * The string-valued properties of a metadata object: `title`, `description`.
 *
 * @param {import('estree').ObjectExpression} object
 * @returns {Record<string, string>}
 */
export function stringProperties(object) {
  /** @type {Record<string, string>} */
  const values = {}
  for (const property of object.properties) {
    if (property.type !== 'Property' || property.key.type !== 'Identifier') continue
    if (property.value.type === 'Literal' && typeof property.value.value === 'string') {
      values[property.key.name] = property.value.value
    }
  }
  return values
}

/**
 * The plain text of a page's opening paragraph, the first after its h1: what
 * a page without its own `description` is described by.
 *
 * @param {import('mdast').Root} tree
 * @returns {string | undefined}
 */
export function openingParagraph(tree) {
  const h1 = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 1)
  const paragraph = tree.children.slice(h1 + 1).find((node) => node.type === 'paragraph')
  return paragraph && textOf(paragraph).replace(/\s+/g, ' ').trim()
}
