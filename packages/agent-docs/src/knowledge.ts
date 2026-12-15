// Adapted from johno/june@33402905 apps/www/app/mcp/knowledge.ts.
import GithubSlugger from 'github-slugger'
import { pages } from '../app/nav'
import { absoluteUrl, siteUrl } from '../site'
import { loadMarkdown } from './representation'
import { markdownPath, routeOfMarkdownPath, sectionOf } from './routes'

/**
 * The docs as the MCP server exposes them: every page in the nav, searched by
 * section and read through the Markdown representations, so every surface
 * returns the same content.
 */

export const uriScheme = 'blocks://policy/'

/** The pages the server serves: every page in the nav. */
export const knowledgePages = pages

const knowledgeRoutes = new Set(knowledgePages.map((page) => page.href))

/** A page's resource URI: `/guides/writing-policies` is `blocks://policy/guides/writing-policies`. */
export const uriOf = (href: string) => `${uriScheme}${href.slice(1)}`

/** The page a `blocks://policy/` URI names, if it names one the server serves. */
export function hrefOfUri(uri: string): string | undefined {
  if (!uri.startsWith(uriScheme)) return undefined
  const href = `/${uri.slice(uriScheme.length).replace(/\/+$/, '')}`
  return knowledgeRoutes.has(href) ? href : undefined
}

/**
 * The page a `get_doc` path names, in any of the forms an agent is likely to
 * have: a route (`/reference/api`), a route without its slash
 * (`reference/api`), a docs URL, a `.md` URL or a `blocks://policy/` URI.
 * Only pages in the nav resolve; anything else is undefined.
 */
export function resolveDocPath(input: string): string | undefined {
  let value = input.trim()
  if (value.startsWith(uriScheme)) return hrefOfUri(value.split(/[?#]/)[0] ?? '')
  if (/^[a-z][a-z\d+.-]*:/i.test(value)) {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      return undefined
    }
    if (url.origin !== siteUrl.origin) return undefined
    value = url.pathname
  }
  value = value.split(/[?#]/)[0] ?? ''
  if (!value.startsWith('/')) value = `/${value}`
  if (value.endsWith('.md')) {
    const href = routeOfMarkdownPath(value)
    return href && knowledgeRoutes.has(href) ? href : undefined
  }
  value = value.replace(/\/+$/, '')
  return knowledgeRoutes.has(value) ? value : undefined
}

/** One searchable stretch of a page: its opening, or one heading and what follows it. */
interface SearchEntry {
  href: string
  title: string
  section: string
  heading?: string
  /** The heading's anchor, as rehype-slug gives it on the HTML page. */
  anchor?: string
  text: string
}

/** A heading's text as rehype-slug reads it: no code marks, links or emphasis. */
const plainHeading = (heading: string) =>
  heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim()

/** A page's Markdown split at its headings, skipping fenced code. */
function entriesOf(href: string, title: string, markdown: string): SearchEntry[] {
  const slugger = new GithubSlugger()
  const section = sectionOf(href)
  const entries: SearchEntry[] = []
  let current: SearchEntry = { href, title, section, text: '' }
  let fence: string | undefined
  for (const line of markdown.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker && (!fence || (marker[0] === fence[0] && marker.length >= fence.length))) {
      fence = fence ? undefined : marker
    }
    const heading = fence || marker ? undefined : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading?.[2]) {
      const text = plainHeading(heading[2])
      const anchor = slugger.slug(text)
      if (heading[1] === '#') continue
      entries.push(current)
      current = { href, title, section, heading: text, anchor, text: '' }
      continue
    }
    current.text += `${line}\n`
  }
  entries.push(current)
  return entries
    .map((entry) => ({ ...entry, text: entry.text.replace(/\s+/g, ' ').trim() }))
    .filter((entry) => entry.text || entry.heading)
}

let index: Promise<SearchEntry[]> | undefined

/** The search index, built once per server process from the Markdown representations. */
function searchIndex(): Promise<SearchEntry[]> {
  index ??= Promise.all(
    knowledgePages.map(async (page) => {
      const doc = await loadMarkdown(page.href)
      return entriesOf(page.href, doc.title, doc.markdown)
    }),
  )
    .then((entries) => entries.flat())
    .catch((error) => {
      index = undefined
      throw error
    })
  return index
}

export interface SearchHit {
  /** The page's title. */
  title: string
  /** The nav section it's in, e.g. "Guides". */
  section: string
  /** The matching section's heading; absent when the match is the page's opening. */
  heading?: string
  /** The canonical page URL, at the matching heading. */
  url: string
  /** The page's Markdown, to read the whole page. */
  markdownUrl: string
  /** The page's resource URI, for `resources/read` or `get_doc`. */
  uri: string
  /** A short stretch of text around the match. */
  excerpt: string
}

const excerptLength = 240

function excerptOf(text: string, term: string): string {
  const at = text.toLowerCase().indexOf(term)
  const start = Math.max(0, at - 60)
  const slice = text.slice(start, start + excerptLength).trim()
  return `${start > 0 ? '…' : ''}${slice}${start + excerptLength < text.length ? '…' : ''}`
}

const occurrences = (text: string, term: string) => text.split(term).length - 1

/**
 * Searches the docs by section. Every word must appear, case-insensitively,
 * in the page title, the heading or the section's text. Matches in titles
 * and headings rank above matches in text; ties keep reading order.
 */
export async function searchKnowledge(query: string, limit: number): Promise<SearchHit[]> {
  const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))]
  if (terms.length === 0) return []
  const scored = (await searchIndex()).flatMap((entry, order) => {
    const title = entry.title.toLowerCase()
    const heading = entry.heading?.toLowerCase() ?? ''
    const text = entry.text.toLowerCase()
    let score = 0
    for (const term of terms) {
      const inTitle = title.includes(term)
      const inHeading = heading.includes(term)
      const inText = Math.min(occurrences(text, term), 5)
      if (!inTitle && !inHeading && inText === 0) return []
      score += (inTitle ? 6 : 0) + (inHeading ? 4 : 0) + inText
    }
    return [{ entry, order, score }]
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  return scored.slice(0, limit).map(({ entry }) => ({
    title: entry.title,
    section: entry.section,
    ...(entry.heading ? { heading: entry.heading } : {}),
    url: absoluteUrl(entry.anchor ? `${entry.href}#${entry.anchor}` : entry.href),
    markdownUrl: absoluteUrl(markdownPath(entry.href)),
    uri: uriOf(entry.href),
    excerpt: excerptOf(entry.text, terms.find((term) => entry.text.toLowerCase().includes(term)) ?? terms[0] ?? ''),
  }))
}
