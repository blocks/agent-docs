import { describe, expect, test } from 'bun:test'
import { compile } from '@mdx-js/mdx'
import rehypeSlug from 'rehype-slug'
import { createAgentDocs, createSite, NoMarkdownError } from '../src/index.js'
import { mdxToMarkdown } from '../src/mdx.js'
import { docs, options, pages, site } from './kite.js'

const links = (markdown: string) => [...markdown.matchAll(/\]\((https:[^)]+)\)/g)].map((match) => match[1] ?? '')

describe('a page', () => {
  test('loads with everything an index says about it', async () => {
    expect(await docs.load('/reference')).toEqual({
      href: '/reference',
      url: 'https://kite.example/reference',
      markdownUrl: 'https://kite.example/reference.md',
      title: 'Overview',
      // Folded YAML ends with a newline, which would break its line in llms.txt.
      description: 'Every function, and what it draws.',
      markdown: '# Reference\n\nKite has one function, [chart()](https://kite.example/reference/chart.md).\n',
    })
    expect((await docs.load('/')).markdownUrl).toBe('https://kite.example/index.md')
  })

  test('outside the nav never reaches the loader', async () => {
    const asked: string[] = []
    const { load } = createAgentDocs(site, {
      page: (href) => {
        asked.push(href)
        return { title: 'x', description: 'x', markdown: 'x' }
      },
    })
    for (const href of ['/nope', '/../.env', '/install/', 'install', '']) {
      await expect(load(href)).rejects.toBeInstanceOf(NoMarkdownError)
    }
    expect(asked).toEqual([])
  })

  test('that fails to load says which one it is, and why', async () => {
    const cause = new Error('<Chart> has no Markdown form')
    const { llmsTxt } = createAgentDocs(site, { page: () => Promise.reject(cause) })
    await expect(llmsTxt()).rejects.toMatchObject({ message: '/install: <Chart> has no Markdown form', cause })
  })
})

