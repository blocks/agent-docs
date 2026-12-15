import GithubSlugger from 'github-slugger'
import type { Heading } from 'mdast'
import { toString as textOf } from 'mdast-util-to-string'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

/** A section of a page that matches a search. */
export interface SearchMatch {
  /** The page's route, at the matching heading: `/reference/api#options`. */
  href: string
  /** The page's title. */
  title: string
  /** The nav section it's in, e.g. "Guides". */
  section: string
  /** The matching section's heading; absent when the match is the page's opening. */
  heading?: string
  /** A short stretch of text around the match. */
  excerpt: string
}

/** A page as the search reads it. */
export interface SearchPage {
  href: string
  title: string
  section: string
  markdown: string
}

/** One searchable stretch of a page: its opening, or one heading and what follows it. */
interface SearchEntry extends Omit<SearchMatch, 'excerpt'> {
  text: string
}

const parser = unified().use(remarkParse).use(remarkGfm).freeze()

/** A heading's text as rehype-slug reads it from the HTML page: no marks, no images. */
const headingText = (heading: Heading) => textOf(heading, { includeImageAlt: false, includeHtml: false }).trim()

/** A page's Markdown split at its headings. */
function entriesOf({ href, title, section, markdown }: SearchPage): SearchEntry[] {
  const slugger = new GithubSlugger()
  const entries: SearchEntry[] = []
  let current: SearchEntry = { href, title, section, text: '' }
  let at = 0
  for (const node of parser.parse(markdown).children) {
    if (node.type !== 'heading' || !node.position) continue
    const heading = headingText(node)
    const anchor = slugger.slug(heading)
    current.text += `${markdown.slice(at, node.position.start.offset)}\n`
    at = node.position.end.offset ?? at
    // The h1 is the page's title, which every entry has.
    if (node.depth === 1) continue
    entries.push(current)
    current = { href: `${href}#${anchor}`, title, section, heading, text: '' }
  }
  current.text += markdown.slice(at)
  entries.push(current)
  return entries
    .map((entry) => ({ ...entry, text: entry.text.replace(/\s+/g, ' ').trim() }))
    .filter((entry) => entry.text || entry.heading)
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
 * A search over the pages, by section. Every word must appear, whatever its
 * case, in the page title, the heading or the section's text. Matches in
 * titles and headings rank above matches in text; ties keep reading order.
 */
export function createSearch(pages: readonly SearchPage[]): (query: string, limit: number) => SearchMatch[] {
  const entries = pages.flatMap(entriesOf)
  return (query, limit) => {
    const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))]
    if (terms.length === 0) return []
    const scored = entries.flatMap((entry, order) => {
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
    return scored.slice(0, limit).map(({ entry: { text, ...match } }) => ({
      ...match,
      excerpt: excerptOf(text, terms.find((term) => text.toLowerCase().includes(term)) ?? terms[0] ?? ''),
    }))
  }
}
