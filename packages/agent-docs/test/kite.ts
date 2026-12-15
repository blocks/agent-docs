import { createAgentDocs, createSite, type SiteOptions } from '../src/index.js'
import { mdxToMarkdown } from '../src/mdx.js'

/** A made-up docs site: Kite, a chart library. */
export const options: SiteOptions = {
  url: 'https://kite.example',
  title: 'Kite',
  description: 'Kite draws charts from plain arrays.',
  nav: [
    { title: 'Getting started', items: [{ title: 'Install', href: '/install' }] },
    {
      title: 'Reference',
      items: [{ title: 'Overview', href: '/reference' }],
      groups: [{ title: 'Functions', items: [{ title: 'chart()', href: '/reference/chart' }] }],
    },
  ],
  mcp: { name: 'kite', uri: 'kite://docs/' },
}

export const site = createSite(options)

export const pages: Record<string, string> = {
  '/install': `export const metadata = { title: 'Install' }

# Install

Add Kite to a project, then draw a [chart](/reference/chart#options).

\`\`\`sh
npm install kite
\`\`\`
`,
  '/reference': `---
title: Overview
description: >
  Every function,
  and what it draws.
---

# Reference

Kite has one function, [chart()](/reference/chart).
`,
  '/reference/chart': `export const metadata = { title: 'chart()', description: 'Every option of chart().' }

# chart()

Draws an array of numbers.

## Options

Pass \`width\` and \`max_height\`.

### The \`max_height\` option

Taller charts scroll.

## Options

A second heading with the same text.
`,
}

export const docs = createAgentDocs(site, {
  page: (href) =>
    href === '/'
      ? { title: 'Kite', description: site.description, markdown: `# Kite\n\nStart with [Install](${site.link('/install')}).` }
      : mdxToMarkdown(pages[href] ?? '', { link: site.link }),
})
