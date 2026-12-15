import { absoluteUrl } from '../site'

/** How one MCP client connects to the docs' server. */
export interface McpClientSetup {
  client: string
  /** Where the configuration goes, when it's a file. */
  file?: string
  language: 'sh' | 'json'
  code: string
}

export const mcpServerName = 'blocks-policy'

/**
 * Connecting the common clients to the docs' MCP server, at the configured
 * origin. The MCP page renders these, and its Markdown writes the same
 * blocks.
 */
export function mcpSetups(): McpClientSetup[] {
  const url = absoluteUrl('/mcp')
  return [
    { client: 'Claude Code', language: 'sh', code: `claude mcp add --transport http ${mcpServerName} ${url}` },
    {
      client: 'Cursor',
      file: '.cursor/mcp.json',
      language: 'json',
      code: JSON.stringify({ mcpServers: { [mcpServerName]: { url } } }),
    },
    {
      client: 'VS Code',
      file: '.vscode/mcp.json',
      language: 'json',
      code: JSON.stringify({ servers: { [mcpServerName]: { type: 'http', url } } }),
    },
  ]
}
