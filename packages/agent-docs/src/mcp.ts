import {
  type CallToolResult,
  createMcpHandler,
  McpServer,
  type ReadResourceResult,
  ResourceNotFoundError,
  ResourceTemplate,
} from '@modelcontextprotocol/server'
import * as z from 'zod'
import type { AgentDocs, SearchHit } from './docs.js'

export interface DocsMcpOptions {
  /** What an agent would look up, as the tools' descriptions say it. Defaults to "a topic, an API or a task". */
  topics?: string
  /** Searches that find something, as examples of a good query: `['isOwner', 'async action']`. */
  queries?: readonly string[]
  /** Pages to name as examples, by route. Defaults to the first two in the nav. */
  pages?: readonly string[]
  /** A sentence on what pages hold that an agent wouldn't expect, e.g. "Pages include the full source of their examples." */
  contents?: string
  /** Replaces the server's instructions, which tell an agent what the docs cover and how to use the tools. */
  instructions?: string
  /** The server's version. Defaults to `1.0.0`. */
  version?: string
}

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

/** "`a`, `b` or `c`" */
function alternatives(values: readonly string[]): string {
  const quoted = values.map((value) => `\`${value}\``)
  const last = quoted.pop() ?? ''
  return quoted.length > 0 ? `${quoted.join(', ')} or ${last}` : last
}

/**
 * The docs' MCP server: public, read-only and stateless, so make one for
 * each request. It has two tools, `search_docs` and `get_doc`, and every
 * docs page as a resource. Register more on it before returning it.
 */
