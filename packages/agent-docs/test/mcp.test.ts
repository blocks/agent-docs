import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { type AgentDocs, createAgentDocs, createSite } from '../src/index.js'
import { createDocsMcpServer, type DocsMcpOptions, mcpRoute } from '../src/mcp.js'
import { docs, options, site } from './kite.js'

const endpoint = new URL('https://kite.example/mcp')

/** A client of the real route handler over Streamable HTTP, without a network. */
async function connect(served: AgentDocs, mcp: DocsMcpOptions = {}, mode: 'legacy' | 'auto' = 'auto') {
  const { POST } = mcpRoute(() => createDocsMcpServer(served, mcp))
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode } })
  await client.connect(new StreamableHTTPClientTransport(endpoint, { fetch: (url, init) => POST(new Request(url, init)) }))
  return client
}

const textOf = (result: { content?: unknown }) => (result.content as { text: string }[]).map(({ text }) => text).join('')

let client: Client
beforeAll(async () => {
  client = await connect(docs, { topics: 'a function or an option', queries: ['max_height', 'npm install', 'chart'], contents: 'Pages have code.' })
})
afterAll(() => client.close())

const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })

describe('the server', () => {
  test('speaks the 2026-07-28 revision, and 2025’s to clients that only know it', async () => {
    const legacy = await connect(docs, {}, 'legacy')
    expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28')
    expect(legacy.getNegotiatedProtocolVersion()).toStartWith('2025-')
    expect((await legacy.listTools()).tools).toHaveLength(2)
    await legacy.close()
  })

  test('says what it covers and how to ask it', async () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'kite', title: 'Kite' })
    const instructions = client.getInstructions()
    for (const words of [site.description, 'a function or an option', 'Pages have code.', 'https://kite.example/llms.txt', 'kite://docs/']) {
      expect(instructions).toContain(words)
    }
    const { tools } = await client.listTools()
    expect(tools.map(({ name }) => name).sort()).toEqual(['get_doc', 'search_docs'])
    for (const { annotations, outputSchema } of tools) {
      expect(annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      expect(outputSchema).toBeDefined()
    }
    expect(JSON.stringify(tools)).toContain('e.g. `max_height`, `npm install` or `chart`')
    expect(JSON.stringify(tools)).toContain('a route like `/install` or `/reference`')
  })

  test('can take the site’s own instructions, and tools beside these', async () => {
    const { POST } = mcpRoute(() => {
      const server = createDocsMcpServer(docs, { instructions: 'Ask nicely.', version: '2.1.0' })
      server.registerTool('ping', { description: 'Ping.' }, () => ({ content: [{ type: 'text', text: 'pong' }] }))
      return server
    })
    const other = new Client({ name: 'test', version: '1.0.0' })
    await other.connect(new StreamableHTTPClientTransport(endpoint, { fetch: (url, init) => POST(new Request(url, init)) }))
    expect(other.getInstructions()).toBe('Ask nicely.')
    expect(other.getServerVersion()?.version).toBe('2.1.0')
    expect(textOf(await other.callTool({ name: 'ping' }))).toBe('pong')
    await other.close()
  })

  test('needs a name, and examples that exist', () => {
    const unnamed = createAgentDocs(createSite({ ...options, mcp: undefined }), { page: docs.load })
    expect(() => createDocsMcpServer(unnamed)).toThrow('Give the site an `mcp` name and uri')
    expect(() => createDocsMcpServer(docs, { pages: ['/nope'] })).toThrow("/nope is an example in the MCP server, but isn't in the nav")
  })
})

