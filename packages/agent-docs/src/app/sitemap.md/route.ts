import { docsSitemap } from '../../agents/discovery'
import { markdownContentType } from '../../agents/representation'

export const dynamic = 'force-static'

export function GET() {
  return new Response(docsSitemap(), { headers: { 'Content-Type': markdownContentType } })
}