export function createDocsMcpServer(docs: AgentDocs, options: DocsMcpOptions = {}): McpServer {
  const { site } = docs
  if (!site.mcp) throw new Error('Give the site an `mcp` name and uri to serve its docs over MCP')
  const { name, uri: prefix } = site.mcp
  const { topics = 'a topic, an API or a task', queries = [], contents, version = '1.0.0' } = options
  const pages = options.pages ?? site.pages.slice(0, 2).map((page) => page.href)
  for (const page of pages) {
    if (site.resolve(page) !== page) throw new Error(`${page} is an example in the MCP server, but isn't in the nav`)
  }
  const [example = '/'] = pages
  const index = site.absoluteUrl(site.paths.llms)
  const sentence = contents ? `${contents} ` : ''

  // The homepage is `index`, as its Markdown is /index.md: a resource needs a path.
  const uriOf = (href: string) => `${prefix}${href === '/' ? 'index' : href.slice(1)}`
  function hrefOfUri(uri: string): string | undefined {
    if (!uri.startsWith(prefix)) return undefined
    const path = uri.slice(prefix.length).split(/[?#]/)[0]
    return site.resolve(path === 'index' ? '/' : `/${path}`)
  }

  const searchInput = z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        `Words to find${queries.length > 0 ? `, e.g. ${alternatives(queries)}` : ''}. Every word must match; matching is case-insensitive and by substring. Use a few distinctive words, not a sentence.`,
      ),
    limit: z.number().int().min(1).max(20).default(8).describe('How many results to return, best first. Defaults to 8.'),
  })

  const searchOutput = z.object({
    query: z.string(),
    results: z.array(
      z.object({
        title: z.string().describe("The page's title in the docs."),
        section: z.string().describe(`The docs nav section, e.g. ${site.sections[0]?.title}.`),
        heading: z.string().optional().describe("The matching section's heading. Absent for a page's opening."),
        url: z.string().describe('The canonical page URL, at the matching heading.'),
        markdownUrl: z.string().describe('The whole page as Markdown.'),
        uri: z.string().describe(`The page's ${prefix} resource URI, for get_doc.`),
        excerpt: z.string().describe('A short stretch of text around the match.'),
      }),
    ),
  })

  const docInput = z.object({
    path: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        `The page to read: a route like ${alternatives(pages)}, a docs URL (with or without \`.md\`), or a ${prefix} URI from search_docs. Only pages in the docs nav exist.`,
      ),
  })

  const docOutput = z.object({
    title: z.string(),
    description: z.string(),
    url: z.string().describe("The page's canonical URL."),
    markdownUrl: z.string().describe('The same Markdown over HTTP.'),
    uri: z.string().describe(`The page's ${prefix} resource URI.`),
  })

  function resultOf({ href, title, section, heading, url, markdownUrl, excerpt }: SearchHit) {
    return {
      title,
      section,
      ...(heading ? { heading } : {}),
      url,
      markdownUrl,
      uri: uriOf(href.split('#')[0] ?? ''),
      excerpt,
    }
  }

  function resultsText(query: string, results: ReturnType<typeof resultOf>[]): string {
    if (results.length === 0) {
      return `No docs match "${query}". Try fewer or different words; every word must appear. ${index} lists every page.`
    }
    return results
      .map((result, at) => {
        const where = result.heading ? `${result.title} › ${result.heading}` : result.title
        return `${at + 1}. ${where} (${result.section})\n   ${result.url}\n   ${result.uri}\n   ${result.excerpt}`
      })
      .join('\n\n')
  }

  const notFound = (path: string): CallToolResult => ({
    isError: true,
    content: [
      {
        type: 'text',
        text: `No docs page at "${path}". get_doc reads only pages in the docs nav, e.g. ${example}. Find pages with search_docs, or see ${index}.`,
      },
    ],
  })

  async function readPage(uri: URL): Promise<ReadResourceResult> {
    const href = hrefOfUri(uri.href)
    if (!href) throw new ResourceNotFoundError(uri.href)
    const doc = await docs.load(href)
    return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: doc.markdown }] }
  }

  async function listPages() {
    const documents = await Promise.all(site.pages.map((page) => docs.load(page.href)))
    return {
      resources: documents.map((doc) => ({
        uri: uriOf(doc.href),
        name: doc.title,
        title: doc.title,
        description: doc.description,
        mimeType: 'text/markdown',
      })),
    }
  }

  const instructions =
    options.instructions ??
    `This server answers questions about ${site.title} from its public documentation at ${site.absoluteUrl('/')}, without calling a model. ${site.description}

To answer a question, call search_docs with a few distinctive words (${topics}), then read the best page with get_doc (or resources/read on its ${prefix} URI). ${sentence}Pages are the same Markdown the docs site serves; cite their canonical URLs. ${index} lists every page.`

  const server = new McpServer({ name, title: site.title, version }, { instructions })

  const searchTitle = `Search the ${site.title} docs`
  server.registerTool(
    'search_docs',
    {
      title: searchTitle,
      description: `Search the ${site.title} documentation for ${topics}. Returns up to \`limit\` ranked sections, each with its page, heading, canonical URL, resource URI and a short excerpt, not whole pages. Use it before get_doc when you don't know which page answers the question. Doesn't search the web, the source code or anything private.`,
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: { title: searchTitle, ...readOnly },
    },
    async ({ query, limit }) => {
      const results = (await docs.search(query, limit)).map(resultOf)
      return { content: [{ type: 'text', text: resultsText(query, results) }], structuredContent: { query, results } }
    },
  )

  const readTitle = `Read a ${site.title} docs page`
  server.registerTool(
    'get_doc',
    {
      title: readTitle,
      description: `Read one page of the ${site.title} documentation as Markdown: the same Markdown the docs serve at the page's \`.md\` URL, with its title, description and canonical URL. ${sentence}Use it after search_docs, or for a page you already know, like ${example}. Rejects anything that isn't a docs page.`,
      inputSchema: docInput,
      outputSchema: docOutput,
      annotations: { title: readTitle, ...readOnly },
    },
    async ({ path }) => {
      const href = hrefOfUri(path) ?? site.resolve(path)
      if (!href) return notFound(path)
      const { title, description, url, markdownUrl, markdown } = await docs.load(href)
      return {
        content: [{ type: 'text', text: markdown }],
        structuredContent: { title, description, url, markdownUrl, uri: uriOf(href) },
      }
    },
  )

  server.registerResource(
    'docs',
    new ResourceTemplate(`${prefix}{+path}`, { list: listPages }),
    {
      title: `${site.title} docs`,
      description: `A docs page as Markdown, e.g. ${pages.map(uriOf).join(' or ')}.`,
      mimeType: 'text/markdown',
    },
    (uri) => readPage(uri),
  )

  return server
}

// For public, read-only servers: any origin may call one, including browser-based clients.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': '*',
}

const preflight = () => new Response(null, { status: 204, headers: cors })

type RouteHandler = (request: Request) => Promise<Response>

/** The handlers of an MCP endpoint, by HTTP method. */
export interface McpRoute {
  GET: RouteHandler
  POST: RouteHandler
  DELETE: RouteHandler
  OPTIONS: () => Response
}

/**
 * A public MCP endpoint: Streamable HTTP, stateless, a fresh server for each
 * request, open to any origin. It serves clients on the 2026-07-28 revision
 * and, statelessly, 2025-era ones.
 */
export function mcpRoute(createServer: () => McpServer): McpRoute {
  const handler = createMcpHandler(createServer)
  async function serve(request: Request): Promise<Response> {
    const response = await handler.fetch(request)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(cors)) headers.set(key, value)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
  return { GET: serve, POST: serve, DELETE: serve, OPTIONS: preflight }
}
