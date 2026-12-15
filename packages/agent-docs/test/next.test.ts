import { describe, expect, test } from 'bun:test'
import { NextRequest } from 'next/server.js'
import { createSite, NoMarkdownError } from '../src/index.js'
import { markdownProxy, markdownRoute } from '../src/next.js'
import { docs, options, site } from './kite.js'

const ask = (path: string, accept = 'text/html', proxy = markdownProxy(site)) =>
  proxy(new NextRequest(`https://kite.example${path}`, { headers: { accept } }))

describe('the proxy', () => {
  test.each([
    ['/reference/chart.md', 'text/html', '/markdown/reference/chart'],
    ['/reference/chart?theme=dark', 'text/markdown', '/markdown/reference/chart'],
    ['/index.md', '*/*', '/markdown'],
    ['/', 'text/markdown', '/markdown'],
  ])('rewrites %p with Accept: %p to the handler', (path, accept, handler) => {
    expect(ask(path, accept)?.headers.get('x-middleware-rewrite')).toBe(`https://kite.example${handler}`)
  })

  test('answers an unknown .md URL itself', async () => {
    const response = ask('/nope.md')
    expect(response?.status).toBe(404)
    expect(response?.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
  })

  test('sends the interfaces to their routes, past any sign-in the site has', () => {
    for (const path of ['/llms.txt', '/llms-full.txt', '/sitemap.md', '/mcp', '/markdown', '/markdown/install']) {
      expect(ask(path)?.headers.get('x-middleware-next')).toBe('1')
    }
  })

  test('leaves every other request to the site, /mcp included when it isn’t the docs’', () => {
    for (const path of ['/', '/install', '/pricing', '/markdowns', '/logo.png', '/mcp/admin']) expect(ask(path)).toBeUndefined()
    expect(ask('/pricing', 'text/markdown')).toBeUndefined()
    expect(ask('/mcp', '*/*', markdownProxy(createSite({ ...options, mcp: undefined })))).toBeUndefined()
  })
})

test('the handler has every page that the proxy rewrites to', async () => {
  const { generateStaticParams, GET } = markdownRoute(docs)
  const get = (path?: string[]) => GET(new Request('https://kite.example/markdown'), { params: Promise.resolve({ path }) })
  expect(generateStaticParams()).toEqual([{ path: [] }, { path: ['install'] }, { path: ['reference'] }, { path: ['reference', 'chart'] }])
  for (const { path } of generateStaticParams()) {
    const href = `/${path.join('/')}`
    const rewritten = new URL(ask(href, 'text/markdown')?.headers.get('x-middleware-rewrite') ?? '').pathname
    expect(rewritten).toBe(href === '/' ? '/markdown' : `/markdown${href}`)
    expect(await (await get(path)).text()).toBe((await docs.load(href)).markdown)
  }
  // Next leaves `path` out for the route's own URL.
  expect((await get()).headers.get('link')).toBe('<https://kite.example/>; rel="canonical"')
  await expect(get(['..', '.env'])).rejects.toBeInstanceOf(NoMarkdownError)
})
