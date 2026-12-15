// Adapted from johno/june@33402905 apps/www/app/markdown/agent-resources.ts.
import { sitemapPath } from './routes'

/** One of the docs' interfaces for agents, as the homepage and indexes list it. */
export interface AgentResource {
  title: string
  /** A root-relative path on the docs site. */
  href: string
  description: string
}

/** The docs' machine-facing entry points, in the order an agent would use them. */
export const agentResources: AgentResource[] = [
  {
    title: 'MCP server',
    href: '/mcp',
    description:
      'The docs as an MCP server over Streamable HTTP, public and without auth: `search_docs` and `get_doc` tools, and every page as a `blocks://policy/…` resource.',
  },
  {
    title: 'llms.txt',
    href: '/llms.txt',
    description: "The index of the docs for agents: every page's Markdown URL with what it's for.",
  },
  {
    title: 'Markdown pages',
    href: '/index.md',
    description: 'Every docs page as Markdown: add `.md` to its path, or request it with `Accept: text/markdown`.',
  },
  {
    title: 'Docs sitemap',
    href: sitemapPath,
    description: "The docs' sections and pages as a nested Markdown list, linking each page's Markdown.",
  },
  {
    title: 'llms-full.txt',
    href: '/llms-full.txt',
    description: 'Every docs page in one file, in reading order. For one page at a time, prefer llms.txt.',
  },
]
