// Adapted from johno/june@33402905 apps/www/app/markdown/routes.ts.
import { type NavItem, nav, pages } from '../app/nav'
import { markdownPath } from '../mdx/page-metadata.mjs'

export { markdownPath }

/** Every route with a Markdown representation: the homepage and every page in the nav. */
export const markdownRoutes: string[] = ['/', ...pages.map((page) => page.href)]

const routes = new Set(markdownRoutes)

/** Whether `href` has a Markdown representation. */
export const hasMarkdown = (href: string) => routes.has(href)

/** The docs sitemap: a Markdown file of its own, not a page's representation. */
export const sitemapPath = '/sitemap.md'

/**
 * The route an explicit `.md` path names, if it names one with a Markdown
 * representation. A lookup in the nav's routes, so a path can never name a
 * file.
 */
export function routeOfMarkdownPath(pathname: string): string | undefined {
  if (pathname === '/index.md') return '/'
  if (!pathname.endsWith('.md')) return undefined
  const href = pathname.slice(0, -3)
  return href !== '/' && routes.has(href) ? href : undefined
}

/**
 * Where the proxy rewrites a Markdown request: one route handler serves every
 * representation. robots.txt keeps crawlers to the `.md` URLs.
 */
export const markdownHandlerPath = '/markdown'

/** The handler path that serves `href`'s Markdown. */
export const handlerPathOf = (href: string) => (href === '/' ? markdownHandlerPath : `${markdownHandlerPath}${href}`)

/** A run of pages as the indexes list them: a nav section, or one group of a section's pages. */
export interface IndexSection {
  title: string
  items: NavItem[]
}

/**
 * The nav as the agent indexes list it, in reading order. A section with
 * groups lists each group as its own section: "Section: Group".
 */
export const indexSections: IndexSection[] = nav.flatMap((section) =>
  section.groups
    ? section.groups.map((group) => ({ title: `${section.title}: ${group.title}`, items: group.items }))
    : [{ title: section.title, items: section.items ?? [] }],
)

const sectionOfRoute = new Map(indexSections.flatMap((section) => section.items.map((item) => [item.href, section.title])))

/** The index section a nav page is in. */
export const sectionOf = (href: string) => sectionOfRoute.get(href) ?? ''