describe('llms.txt', () => {
  test('is an index of every page by section, then the other interfaces', async () => {
    expect(await docs.llmsTxt()).toBe(`# Kite

> Kite draws charts from plain arrays.

Every link below is a page's Markdown. Any docs page URL also returns Markdown when requested with \`Accept: text/markdown\`.

## Getting started
- [Install](https://kite.example/install.md): Add Kite to a project, then draw a chart.

## Reference
- [Overview](https://kite.example/reference.md): Every function, and what it draws.

## Reference: Functions
- [chart()](https://kite.example/reference/chart.md): Every option of chart().

## Agent resources
${site.resources.map(({ title, href, description }) => `- [${title}](https://kite.example${href}): ${description}`).join('\n')}
`)
  })

  test('opens with the summary, if there is one', async () => {
    const { llmsTxt } = createAgentDocs(site, { page: () => ({ title: 'x', description: 'x', markdown: 'x' }), summary: 'More.' })
    expect(await llmsTxt()).toStartWith('# Kite\n\n> More.\n')
  })

  test('every link in it is served, as are the ones those pages have', async () => {
    const seen = new Set<string>()
    const queue = links(await docs.llmsTxt())
    for (let url = queue.pop(); url; url = queue.pop()) {
      const { pathname } = new URL(url)
      if (seen.has(pathname) || pathname === site.paths.mcp) continue
      seen.add(pathname)
      const response = await docs.respond(pathname)
      expect([pathname, response?.status]).toEqual([pathname, 200])
      queue.push(...links((await response?.text()) ?? ''))
    }
    expect([...seen].sort()).toEqual([...site.routes.map((href) => (href === '/' ? '/index.md' : `${href}.md`)), '/llms-full.txt', '/llms.txt', '/sitemap.md'].sort())
  })
})

test('llms-full.txt has every page, whole, in the nav’s order', async () => {
  const full = await docs.llmsFullTxt()
  expect(full).toStartWith('# Kite: the complete docs\n\n> Kite draws charts from plain arrays.\n\n3 documents, complete and in reading order.')
  const [, ...documents] = full.split(/^={80}\ntitle: /m)
  expect(documents).toHaveLength(3)
  for (const [index, { href }] of site.pages.entries()) {
    const { title, url, markdownUrl, markdown } = await docs.load(href)
    expect(documents[index]?.trim()).toBe(
      `${title}\nsection: ${site.sections[index]?.title}\nurl: ${url}\nmarkdown: ${markdownUrl}\n${'='.repeat(80)}\n\n${markdown}`.trim(),
    )
  }
})

test('the sitemap is the nav as a nested list', () => {
  expect(docs.sitemap()).toEndWith(`
- Getting started
  - [Install](https://kite.example/install.md)
- Reference
  - [Overview](https://kite.example/reference.md)
- Reference: Functions
  - [chart()](https://kite.example/reference/chart.md)
`)
})

describe('search', () => {
  test('finds the sections that have every word, best first', async () => {
    const [best, ...rest] = await docs.search('max_height option')
    expect(best).toEqual({
      href: '/reference/chart#the-max_height-option',
      title: 'chart()',
      section: 'Reference: Functions',
      heading: 'The max_height option',
      excerpt: 'Taller charts scroll.',
      url: 'https://kite.example/reference/chart#the-max_height-option',
      markdownUrl: 'https://kite.example/reference/chart.md',
    })
    expect(rest.map(({ heading }) => heading)).toEqual(['Options'])
    expect(await docs.search('NPM  install')).toMatchObject([{ href: '/install', excerpt: expect.stringContaining('npm install kite') }])
    expect(await docs.search('kubernetes')).toEqual([])
    expect(await docs.search('  ')).toEqual([])
    expect(await docs.search('chart', 2)).toHaveLength(2)
  })

  test('links to the anchors that rehype-slug gives the page’s HTML', async () => {
    const mdx = '# Page\n\nText.\n\n## `search_docs` and *more*\n\na\n\n## Page\n\na\n\n### What’s [new](/install)?\n\na\n\n## Page\n\na'
    const { search } = createAgentDocs(createSite({ ...options, nav: [{ title: 'A', items: [{ title: 'A', href: '/a' }] }] }), {
      page: () => mdxToMarkdown(mdx),
    })
    const html = String(await compile(mdx, { rehypePlugins: [rehypeSlug], jsx: true }))
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1] ?? '')
    const anchors = (await search('a', 20)).flatMap(({ href }) => href.split('#')[1] ?? [])
    expect(ids).toEqual(['page', 'search_docs-and-more', 'page-1', 'whats-new', 'page-2'])
    // The h1 is the page itself.
    expect(anchors.sort()).toEqual(ids.slice(1).sort())
  })

  test('finds a page once, however many sections list it', async () => {
    const nav = [...options.nav, { title: 'Start here', items: [{ title: 'Install', href: '/install' }] }]
    const { search, llmsTxt } = createAgentDocs(createSite({ ...options, nav }), { page: docs.load })
    expect((await search('npm')).map(({ href, section }) => [href, section])).toEqual([['/install', 'Getting started']])
    expect(await llmsTxt()).toContain('## Start here\n- [Install]')
  })

  test('tries again after a page fails to load', async () => {
    let broken = true
    const { search } = createAgentDocs(site, {
      page: (href) => {
        if (broken) throw new Error('not yet')
        return mdxToMarkdown(pages[href] ?? '')
      },
    })
    await expect(search('chart')).rejects.toThrow('not yet')
    broken = false
    expect(await search('chart')).not.toEqual([])
  })

  test('can be the site’s own', async () => {
    const { search } = createAgentDocs(site, {
      page: () => ({ title: 'x', description: 'x', markdown: 'x' }),
      search: (query, limit) => [{ href: '/install#sh', title: query, section: String(limit), excerpt: '…' }],
    })
    expect(await search('npm')).toEqual([
      { href: '/install#sh', title: 'npm', section: '8', excerpt: '…', url: 'https://kite.example/install#sh', markdownUrl: 'https://kite.example/install.md' },
    ])
  })
})

describe('a response', () => {
  test('is the Markdown of a page, by its .md URL or its Accept header', async () => {
    const byUrl = await docs.respond('/install.md')
    const byAccept = await docs.respond('/install', 'text/markdown')
    expect(byUrl?.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    expect(byUrl?.headers.get('vary')).toBe('Accept')
    expect(byUrl?.headers.get('link')).toBe('<https://kite.example/install>; rel="canonical"')
    const markdown = await byUrl?.text()
    expect(markdown).toStartWith('# Install\n')
    expect(await byAccept?.text()).toBe(markdown)
  })

  test('is each index, with its type', async () => {
    for (const [path, type] of [
      ['/llms.txt', 'text/plain; charset=utf-8'],
      ['/llms-full.txt', 'text/plain; charset=utf-8'],
      ['/sitemap.md', 'text/markdown; charset=utf-8'],
    ] as const) {
      expect((await docs.respond(path))?.headers.get('content-type')).toBe(type)
    }
  })

  test('is a 404 for a .md URL with nothing behind it, and nothing for the rest of the site', async () => {
    const missing = await docs.respond('/nope.md')
    expect(missing?.status).toBe(404)
    expect(await missing?.text()).toContain('https://kite.example/llms.txt lists every page')
    for (const path of ['/install', '/pricing', '/mcp', '/']) expect(await docs.respond(path, 'text/html')).toBeUndefined()
  })
})
