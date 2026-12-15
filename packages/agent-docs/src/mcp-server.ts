// Adapted from johno/june@33402905 apps/www/app/mcp/server.ts.
import {
  type CallToolResult,
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
  type ReadResourceResult,
} from '@modelcontextprotocol/server'
import * as z from 'zod'
import { absoluteUrl, siteTitle } from '../site'
import {
  hrefOfUri,
  knowledgePages,
  resolveDocPath,
  type SearchHit,
  searchKnowledge,
  uriOf,
  uriScheme,
} from './knowledge'
import { loadMarkdown } from './representation'
import { mcpServerName } from './setup'

export const serverInfo = { name: mcpServerName, title: siteTitle, version: '1.0.0' }

const instructions = `Blocks Policy is @blocks/policy: authorization in plain classes, one class per resource and one method per action, every method returning a boolean. This server answers questions about it from its public documentation at ${absoluteUrl('/')}, without calling a model.

To write or check a policy, call search_docs with a few distinctive words (an export, a method or a task), then read the best page with get_doc (or resources/read on its ${uriScheme} URI). Pages include the full source of their examples. Pages are the same Markdown the docs site serves; cite their canonical URLs. ${absoluteUrl('/llms.txt')} lists every page.`

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

const searchInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(
      'Words to find, e.g. `isOwner`, `hasFlag` or `async action`. Every word must match; matching is case-insensitive and by substring. Use a few distinctive words, not a sentence.',
    ),
  limit: z.number().int().min(1).max(20).default(8).describe('How many results to return, best first. Defaults to 8.'),
})

const hitShape = z.object({
  title: z.string().describe("The page's title in the docs nav."),
  section: z.string().describe('The docs nav section, e.g. Guides.'),
  heading: z.string().optional().describe("The matching section's heading. Absent for a page's opening."),
  url: z.string().describe('The canonical page URL, at the matching heading.'),
  markdownUrl: z.string().describe('The whole page as Markdown.'),
  uri: z.string().describe(`The page's ${uriScheme} resource URI, for get_doc.`),
  excerpt: z.string().describe('A short stretch of text around the match.'),
})

const searchOutput = z.object({ query: z.string(), results: z.array(hitShape) })

const docInput = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe(
      `The page to read: a route like \`/reference/api\` or \`/guides/writing-policies\`, a docs URL (with or without \`.md\`), or a ${uriScheme} URI from search_docs. Only pages in the docs nav exist.`,
    ),
})

const docOutput = z.object({
  title: z.string(),
  description: z.string(),
  url: z.string().describe("The page's canonical URL."),
  markdownUrl: z.string().describe('The same Markdown over HTTP.'),
  uri: z.string().describe(`The page's ${uriScheme} resource URI.`),
})

function hitsText(query: string, hits: SearchHit[]): string {
  if (hits.length === 0) {
    return `No docs match "${query}". Try fewer or different words; every word must appear. ${absoluteUrl('/llms.txt')} lists every page.`
  }
  return hits
    .map((hit, index) => {
      const where = hit.heading ? `${hit.title} › ${hit.heading}` : hit.title
      return `${index + 1}. ${where} (${hit.section})\n   ${hit.url}\n   ${hit.uri}\n   ${hit.excerpt}`
    })
    .join('\n\n')
}

const notFound = (path: string): CallToolResult => ({
  isError: true,
  content: [
    {
      type: 'text',
      text: `No docs page at "${path}". get_doc reads only pages in the docs nav, e.g. /reference/api. Find pages with search_docs, or see ${absoluteUrl('/llms.txt')}.`,
    },
  ],
})

async function readPage(uri: URL): Promise<ReadResourceResult> {
  const href = hrefOfUri(uri.href)
  if (!href) throw new ResourceNotFoundError(uri.href)
  const doc = await loadMarkdown(href)
  return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: doc.markdown }] }
}

async function listPages() {
  const docs = await Promise.all(knowledgePages.map((page) => loadMarkdown(page.href)))
  return {
    resources: docs.map((doc) => ({
      uri: uriOf(doc.href),
      name: doc.title,
      title: doc.title,
      description: doc.description,
      mimeType: 'text/markdown',
    })),
  }
}

/**
 * The docs' MCP server: one instance per request, stateless, public and
 * read-only. Two tools, and every docs page as a resource.
 */
export function createDocsMcpServer(): McpServer {
  const server = new McpServer(serverInfo, { instructions })

  server.registerTool(
    'search_docs',
    {
      title: 'Search the policy docs',
      description:
        'Search the Blocks Policy documentation for an export, a method, a pattern or a task. Returns up to `limit` ranked sections, each with its page, heading, canonical URL, resource URI and a short excerpt, not whole pages. Use it before get_doc when you don\'t know which page answers the question. Doesn\'t search the web, the package source or anything private.',
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: { title: 'Search the policy docs', ...readOnly },
    },
    async ({ query, limit }) => {
      const results = await searchKnowledge(query, limit)
      return { content: [{ type: 'text', text: hitsText(query, results) }], structuredContent: { query, results } }
    },
  )

  server.registerTool(
    'get_doc',
    {
      title: 'Read a policy docs page',
      description:
        "Read one page of the Blocks Policy documentation as Markdown: the same Markdown the docs serve at the page's `.md` URL, with its title, description and canonical URL. Pages include each example's source. Use it after search_docs, or for a page you already know, like /reference/api. Rejects anything that isn't a docs page.",
      inputSchema: docInput,
      outputSchema: docOutput,
      annotations: { title: 'Read a policy docs page', ...readOnly },
    },
    async ({ path }) => {
      const href = resolveDocPath(path)
      if (!href) return notFound(path)
      const doc = await loadMarkdown(href)
      return {
        content: [{ type: 'text', text: doc.markdown }],
        structuredContent: {
          title: doc.title,
          description: doc.description,
          url: doc.url,
          markdownUrl: doc.markdownUrl,
          uri: uriOf(href),
        },
      }
    },
  )

  server.registerResource(
    'docs',
    new ResourceTemplate(`${uriScheme}{+path}`, { list: listPages }),
    {
      title: 'Blocks Policy docs',
      description: `A docs page as Markdown, e.g. ${uriScheme}reference/api or ${uriScheme}guides/writing-policies.`,
      mimeType: 'text/markdown',
    },
    (uri) => readPage(uri),
  )

  return server
}
