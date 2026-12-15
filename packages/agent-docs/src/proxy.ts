// Adapted from johno/june@33402905 apps/www/proxy.ts.
import { type NextRequest, NextResponse } from 'next/server'
import { negotiate } from './agents/negotiate'
import { handlerPathOf } from './agents/routes'

const notFound = `# Not found

There's no Markdown at this URL. /llms.txt lists every page that has some.
`

/**
 * Picks each request's representation. A `.md` URL, or a page's own URL with
 * `Accept: text/markdown`, is rewritten to the one handler that serves
 * Markdown; everything else is served as usual.
 *
 * The rewrite happens here, before any cache, and the two representations
 * are cached under different paths. Markdown responses say `Vary: Accept`.
 */
export default function proxy(request: NextRequest) {
  const negotiation = negotiate(request.nextUrl.pathname, request.headers.get('accept'))
  if (negotiation.kind === 'markdown') {
    return NextResponse.rewrite(new URL(handlerPathOf(negotiation.href), request.url))
  }
  if (negotiation.kind === 'not-found') {
    return new NextResponse(notFound, { status: 404, headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
  }
  return NextResponse.next()
}

export const config = {
  // Everything but Next's own files and static assets; `.md` URLs included.
  matcher: ['/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|txt|xml|webmanifest)).*)'],
}
