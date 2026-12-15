// With its extension, so plain Node and test runners resolve it too.
import { type NextRequest, NextResponse } from 'next/server.js'
import type { AgentDocs } from './docs.js'
import { markdownResponse, notFoundResponse } from './responses.js'
import type { Site } from './site.js'

/**
 * Answers the requests that are for agents, in `proxy.ts`: a `.md` URL, or a
 * page's own URL with `Accept: text/markdown`, is rewritten to the one
 * handler that serves Markdown; an unknown `.md` URL is a 404; and llms.txt,
 * the MCP server and the other interfaces go straight to their routes.
 * Anything else is undefined, so the site can carry on with its own proxy,
 * such as a sign-in that would only redirect an agent.
 *
 * The rewrite happens here, before any cache, and the two representations
 * are cached under different paths.
 */
export function markdownProxy(site: Site): (request: NextRequest) => Response | undefined {
  const { handler, mcp, ...files } = site.paths
  const interfaces = new Set([...Object.values(files), handler, ...(site.mcp ? [mcp] : [])])
  return (request) => {
    const { pathname } = request.nextUrl
    if (interfaces.has(pathname) || pathname.startsWith(`${handler}/`)) return NextResponse.next()
    const negotiation = site.negotiate(pathname, request.headers.get('accept'))
    if (negotiation.kind === 'not-found') return notFoundResponse(site)
    if (negotiation.kind === 'page') return undefined
    const path = negotiation.href === '/' ? '' : negotiation.href
    return NextResponse.rewrite(new URL(`${handler}${path}`, request.url))
  }
}

/** The handler that `markdownProxy` rewrites to, for `app/markdown/[[...path]]/route.ts`. */
export interface MarkdownRoute {
  /** Every page's Markdown, to build once, at build time. */
  generateStaticParams: () => { path: string[] }[]
  GET: (request: Request, context: { params: Promise<{ path?: string[] }> }) => Promise<Response>
}

export function markdownRoute(docs: AgentDocs): MarkdownRoute {
  return {
    generateStaticParams: () =>
      docs.site.routes.map((href) => ({ path: href === '/' ? [] : href.split('/').slice(1) })),
    async GET(_request, { params }) {
      const { path = [] } = await params
      return markdownResponse(await docs.load(`/${path.join('/')}`))
    },
  }
}
