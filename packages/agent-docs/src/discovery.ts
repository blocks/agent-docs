import type { MarkdownDocument } from './docs.js'
import { markdownPath, type Site } from './site.js'

/**
 * The docs' discovery files: llms.txt, llms-full.txt and the docs sitemap.
 * Each is generated from the nav and from the pages' Markdown, so none keeps
 * a list of its own.
 */

type Load = (href: string) => Promise<MarkdownDocument>

const documentsOf = (site: Site, load: Load) =>
  Promise.all(
    site.sections.map(async (section) => ({
      title: section.title,
      documents: await Promise.all(section.items.map((item) => load(item.href))),
    })),
  )

/**
 * `/llms.txt`, in the llmstxt.org format: what the docs cover, then one link
 * per page, by nav section, to its Markdown with what it's for, then the
 * other agent interfaces.
 */
export async function llmsTxt(site: Site, load: Load, summary = site.description): Promise<string> {
  const entry = (doc: MarkdownDocument) => `- [${doc.title}](${doc.markdownUrl}): ${doc.description}`
  return `${[
    `# ${site.title}`,
    `> ${summary}`,
    "Every link below is a page's Markdown. Any docs page URL also returns Markdown when requested with `Accept: text/markdown`.",
    ...(await documentsOf(site, load)).map(({ title, documents }) => [`## ${title}`, ...documents.map(entry)].join('\n')),
    [
      '## Agent resources',
      ...site.resources.map(({ title, href, description }) => `- [${title}](${site.absoluteUrl(href)}): ${description}`),
    ].join('\n'),
  ].join('\n\n')}\n`
}

/** The line that bounds each document's header in llms-full.txt. */
const documentRule = '='.repeat(80)

/**
 * `/llms-full.txt`: every docs page's Markdown, whole and in nav order, each
 * under a header with its title, section and URLs. Nothing is truncated: the
 * opening says how many documents follow.
 */
export async function llmsFullTxt(site: Site, load: Load): Promise<string> {
  const documents = (await documentsOf(site, load)).flatMap(({ title: section, documents }) =>
    documents.map((doc) =>
      [
        documentRule,
        `title: ${doc.title}`,
        `section: ${section}`,
        `url: ${doc.url}`,
        `markdown: ${doc.markdownUrl}`,
        documentRule,
        '',
        doc.markdown,
      ].join('\n'),
    ),
  )
  return [
    `# ${site.title}: the complete docs`,
    `> ${site.description}`,
    `${documents.length} documents, complete and in reading order. Each starts after a header between lines of \`=\`, with its title, section, page URL and Markdown URL. For one page at a time, start at ${site.absoluteUrl(site.paths.llms)}.`,
    ...documents,
  ].join('\n\n')
}

/** `/sitemap.md`: the nav's sections and pages as a nested list of Markdown links. */
export function docsSitemap(site: Site): string {
  return `${[
    `# ${site.title} docs sitemap`,
    "Every docs page, by section, in reading order. Each link is the page's Markdown.",
    site.sections
      .map((section) =>
        [
          `- ${section.title}`,
          ...section.items.map((item) => `  - [${item.title}](${site.absoluteUrl(markdownPath(item.href))})`),
        ].join('\n'),
      )
      .join('\n'),
  ].join('\n\n')}\n`
}
