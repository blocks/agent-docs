import { docsSitemap, llmsFullTxt, llmsTxt } from './discovery.js'
import { indexResponse, markdownResponse, notFoundResponse, sitemapResponse } from './responses.js'
import { createSearch, type SearchMatch } from './search.js'
import { markdownPath, type Site } from './site.js'

/** What one page says, however the site stores it. */
export interface PageMarkdown {
  title: string
  /** A sentence or two on what the page is for, which the indexes list it with. */
  description: string
  markdown: string
}

/** A docs route's Markdown representation, and what an index needs to list it. */
export interface MarkdownDocument extends PageMarkdown {
  /** The canonical route, e.g. `/reference/api`. */
  href: string
  /** The page's canonical URL. */
  url: string
  /** The explicit Markdown URL, e.g. `https://policy.example.com/reference/api.md`. */
  markdownUrl: string
}

/** A search result: the matching section, and where to read it. */
export interface SearchHit extends SearchMatch {
  /** The canonical page URL, at the matching heading. */
  url: string
  /** The page's Markdown, to read the whole page. */
  markdownUrl: string
}

export interface AgentDocsOptions {
  /**
   * Loads one page. It's only ever called with a route from the nav, or `/`
   * when the homepage has Markdown, so a request can never name a file.
   */
  page: (href: string) => PageMarkdown | Promise<PageMarkdown>
  /** What llms.txt opens with. Defaults to the site's description. */
  summary?: string
  /** Searches the docs in place of the built-in search, for a site that already has an index. */
  search?: (query: string, limit: number) => SearchMatch[] | Promise<SearchMatch[]>
}

/** The docs as agents read them. Every interface comes from `load`, so they can't disagree. */
export interface AgentDocs {
  readonly site: Site
  /** A route's Markdown. Rejects with a NoMarkdownError for anything outside the nav. */
  load(href: string): Promise<MarkdownDocument>
  llmsTxt(): Promise<string>
  llmsFullTxt(): Promise<string>
  sitemap(): string
  /** The sections that best match every word of a query. */
  search(query: string, limit?: number): Promise<SearchHit[]>
  /**
   * The response to a request for one of the agent interfaces, or undefined
   * when it's for something else, such as a page's HTML.
   */
  respond(pathname: string, accept?: string | null): Promise<Response | undefined>
}

/** A route that has no Markdown representation. */
export class NoMarkdownError extends Error {
  override readonly name = 'NoMarkdownError'
}

/** On one line, as an index lists it. */
const line = (value: string) => value.replace(/\s+/g, ' ').trim()

export function createAgentDocs(site: Site, options: AgentDocsOptions): AgentDocs {
  async function load(href: string): Promise<MarkdownDocument> {
    if (!site.hasMarkdown(href)) throw new NoMarkdownError(`No Markdown is published at ${href}`)
    let page: PageMarkdown
    try {
      page = await options.page(href)
    } catch (error) {
      throw new Error(`${href}: ${error instanceof Error ? error.message : error}`, { cause: error })
    }
    return {
      href,
      url: site.absoluteUrl(href),
      markdownUrl: site.absoluteUrl(markdownPath(href)),
      title: line(page.title),
      description: line(page.description),
      // Ends with exactly one newline.
      markdown: `${page.markdown.trim()}\n`,
    }
  }

  let index: Promise<ReturnType<typeof createSearch>> | undefined

  /** The built-in search, whose index is built once per process from the pages' Markdown. */
  async function builtInSearch(query: string, limit: number) {
    index ??= Promise.all(
      site.pages.map(async ({ href }) => {
        const { title, markdown } = await load(href)
        const section = site.sections.find(({ items }) => items.some((item) => item.href === href))?.title ?? ''
        return { href, title, section, markdown }
      }),
    )
      .then(createSearch)
      .catch((error) => {
        index = undefined
        throw error
      })
    return (await index)(query, limit)
  }

  const docs: AgentDocs = {
    site,
    load,
    llmsTxt: () => llmsTxt(site, load, options.summary),
    llmsFullTxt: () => llmsFullTxt(site, load),
    sitemap: () => docsSitemap(site),

    async search(query, limit = 8) {
      const matches = await (options.search ?? builtInSearch)(query, limit)
      return matches.map((match) => ({
        ...match,
        url: site.absoluteUrl(match.href),
        markdownUrl: site.absoluteUrl(markdownPath(match.href.split('#')[0] ?? '')),
      }))
    },

    async respond(pathname, accept = null) {
      if (pathname === site.paths.llms) return indexResponse(await docs.llmsTxt())
      if (pathname === site.paths.llmsFull) return indexResponse(await docs.llmsFullTxt())
      if (pathname === site.paths.sitemap) return sitemapResponse(docs.sitemap())
      const negotiation = site.negotiate(pathname, accept)
      if (negotiation.kind === 'markdown') return markdownResponse(await load(negotiation.href))
      return negotiation.kind === 'not-found' ? notFoundResponse(site) : undefined
    },
  }
  return docs
}
