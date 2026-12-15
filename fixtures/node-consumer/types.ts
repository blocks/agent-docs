// Typechecked against the installed package's declarations, once with
// moduleResolution "nodenext" and once with "bundler". Never run.
import { createAgentDocs, createSite, type MarkdownDocument, type NavSection, type SearchHit } from '@blocks/agent-docs'
import { type ComponentMarkdown, mdxToMarkdown } from '@blocks/agent-docs/mdx'
import remarkAgentDocs, { type RemarkAgentDocsOptions } from '@blocks/agent-docs/remark'

const nav = [{ title: 'Guides', items: [{ title: 'Install', href: '/install' }] }] as const satisfies readonly NavSection[]
const site = createSite({ url: new URL('https://kite.example'), title: 'Kite', description: 'Charts.', nav })
// @ts-expect-error a site needs a nav
createSite({ url: 'https://kite.example', title: 'Kite', description: 'Charts.' })

const Note: ComponentMarkdown = (element) => `> ${element.children()} ${element.link(element.required('href'))}`
// @ts-expect-error an attribute may be missing
const unsafe: ComponentMarkdown = (element) => element.attribute('href')

const docs = createAgentDocs(site, { page: () => mdxToMarkdown('# Kite', { components: { Note }, link: site.link }) })
// @ts-expect-error a page needs a description
createAgentDocs(site, { page: () => ({ title: 'Kite', markdown: '# Kite' }) })

const page: MarkdownDocument = await docs.load('/install')
const hits: SearchHit[] = await docs.search('chart', 3)
const response: Response | undefined = await docs.respond('/llms.txt')
const options: RemarkAgentDocsOptions = { pages: ['app/(docs)'] }
const transform = remarkAgentDocs(options)

export { hits, page, response, transform, unsafe }
