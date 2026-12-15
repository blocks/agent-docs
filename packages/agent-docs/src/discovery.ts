// Adapted from johno/june@33402905 apps/www/app/markdown/discovery.ts.
import { absoluteUrl, siteDescription, siteTitle } from '../site'
import { loadMarkdown, type MarkdownDocument } from './representation'
import { agentResources } from './resources'
import { type IndexSection, indexSections, markdownPath } from './routes'

/**
 * The docs' discovery files: llms.txt, llms-full.txt and the docs sitemap.
 * Each is generated from the nav and from the Markdown representations, so
 * none keeps a list of its own.
 */

async function documentsOf(sections: IndexSection[]) {
  return Promise.all(
    sections.map(async (section) => ({
      title: section.title,
      documents: await Promise.all(section.items.map((item) => loadMarkdown(item.href))),
    })),
  )
}

/**
 * `/llms.txt`, in the llmstxt.org format: what the library is, then one
 * link per page, by nav section, to its Markdown with what it's for, then the
 * other agent interfaces.
 */
export async function llmsTxt(sections: IndexSection[] = indexSections): Promise<string> {
  const entry = (doc: MarkdownDocument) => `- [${doc.title}](${doc.markdownUrl}): ${doc.description}`
  return `${[
    `# ${siteTitle}`,
    `> ${siteDescription} One dependency-free package, \`@blocks/policy\`, in plain ES2022 that uses no Node, Bun or browser API.`,
    "Every link below is a page's Markdown. Any docs page URL also returns Markdown when requested with `Accept: text/markdown`.",
    ...(await documentsOf(sections)).map(({ title, documents }) => [`## ${title}`, ...documents.map(entry)].join('\n')),
    [
      '## Agent resources',
      ...agentResources.map((resource) => `- [${resource.title}](${absoluteUrl(resource.href)}): ${resource.description}`),
    ].join('\n'),
  ].join('\n\n')}\n`
}

/** The line that bounds each document's header in llms-full.txt. */
export const documentRule = '='.repeat(80)

/**
 * `/llms-full.txt`: every docs page's Markdown, whole and in nav order, each
 * under a header with its title, section and URLs. Nothing is truncated: the
 * header says how many documents follow.
 */
export async function llmsFullTxt(sections: IndexSection[] = indexSections): Promise<string> {
  const groups = await documentsOf(sections)
  const count = groups.reduce((total, group) => total + group.documents.length, 0)
  const documents = groups.flatMap(({ title: section, documents }) =>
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
    `# ${siteTitle}: the complete docs`,
    `> ${siteDescription}`,
    `${count} documents, complete and in reading order. Each starts after a header between lines of \`=\`, with its title, section, page URL and Markdown URL. For one page at a time, start at ${absoluteUrl('/llms.txt')}.`,
    ...documents,
  ].join('\n\n')
}

/** `/sitemap.md`: the nav's sections and pages as a nested list of Markdown links. */
export function docsSitemap(sections: IndexSection[] = indexSections): string {
  return `${[
    `# ${siteTitle} docs sitemap`,
    "Every docs page, by section, in reading order. Each link is the page's Markdown.",
    sections
      .map((section) =>
        [
          `- ${section.title}`,
          ...section.items.map((item) => `  - [${item.title}](${absoluteUrl(markdownPath(item.href))})`),
        ].join('\n'),
      )
      .join('\n'),
  ].join('\n\n')}\n`
}
