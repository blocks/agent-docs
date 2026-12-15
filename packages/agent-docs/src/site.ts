import { prefersMarkdown } from './negotiate.js'
import { type AgentResource, standardResources } from './resources.js'

export interface NavItem {
  title: string
  /** The page's route, e.g. `/guides/writing-policies`. */
  href: string
}

/** A named run of pages inside a section. */
export interface NavGroup {
  title: string
  items: readonly NavItem[]
}

export interface NavSection {
  title: string
  items?: readonly NavItem[]
  groups?: readonly NavGroup[]
}

/** A run of pages as the agent indexes list them: a nav section, or one group of a section's pages. */
export interface IndexSection {
  title: string
  items: readonly NavItem[]
}

/** What the docs' MCP server is called. */
export interface McpIdentity {
  /** The server's name, and what a client's configuration calls it, e.g. `blocks-policy`. */
  name: string
  /** What every page's resource URI starts with, e.g. `blocks://policy/`. */
  uri: string
}

/** Where the docs serve each interface that isn't a page's Markdown. */
export interface SitePaths {
  llms: string
  llmsFull: string
  sitemap: string
  mcp: string
  /** The route handler that a proxy rewrites Markdown requests to. Keep crawlers out of it in robots.txt. */
  handler: string
}

export interface SiteOptions {
  /** The docs' public origin, e.g. `https://policy.example.com`. Every URL an agent gets is absolute, at this origin. */
  url: string | URL
  /** Other origins that serve the same docs, whose URLs `get_doc` accepts too. */
  aliases?: readonly (string | URL)[]
  title: string
  /** A sentence or two on what the docs cover. */
  description: string
  /** Every page with Markdown, in reading order. Nothing outside it can be requested. */
  nav: readonly NavSection[]
  /** Whether the homepage, `/`, has Markdown too, at `/index.md`. Defaults to true. */
  home?: boolean
  /** Where most pages live, e.g. `/docs`, so that `quickstart` also names `/docs/quickstart`. */
  base?: string
  /** The docs' MCP server. Leave it out if they have none. */
  mcp?: McpIdentity
  paths?: Partial<Omit<SitePaths, 'llms' | 'llmsFull'>>
  /** Changes the list of interfaces that llms.txt ends with, given the standard one. */
  resources?: (standard: AgentResource[]) => AgentResource[]
}

export type Negotiation =
  /** Serve `href`'s Markdown representation. */
  | { kind: 'markdown'; href: string }
  /** An explicit `.md` URL with nothing behind it. */
  | { kind: 'not-found' }
  /** Serve the page as usual. */
  | { kind: 'page' }

/**
 * What the docs are and which routes have Markdown. It holds no page content,
 * so a proxy can import it without pulling in the code that reads pages.
 */
export interface Site {
  readonly url: URL
  readonly title: string
  readonly description: string
  /** The nav as the agent indexes list it, in reading order. */
  readonly sections: readonly IndexSection[]
  /** Every page in the nav, once each, in reading order. */
  readonly pages: readonly NavItem[]
  /** Every route with Markdown: the homepage, if it has some, then every page. */
  readonly routes: readonly string[]
  readonly paths: Readonly<SitePaths>
  readonly mcp: Readonly<McpIdentity> | undefined
  /** The docs' interfaces for agents, in the order an agent would use them. */
  readonly resources: readonly AgentResource[]
  /** An absolute URL on the docs site for a root-relative path. */
  absoluteUrl(path: string): string
  /** Whether a route has Markdown. */
  hasMarkdown(href: string): boolean
  /**
   * A link as the docs' Markdown writes it. A root-relative link becomes an
   * absolute URL, at the page's Markdown when it has some, so an agent can
   * follow it without a second request. Every other link, including a
   * `#heading` on the same page, is left alone.
   */
  link(url: string): string
  /**
   * The one decision every request's representation comes from: an explicit
   * `.md` URL, the same URL with `Accept: text/markdown`, or the HTML page.
   */
  negotiate(pathname: string, accept: string | null): Negotiation
  /**
   * The route a path names, in any of the forms an agent is likely to have: a
   * route, a route without its slash, a docs URL, or either with `.md`. Only
   * pages in the nav resolve; anything else is undefined.
   */
  resolve(path: string): string | undefined
  /** A page's `alternates`, as Next's metadata takes them: its canonical route and its Markdown. */
  alternates(href: string): { canonical: string; types: { 'text/markdown': string } }
}

/**
 * A route's explicit Markdown path: `/reference/api` is `/reference/api.md`,
 * and the homepage is `/index.md`.
 */
export const markdownPath = (href: string): string => (href === '/' ? '/index.md' : `${href}.md`)

