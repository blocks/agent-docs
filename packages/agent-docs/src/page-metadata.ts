import type { Expression, ObjectExpression, Program } from 'estree'
import type { Nodes, Root } from 'mdast'
import type { MdxjsEsm } from 'mdast-util-mdx'
import { toString as leafText } from 'mdast-util-to-string'
import { parse as parseYaml } from 'yaml'

/** What a docs page says about itself. */
export interface PageMetadata {
  title?: string
  description?: string
}

/** A value written out on the page: a string, a number, or a template with no `${}`. */
function literalText(expression: Expression): string | undefined {
  if (expression.type === 'TemplateLiteral' && expression.expressions.length === 0) {
    return expression.quasis[0]?.value.cooked ?? undefined
  }
  if (expression.type !== 'Literal') return undefined
  return typeof expression.value === 'string' || typeof expression.value === 'number' ? String(expression.value) : undefined
}

/** What an `{expression}` is, when it's written out: undefined for one that only rendering the page could evaluate. */
export function expressionText(program: Program | null | undefined): string | undefined {
  const [statement] = program?.body ?? []
  return statement?.type === 'ExpressionStatement' ? literalText(statement.expression) : undefined
}

/** The `export const metadata = { … }` object of an MDX ESM node, if it is one. */
export function metadataObject(node: MdxjsEsm): ObjectExpression | undefined {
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

/** Metadata by name. A value that isn't written out as text is undefined. */
export type MetadataFields = Map<string, string | undefined>

export function objectFields(object: ObjectExpression): MetadataFields {
  const fields: MetadataFields = new Map()
  for (const property of object.properties) {
    if (property.type !== 'Property' || property.computed) continue
    const name = property.key.type === 'Identifier' ? property.key.name : literalText(property.key as Expression)
    if (name) fields.set(name, literalText(property.value as Expression))
  }
  return fields
}

export function frontmatterFields(yaml: string): MetadataFields {
  const values: unknown = parseYaml(yaml)
  if (typeof values !== 'object' || values === null) return new Map()
  return new Map(
    Object.entries(values).map(([name, value]) => [name, typeof value === 'string' ? value : value === null ? '' : undefined]),
  )
}

/** A page's own metadata, exported or in its frontmatter. */
export function ownFields(tree: Root): MetadataFields {
  const fields: MetadataFields = new Map()
  for (const node of tree.children) {
    const object = node.type === 'mdxjsEsm' && metadataObject(node)
    const own = object ? objectFields(object) : node.type === 'yaml' ? frontmatterFields(node.value) : []
    for (const [name, value] of own) fields.set(name, value)
  }
  return fields
}

/** A node's words: what its `{expressions}` say when they're written out, and nothing for a comment. */
function textOf(node: Nodes): string {
  if (node.type === 'mdxTextExpression') return expressionText(node.data?.estree) ?? ''
  return 'children' in node ? node.children.map(textOf).join('') : leafText(node)
}

const plain = (node: Nodes) => textOf(node).replace(/\s+/g, ' ').trim()

/** The plain text of a page's opening paragraph, the first after its h1. */
function openingParagraph(tree: Root): string | undefined {
  const h1 = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 1)
  const paragraph = tree.children.slice(h1 + 1).find((node) => node.type === 'paragraph')
  return paragraph && plain(paragraph)
}

/**
 * A page's title and description, read the same way for the HTML page's head
 * and for its Markdown, so the two can't disagree: its own metadata, then its
 * h1 and its opening paragraph. Throws for a value that isn't written out,
 * which the HTML would show and the Markdown couldn't.
 */
export function pageMetadata(tree: Root): PageMetadata {
  const own = ownFields(tree)
  for (const name of ['title', 'description']) {
    if (own.has(name) && own.get(name) === undefined) {
      throw new Error(`A docs page's \`${name}\` must be written out as a string in its metadata`)
    }
  }
  const h1 = tree.children.find((node) => node.type === 'heading' && node.depth === 1)
  return {
    title: own.get('title') || (h1 && plain(h1)),
    description: own.get('description') || openingParagraph(tree),
  }
}
