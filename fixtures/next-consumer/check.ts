/**
 * Checks the running site as an agent and a browser see it: `bun check.ts <url>`.
 * The page they should agree on is app/(docs)/install/page.mdx.
 */
import assert from 'node:assert/strict'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const origin = process.argv[2] ?? 'http://localhost:3000'

async function get(path: string, accept = 'text/html,*/*;q=0.8') {
  const response = await fetch(new URL(path, origin), { headers: { accept } })
  return { status: response.status, type: response.headers.get('content-type'), body: await response.text() }
}

const install = `# Install

Add Kite to a project and draw a first chart.

> **Note:** Kite needs a browser. See [the options](${origin}/reference/chart.md#options).

\`\`\`sh
npm install kite
\`\`\`
`

// A page is HTML or Markdown at the same URL, and Markdown at its .md URL.
const markdown = { status: 200, type: 'text/markdown; charset=utf-8', body: install }
assert.deepEqual(await get('/install.md'), markdown)
assert.deepEqual(await get('/install', 'text/markdown'), markdown)
const html = await get('/install')
assert.equal(html.type, 'text/html; charset=utf-8')

// The HTML's head says what the Markdown does, from the remark plugin.
const head = (tag: string) => html.body.match(new RegExp(`<${tag}[^>]*>`))?.[0] ?? ''
assert.match(head('link rel="canonical"'), new RegExp(`href="${origin}/install"`))
assert.match(head('link rel="alternate"'), new RegExp(`type="text/markdown" href="${origin}/install.md"`))
assert.match(head('meta name="description"'), /content="Add Kite to a project and draw a first chart\."/)
assert.match((await get('/')).body, new RegExp(`<link rel="alternate" type="text/markdown" href="${origin}/index.md"`))

// Every page in llms.txt is served, a route with a dot in it included.
const index = await get('/llms.txt')
assert.equal(index.type, 'text/plain; charset=utf-8')
const listed = [...index.body.matchAll(/^- \[.+?\]\((.+?\.md)\): /gm)].map((match) => new URL(match[1] ?? '').pathname)
assert.deepEqual(listed, ['/install.md', '/reference/chart.md', '/integrations/next.js.md', '/index.md', '/sitemap.md'])
for (const path of listed) assert.deepEqual([path, (await get(path)).type], [path, markdown.type])
assert.deepEqual(await get('/integrations/next.js', 'text/markdown'), await get('/integrations/next.js.md'))
assert.ok((await get('/llms-full.txt')).body.includes(install))

const missing = await get('/nope.md')
assert.equal(missing.status, 404)
assert.match(missing.body, /\/llms\.txt lists every page/)

// The MCP server finds a section, whose link opens the page there, and reads the same Markdown.
const client = new Client({ name: 'check', version: '1.0.0' })
await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin)))
const found = await client.callTool({ name: 'search_docs', arguments: { query: 'max_height taller' } })
const { results } = found.structuredContent as { results: { url: string; uri: string }[] }
const { pathname, hash } = new URL(results[0]?.url ?? '')
assert.equal(`${pathname}${hash}`, '/reference/chart#the-max_height-option')
assert.ok((await get(pathname)).body.includes(`id="${hash.slice(1)}"`))
const read = await client.callTool({ name: 'get_doc', arguments: { path: '/install' } })
assert.deepEqual(read.content, [{ type: 'text', text: install }])
const { contents } = await client.readResource({ uri: 'kite://docs/install' })
assert.deepEqual(contents, [{ uri: 'kite://docs/install', mimeType: 'text/markdown', text: install }])
await client.close()

console.log(`${origin}: pages, indexes, HTML heads and the MCP server agree`)
