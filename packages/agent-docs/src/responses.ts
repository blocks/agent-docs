import type { MarkdownDocument } from './docs.js'
import type { Site } from './site.js'

// Apart from docs.ts, which reads pages, so that a proxy can import these alone.

const markdownType = { 'Content-Type': 'text/markdown; charset=utf-8' }

/** A page's Markdown as an HTTP response, varying with `Accept`. */
export function markdownResponse(doc: MarkdownDocument): Response {
  return new Response(doc.markdown, {
    headers: { ...markdownType, Vary: 'Accept', Link: `<${doc.url}>; rel="canonical"` },
  })
}

/** The 404 for a `.md` URL with nothing behind it, which says where to look instead. */
export function notFoundResponse(site: Site): Response {
  const body = `# Not found\n\nThere's no Markdown at this URL. ${site.absoluteUrl(site.paths.llms)} lists every page that has some.\n`
  return new Response(body, { status: 404, headers: markdownType })
}

/** llms.txt and llms-full.txt, which are plain text by convention. */
export const indexResponse = (body: string): Response =>
  new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })

export const sitemapResponse = (body: string): Response => new Response(body, { headers: markdownType })
