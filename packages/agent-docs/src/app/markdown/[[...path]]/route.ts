import { loadMarkdown, markdownResponse } from '../../../agents/representation'
import { markdownRoutes } from '../../../agents/routes'

interface Context {
  params: Promise<{ path?: string[] }>
}

// Every representation is built once, at build time, from the nav. The proxy
// rewrites `.md` URLs and `Accept: text/markdown` requests here.
export const dynamic = 'force-static'
export const dynamicParams = false

export function generateStaticParams() {
  return markdownRoutes.map((href) => ({ path: href === '/' ? [] : href.split('/').slice(1) }))
}

export async function GET(_request: Request, { params }: Context) {
  const { path = [] } = await params
  return markdownResponse(await loadMarkdown(`/${path.join('/')}`))
}
