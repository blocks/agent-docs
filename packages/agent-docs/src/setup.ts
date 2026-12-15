import type { Site } from './site.js'

/** How one MCP client connects to the docs' server. */
export interface McpClientSetup {
  client: string
  /** Where the configuration goes, when it's a file. */
  file?: string
  language: 'sh' | 'json'
  code: string
}

/** Connecting the common clients to the docs' MCP server, for a page that says how. */
export function mcpSetups(site: Site): McpClientSetup[] {
  if (!site.mcp) throw new Error('The site has no `mcp` server to connect to')
  const { name } = site.mcp
  const url = site.absoluteUrl(site.paths.mcp)
  return [
    { client: 'Claude Code', language: 'sh', code: `claude mcp add --transport http ${name} ${url}` },
    {
      client: 'Cursor',
      file: '.cursor/mcp.json',
      language: 'json',
      code: JSON.stringify({ mcpServers: { [name]: { url } } }),
    },
    {
      client: 'VS Code',
      file: '.vscode/mcp.json',
      language: 'json',
      code: JSON.stringify({ servers: { [name]: { type: 'http', url } } }),
    },
  ]
}
