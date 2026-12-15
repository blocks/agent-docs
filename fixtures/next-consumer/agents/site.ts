import { createSite } from '@blocks/agent-docs'

export const site = createSite({
  url: process.env.DOCS_ORIGIN ?? 'http://localhost:3000',
  title: 'Kite',
  description: 'Kite draws charts from plain arrays.',
  nav: [
    { title: 'Getting started', items: [{ title: 'Install', href: '/install' }] },
    { title: 'Reference', items: [{ title: 'chart()', href: '/reference/chart' }] },
    { title: 'Integrations', items: [{ title: 'Next.js', href: '/integrations/next.js' }] },
  ],
  mcp: { name: 'kite', uri: 'kite://docs/' },
})
