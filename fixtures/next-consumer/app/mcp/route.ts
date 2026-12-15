import { createDocsMcpServer, mcpRoute } from '@blocks/agent-docs/mcp'
import { docs } from '../../agents/docs'

export const dynamic = 'force-dynamic'
export const { GET, POST, DELETE, OPTIONS } = mcpRoute(() => createDocsMcpServer(docs))
