import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createAgentDocs } from '@blocks/agent-docs'
import { mdxToMarkdown } from '@blocks/agent-docs/mdx'
import { site } from './site'

const pages = join(process.cwd(), 'app/(docs)')

export const docs = createAgentDocs(site, {
  async page(href) {
    if (href === '/') {
      const markdown = `# Kite\n\n${site.description} Start with [Install](${site.link('/install')}).`
      return { title: site.title, description: site.description, markdown }
    }
    const source = await readFile(/* turbopackIgnore: true */ join(pages, href, 'page.mdx'), 'utf8')
    return mdxToMarkdown(source, {
      link: site.link,
      components: {
        Note: (element) => `> **Note:** ${element.children()}`,
      },
    })
  },
})
