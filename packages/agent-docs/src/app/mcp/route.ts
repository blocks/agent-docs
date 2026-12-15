// Adapted from johno/june@33402905 apps/www/app/mcp/route.ts.
import { createMcpHandler } from '@modelcontextprotocol/server'
import { createDocsMcpServer } from '../../agents/mcp-server'

/**
 * The docs' MCP endpoint: Streamable HTTP, stateless, a fresh server per
 * request. It serves 2026-07-28 clients and, statelessly, 2025-era ones.
 */
const handler = createMcpHandler(createDocsMcpServer)

export const dynamic = 'force-dynamic'

// Public and read-only, so any origin may call it, including browser-based clients.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': '*',
}

async function serve(request: Request): Promise<Response> {
  const response = await handler.fetch(request)
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(cors)) headers.set(key, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export { serve as DELETE, serve as GET, serve as POST }

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}
