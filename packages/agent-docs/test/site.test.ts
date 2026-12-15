import { describe, expect, test } from 'bun:test'
import { createSite, mcpSetups, prefersMarkdown } from '../src/index.js'
import { options, site } from './kite.js'

const browser = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'

describe('the nav', () => {
  test('a group is listed as a section of its own, after the pages beside it', () => {
    expect(site.sections.map(({ title }) => title)).toEqual(['Getting started', 'Reference', 'Reference: Functions'])
    expect(site.routes).toEqual(['/', '/install', '/reference', '/reference/chart'])
  })

  test('a page listed twice is one page, and an empty section is none', () => {
    const { pages, sections } = createSite({
      ...options,
      nav: [...options.nav, { title: 'Again', items: [{ title: 'Install', href: '/install' }] }, { title: 'Empty', items: [] }],
    })
    expect(pages).toHaveLength(3)
    expect(sections.at(-1)?.title).toBe('Again')
  })

  test.each(['install', '/install/', '/install#now', '/install?x', 'https://kite.example/install', ''])(
    'refuses %p, which is not a route',
    (href) => {
      expect(() => createSite({ ...options, nav: [{ title: 'Guides', items: [{ title: 'x', href }] }] })).toThrow('is a route')
    },
  )

  test('refuses a url with a path, and a resource uri that pages cannot extend', () => {
    expect(() => createSite({ ...options, url: 'https://example.com/docs' })).toThrow('is an origin, such as https://example.com')
    expect(() => createSite({ ...options, mcp: { name: 'kite', uri: 'kite://docs' } })).toThrow('what page URIs start with')
  })
})

describe('Accept', () => {
  test.each([null, '', '*/*', browser, 'text/html', 'text/*', 'application/json', 'text/markdown;q=0', 'text/html, text/markdown;q=0.5'])(
    '%p gets the page',
    (accept) => expect(prefersMarkdown(accept)).toBe(false),
  )
  test.each(['text/markdown', 'TEXT/MARKDOWN; charset=utf-8', 'text/markdown, text/html;q=0.9, */*;q=0.8', 'text/html;q=0.5, text/markdown;q=0.8', 'text/html, text/markdown'])(
    '%p gets Markdown',
    (accept) => expect(prefersMarkdown(accept)).toBe(true),
  )
})

describe('a request', () => {
  test('names a page by its route and Accept, or by its .md URL', () => {
    expect(site.negotiate('/reference/chart', 'text/markdown')).toEqual({ kind: 'markdown', href: '/reference/chart' })
    expect(site.negotiate('/reference/chart', browser)).toEqual({ kind: 'page' })
    expect(site.negotiate('/reference/chart.md', browser)).toEqual({ kind: 'markdown', href: '/reference/chart' })
    expect(site.negotiate('/index.md', null)).toEqual({ kind: 'markdown', href: '/' })
    expect(site.negotiate('/', 'text/markdown')).toEqual({ kind: 'markdown', href: '/' })
  })

  test.each(['/nope.md', '/.md', '/install/.md', '/../.env.md', '/%2e%2e/install.md', '/reference/index.md'])(
    '%p has no Markdown behind it',
    (path) => expect(site.negotiate(path, null)).toEqual({ kind: 'not-found' }),
  )

  test('for anything else is the site’s own', () => {
    for (const path of ['/pricing', '/sitemap.md', '/llms.txt', '/markdown', '/markdown/install']) {
      expect(site.negotiate(path, 'text/markdown')).toEqual({ kind: 'page' })
    }
  })

  test('for the homepage finds no Markdown when it has none', () => {
    const without = createSite({ ...options, home: false })
    expect(without.negotiate('/', 'text/markdown')).toEqual({ kind: 'page' })
    expect(without.negotiate('/index.md', null)).toEqual({ kind: 'not-found' })
    expect(without.resources.find(({ title }) => title === 'Markdown pages')?.href).toBe('/install.md')
  })
})

test('a link goes to the Markdown of a page that has some', () => {
  expect(site.link('/reference/chart#options')).toBe('https://kite.example/reference/chart.md#options')
  expect(site.link('/')).toBe('https://kite.example/index.md')
  expect(site.link('/pricing?plan=pro')).toBe('https://kite.example/pricing?plan=pro')
  for (const other of ['#options', '//cdn.example/x.png', 'https://example.com/install', 'mailto:kite@example.com', 'chart']) {
    expect(site.link(other)).toBe(other)
  }
})

describe('resolve', () => {
  const based = createSite({
    ...options,
    aliases: ['https://www.kite.example'],
    base: '/docs',
    nav: [{ title: 'Docs', items: ['/docs', '/docs/install', '/changelog'].map((href) => ({ title: href, href })) }],
  })

  test('takes every form of a page that an agent is likely to have', () => {
    for (const path of [
      '/docs/install',
      'docs/install',
      'install',
      '/install/',
      ' /docs/install.md#sh ',
      'https://kite.example/docs/install?ref=x',
      'https://www.kite.example/docs/install.md',
    ]) {
      expect(based.resolve(path)).toBe('/docs/install')
    }
    expect(based.resolve('changelog')).toBe('/changelog')
    // The base's own page.
    expect(based.resolve('/')).toBe('/docs')
    expect(based.resolve('https://kite.example')).toBe('/docs')
  })

  test.each(['/nope', 'nope.md', '../install', '/docs/../.env', 'https://example.com/docs/install', 'file:///docs/install', 'https://', ''])(
    'finds no page at %p',
    (path) => expect(site.resolve(path)).toBeUndefined(),
  )
})

test('only a page with Markdown can advertise it', () => {
  expect(site.alternates('/install')).toEqual({ canonical: '/install', types: { 'text/markdown': '/install.md' } })
  expect(() => site.alternates('/pricing')).toThrow('Is it in the nav?')
})

test('the interfaces are listed where the site serves them, and a site can change the list', () => {
  expect(site.resources.map(({ href }) => href)).toEqual(['/mcp', '/llms.txt', '/index.md', '/sitemap.md', '/llms-full.txt'])
  const moved = createSite({ ...options, mcp: undefined, paths: { sitemap: '/docs/sitemap.md' }, resources: (all) => all.slice(0, 3) })
  expect(moved.resources.map(({ href }) => href)).toEqual(['/llms.txt', '/index.md', '/docs/sitemap.md'])
})

test('the MCP clients’ setup names the server and its URL', () => {
  const setups = mcpSetups(site)
  expect(setups[0]?.code).toBe('claude mcp add --transport http kite https://kite.example/mcp')
  for (const { language, code } of setups.slice(1)) {
    expect(language).toBe('json')
    expect(JSON.stringify(JSON.parse(code))).toContain('"kite":{')
  }
  expect(() => mcpSetups(createSite({ ...options, mcp: undefined }))).toThrow('no `mcp` server')
})