/**
 * The nav as the agent indexes list it. A section with groups lists each
 * group as its own section, "Section: Group", after any pages of its own.
 */
function indexSections(nav: readonly NavSection[]): IndexSection[] {
  return nav
    .flatMap(({ title, items = [], groups = [] }) => [
      { title, items },
      ...groups.map((group) => ({ title: `${title}: ${group.title}`, items: group.items })),
    ])
    .filter((section) => section.items.length > 0)
}

/** An origin, refusing a URL whose path would be silently dropped. */
function originOf(value: string | URL): URL {
  const url = new URL(value)
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`A docs site's url is an origin, such as ${url.origin}, not ${url.href}. Routes go in the nav.`)
  }
  return url
}

export function createSite(options: SiteOptions): Site {
  const { title, description, base, mcp } = options
  const url = originOf(options.url)
  const origins = new Set([url, ...(options.aliases ?? []).map(originOf)].map(({ origin }) => origin))
  const paths: SitePaths = {
    llms: '/llms.txt',
    llmsFull: '/llms-full.txt',
    sitemap: '/sitemap.md',
    mcp: '/mcp',
    handler: '/markdown',
    ...options.paths,
  }
  if (mcp && !/^[a-z][a-z\d+.-]*:\/\/(?:.*\/)?$/i.test(mcp.uri)) {
    throw new Error(`The MCP server's uri is what page URIs start with, such as docs:// or acme://docs/, not ${mcp.uri}`)
  }

  const sections = indexSections(options.nav)
  const pages: NavItem[] = []
  const inNav = new Set<string>()
  for (const item of sections.flatMap((section) => section.items)) {
    if (!/^\/(?:[^?#]*[^/?#])?$/.test(item.href)) {
      throw new Error(`A nav href is a route such as /guides/start, not ${item.href}`)
    }
    if (inNav.has(item.href)) continue
    inNav.add(item.href)
    pages.push(item)
  }
  const routes = new Set([...((options.home ?? true) ? ['/'] : []), ...inNav])

  const absoluteUrl = (path: string) => new URL(path, url).href
  const hasMarkdown = (href: string) => routes.has(href)

  /** The route an explicit `.md` path names. A lookup, so a path can never name a file. */
  function routeOf(path: string): string | undefined {
    if (path === '/index.md') return routes.has('/') ? '/' : undefined
    const href = path.slice(0, -'.md'.length)
    return href !== '/' && routes.has(href) ? href : undefined
  }

  const example = routes.values().next().value
  const standard = standardResources(paths, markdownPath(example ?? '/'), mcp)

  return {
    url,
    title,
    description,
    sections,
    pages,
    routes: [...routes],
    paths,
    mcp,
    resources: options.resources ? options.resources(standard) : standard,
    absoluteUrl,
    hasMarkdown,

    link(target) {
      if (!target.startsWith('/') || target.startsWith('//')) return target
      const at = target.search(/[?#]/)
      const route = at === -1 ? target : target.slice(0, at)
      const rest = at === -1 ? '' : target.slice(at)
      return absoluteUrl((hasMarkdown(route) ? markdownPath(route) : route) + rest)
    },

    negotiate(pathname, accept) {
      // Not a 404, though no one should ask for it: a Next server bound to
      // 127.0.0.1 fetches its own rewrite, which runs the proxy again.
      if (pathname === paths.handler || pathname.startsWith(`${paths.handler}/`)) return { kind: 'page' }
      if (pathname === paths.sitemap) return { kind: 'page' }
      if (pathname.endsWith('.md')) {
        const href = routeOf(pathname)
        return href ? { kind: 'markdown', href } : { kind: 'not-found' }
      }
      return hasMarkdown(pathname) && prefersMarkdown(accept) ? { kind: 'markdown', href: pathname } : { kind: 'page' }
    },

    resolve(input) {
      let path = input.trim()
      if (/^[a-z][a-z\d+.-]*:/i.test(path)) {
        if (!URL.canParse(path)) return undefined
        const { origin, pathname } = new URL(path)
        if (!origins.has(origin)) return undefined
        path = pathname
      }
      path = (path.split(/[?#]/)[0] ?? '').replace(/\/+$/, '').replace(/^\/*/, '/')
      const href = path === '/index.md' ? '/' : path.replace(/(?<=[^/])\.md$/, '')
      // Under a base, `/` is the base's own page.
      return [href, `${base ?? ''}${href === '/' ? '' : href}`].find((candidate) => inNav.has(candidate))
    },

    alternates(href) {
      if (!hasMarkdown(href)) throw new Error(`${href} has no Markdown to advertise. Is it in the nav?`)
      return { canonical: href, types: { 'text/markdown': markdownPath(href) } }
    },
  }
}
