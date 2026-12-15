// Adapted from johno/june@33402905 apps/www/app/markdown/negotiate.ts.
import { hasMarkdown, markdownHandlerPath, routeOfMarkdownPath, sitemapPath } from './routes'

interface MediaRange {
  type: string
  subtype: string
  q: number
}

function parseAccept(accept: string): MediaRange[] {
  return accept.split(',').flatMap((part) => {
    const [range = '', ...params] = part.trim().split(';')
    const [type, subtype] = range.trim().toLowerCase().split('/')
    if (!type || !subtype) return []
    let q = 1
    for (const param of params) {
      const [key = '', value] = param.trim().split('=')
      if (key.trim().toLowerCase() === 'q') {
        const parsed = Number(value)
        q = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : 0
      }
    }
    return [{ type, subtype, q }]
  })
}

/**
 * The quality the most specific matching range gives `mediaType`, as RFC
 * 9110 negotiates it, and whether that range named the type exactly.
 */
function quality(ranges: MediaRange[], mediaType: string) {
  const [type, subtype] = mediaType.split('/')
  let best = { q: 0, specificity: -1 }
  for (const range of ranges) {
    let specificity = -1
    if (range.type === type && range.subtype === subtype) specificity = 2
    else if (range.type === type && range.subtype === '*') specificity = 1
    else if (range.type === '*' && range.subtype === '*') specificity = 0
    if (specificity > best.specificity) best = { q: range.q, specificity }
  }
  return { q: best.q, exact: best.specificity === 2 }
}

/**
 * Whether a request's `Accept` header asks for Markdown over HTML. Only a
 * client that names `text/markdown` gets it, and only when it doesn't rate
 * HTML higher, so browsers and crawlers, which send `text/html` or `*\/*`,
 * always get the page.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false
  const ranges = parseAccept(accept)
  const markdown = quality(ranges, 'text/markdown')
  const html = quality(ranges, 'text/html')
  return markdown.exact && markdown.q > 0 && markdown.q >= html.q
}

export type Negotiation =
  /** Serve `href`'s Markdown representation. */
  | { kind: 'markdown'; href: string }
  /** An explicit `.md` URL with nothing behind it. */
  | { kind: 'not-found' }
  /** Serve the page as usual. */
  | { kind: 'page' }

/**
 * The one decision every request's representation comes from: an explicit
 * `.md` URL, the same URL with `Accept: text/markdown`, or the HTML page.
 */
export function negotiate(pathname: string, accept: string | null): Negotiation {
  // The proxy runs again on its own rewrite to the handler, so the handler's
  // path passes through. Asked for directly, it serves the same Markdown.
  if (pathname === markdownHandlerPath || pathname.startsWith(`${markdownHandlerPath}/`)) return { kind: 'page' }
  if (pathname === sitemapPath) return { kind: 'page' }
  if (pathname.endsWith('.md')) {
    const href = routeOfMarkdownPath(pathname)
    return href ? { kind: 'markdown', href } : { kind: 'not-found' }
  }
  return hasMarkdown(pathname) && prefersMarkdown(accept) ? { kind: 'markdown', href: pathname } : { kind: 'page' }
}