describe('search_docs', () => {
  test('returns ranked sections that get_doc can read', async () => {
    const result = await call('search_docs', { query: 'max_height option', limit: 1 })
    const hit = {
      title: 'chart()',
      section: 'Reference: Functions',
      heading: 'The max_height option',
      url: 'https://kite.example/reference/chart#the-max_height-option',
      markdownUrl: 'https://kite.example/reference/chart.md',
      uri: 'kite://docs/reference/chart',
      excerpt: 'Taller charts scroll.',
    }
    expect(result.structuredContent).toEqual({ query: 'max_height option', results: [hit] })
    expect(textOf(result)).toBe(`1. chart() › The max_height option (Reference: Functions)\n   ${hit.url}\n   ${hit.uri}\n   ${hit.excerpt}`)
    expect((await call('get_doc', { path: hit.uri })).isError).toBeFalsy()
  })

  test('says so when nothing matches, which is not an error', async () => {
    const result = await call('search_docs', { query: 'kubernetes' })
    expect(result.isError).toBeFalsy()
    expect(result.structuredContent).toEqual({ query: 'kubernetes', results: [] })
    expect(textOf(result)).toContain('No docs match "kubernetes"')
  })

  test.each([{}, { query: ' ' }, { query: 42 }, { query: 'x'.repeat(201) }, { query: 'chart', limit: 0 }, { query: 'chart', limit: 21 }])(
    'refuses %p',
    async (args) => expect((await call('search_docs', args)).isError).toBe(true),
  )
})

describe('get_doc', () => {
  test.each(['/reference/chart', 'reference/chart.md', 'https://kite.example/reference/chart#options', 'kite://docs/reference/chart'])(
    'reads %p, as the site serves it',
    async (path) => {
      const result = await call('get_doc', { path })
      expect(textOf(result)).toBe((await (await docs.respond('/reference/chart.md'))?.text()) ?? '')
      expect(result.structuredContent).toEqual({
        title: 'chart()',
        description: 'Every option of chart().',
        url: 'https://kite.example/reference/chart',
        markdownUrl: 'https://kite.example/reference/chart.md',
        uri: 'kite://docs/reference/chart',
      })
    },
  )

  test.each(['/nope', '../../.env', '/reference/../.env', 'https://example.com/install', 'file:///etc/passwd', 'kite://docs/../../etc/passwd', 'kite://docs/nope', 'other://docs/install'])(
    'finds no page at %p',
    async (path) => {
      const result = await call('get_doc', { path })
      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain(`No docs page at "${path}"`)
    },
  )
})

describe('resources', () => {
  test('are every page, by uri', async () => {
    const { resources } = await client.listResources()
    expect(resources.map(({ uri, title }) => [uri, title])).toEqual([
      ['kite://docs/install', 'Install'],
      ['kite://docs/reference', 'Overview'],
      ['kite://docs/reference/chart', 'chart()'],
    ])
    for (const { uri } of resources) {
      const { contents } = await client.readResource({ uri })
      expect(contents).toEqual([{ uri, mimeType: 'text/markdown', text: textOf(await call('get_doc', { path: uri })) }])
    }
    await expect(client.readResource({ uri: 'kite://docs/nope' })).rejects.toThrow()
  })

  test.each(['docs://', 'docs://kite/'])('work with the prefix %p, for a homepage in the nav too', async (uri) => {
    const nav = [{ title: 'Docs', items: ['/', '/Install', '/guides/one'].map((href) => ({ title: href, href })) }]
    const served = createAgentDocs(createSite({ ...options, nav, mcp: { name: 'docs', uri } }), {
      page: (href) => ({ title: href, description: href, markdown: `At ${href}` }),
    })
    const other = await connect(served)
    const { resources } = await other.listResources()
    expect(resources.map((resource) => resource.uri)).toEqual([`${uri}index`, `${uri}Install`, `${uri}guides/one`])
    for (const resource of resources) {
      expect(await other.readResource({ uri: resource.uri })).toMatchObject({ contents: [{ text: `At ${resource.title}\n` }] })
      expect(textOf(await other.callTool({ name: 'get_doc', arguments: { path: resource.uri } }))).toBe(`At ${resource.title}\n`)
    }
    await other.close()
  })
})

test('any origin may call it, a browser’s included', async () => {
  const { OPTIONS, POST, GET } = mcpRoute(() => createDocsMcpServer(docs))
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  const answer = await POST(new Request(endpoint, { method: 'POST', body: '{not json', headers }))
  expect(answer.status).toBe(400)
  for (const response of [OPTIONS(), answer, await GET(new Request(endpoint))]) {
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
  }
  expect(OPTIONS().status).toBe(204)
})
