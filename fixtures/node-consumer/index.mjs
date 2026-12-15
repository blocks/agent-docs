// Serves docs from plain Node with the packed @blocks/agent-docs, with neither
// Next nor the MCP SDK installed. Any wrong result throws, so the process
// exits non-zero.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { createAgentDocs, createSite } from '@blocks/agent-docs'
import { mdxToMarkdown } from '@blocks/agent-docs/mdx'
import remarkAgentDocs from '@blocks/agent-docs/remark'

const { version } = createRequire(import.meta.url)('@blocks/agent-docs/package.json')
assert.equal(typeof remarkAgentDocs, 'function')
await assert.rejects(import('@blocks/agent-docs/next'), /next/)
await assert.rejects(import('@blocks/agent-docs/mcp'), /@modelcontextprotocol\/server/)

const site = createSite({
  url: 'https://kite.example',
  title: 'Kite',
  description: 'Kite draws charts from plain arrays.',
  nav: [{ title: 'Guides', items: [{ title: 'Install', href: '/install' }] }],
})
const pages = {
  '/': '# Kite\n\nDraws charts. Start with [Install](/install).',
  '/install': "export const metadata = { title: 'Install' }\n\n# Install\n\nAdd Kite to a project.\n\n<Note>Needs a browser.</Note>\n",
}
const docs = createAgentDocs(site, {
  page: (href) =>
    mdxToMarkdown(pages[href], { link: site.link, components: { Note: (element) => `> ${element.children()}` } }),
})

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, site.url)
  const answer = await docs.respond(pathname, request.headers.accept)
  if (!answer) return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>The page</h1>')
  response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text())
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  const get = async (path, accept = '*/*') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: { accept } })
    return { status: response.status, type: response.headers.get('content-type'), body: await response.text() }
  }
  const install = { status: 200, type: 'text/markdown; charset=utf-8', body: '# Install\n\nAdd Kite to a project.\n\n> Needs a browser.\n' }
  assert.deepEqual(await get('/install.md'), install)
  assert.deepEqual(await get('/install', 'text/markdown'), install)
  assert.equal((await get('/install')).body, '<h1>The page</h1>')
  assert.equal((await get('/nope.md')).status, 404)
  assert.match((await get('/index.md')).body, /\[Install\]\(https:\/\/kite\.example\/install\.md\)/)
  assert.match((await get('/llms.txt')).body, /^- \[Install\]\(https:\/\/kite\.example\/install\.md\): Add Kite to a project\.$/m)
  assert.deepEqual((await docs.search('browser')).map(({ href }) => href), ['/install'])
} finally {
  server.close()
}

console.log(`node ${process.version}: @blocks/agent-docs ${version} passed, without Next or the MCP SDK`)
