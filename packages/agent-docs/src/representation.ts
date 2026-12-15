// Adapted from johno/june@33402905 apps/www/app/markdown/representation.ts.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Root, RootContent } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { SKIP, visit } from 'unist-util-visit'
import { metadataObject, openingParagraph, stringProperties } from '../mdx/page-metadata.mjs'
import { absoluteUrl, siteDescription, siteTitle } from '../site'
import { type JsxElement, jsxMarkdown } from './components'
import { applyEdits, type Edit, removeBlock, replaceDestination, span } from './edits'
import { homepageMarkdown } from './homepage'
import { hasMarkdown, markdownPath } from './routes'

/** A docs route's Markdown representation, and what an index needs to list it. */
export interface MarkdownDocument {
  /** The canonical route, e.g. `/reference/api`. */
  href: string
  /** The page's canonical URL. */
  url: string
  /** The explicit Markdown URL, e.g. `…/reference/api.md`. */
  markdownUrl: string
  title: string
  /** What the page is for: its own `description`, or its opening paragraph. */
  description: string
  markdown: string
}

export const markdownContentType = 'text/markdown; charset=utf-8'

/** A route that has no Markdown representation. */
export class NoMarkdownError extends Error {}

/**
 * A link as the Markdown representations write it. A root-relative link
 * becomes an absolute URL, at the page's Markdown when it has one, so an
 * agent can follow it without a second request for HTML. Every other link,
 * including a `#heading` on the same page, is left alone.
 */
export function markdownLink(url: string): string {
  if (!url.startsWith('/') || url.startsWith('//')) return url
  const at = url.search(/[?#]/)
  const route = at === -1 ? url : url.slice(0, at)
  const rest = at === -1 ? '' : url.slice(at)
  return absoluteUrl((hasMarkdown(route) ? markdownPath(route) : route) + rest)
}

type LinkNode = Extract<RootContent, { type: 'link' | 'definition' }>

const isLink = (node: { type: string }): node is LinkNode => node.type === 'link' || node.type === 'definition'

/** Ends a representation with exactly one newline. */
const finish = (markdown: string) => `${markdown.trim()}\n`

// Read at request time by the MCP server as well as at build time.
const docsDir = path.join(process.cwd(), 'app', '(docs)')

/**
 * A docs page's MDX as Markdown, from the same file: its imports and exports
 * removed, each component replaced by its Markdown form, and every other
 * byte as written.
 */
async function pageMarkdown(href: string) {
  const source = await readFile(/*turbopackIgnore: true*/ path.join(docsDir, href, 'page.mdx'), 'utf8')
  const tree = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).parse(source) as Root
  const edits: Edit[] = []
  let metadata: Record<string, string> = {}
  visit(tree, (node) => {
    switch (node.type) {
      case 'mdxjsEsm': {
        const object = metadataObject(node)
        if (object) metadata = stringProperties(object)
        edits.push(removeBlock(source, node))
        return SKIP
      }
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement':
        edits.push({ ...span(node), text: jsxMarkdown(node as JsxElement, markdownLink) })
        return SKIP
      case 'mdxFlowExpression':
      case 'mdxTextExpression':
        throw new Error(`${href}: {expressions} have no Markdown form`)
    }
    if (isLink(node)) {
      const url = markdownLink(node.url)
      if (url !== node.url) edits.push(replaceDestination(source, node, url))
    }
  })
  const title = metadata.title
  const description = metadata.description ?? openingParagraph(tree)
  if (!title || !description) throw new Error(`${href} needs a title, and a description or an opening paragraph`)
  return { title, description, markdown: applyEdits(source, edits) }
}

/**
 * The Markdown representation of a docs route: the homepage, or a page in the
 * nav. Every Markdown surface (the `.md` URLs, `Accept: text/markdown`,
 * llms.txt, llms-full.txt and the MCP server) comes from here. Anything else
 * is a NoMarkdownError, so a route can never name a file.
 */
export async function loadMarkdown(href: string): Promise<MarkdownDocument> {
  if (!hasMarkdown(href)) throw new NoMarkdownError(`No Markdown is published at ${href}`)
  const urls = { href, url: absoluteUrl(href), markdownUrl: absoluteUrl(markdownPath(href)) }
  if (href === '/') {
    return {
      ...urls,
      title: siteTitle,
      description: siteDescription,
      markdown: finish(homepageMarkdown(markdownLink)),
    }
  }
  const page = await pageMarkdown(href)
  return { ...urls, ...page, markdown: finish(page.markdown) }
}

/** A representation as an HTTP response: Markdown, varying with `Accept`. */
export function markdownResponse(doc: MarkdownDocument): Response {
  return new Response(doc.markdown, {
    headers: {
      'Content-Type': markdownContentType,
      Vary: 'Accept',
      Link: `<${doc.url}>; rel="canonical"`,
    },
  })
}
