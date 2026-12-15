import { exampleFile, installCommands, links, quickStartIntro, tagline } from '../components/home/content'
import { absoluteUrl, siteTitle } from '../site'
import { exampleSource } from './components'
import { agentResources } from './resources'
import { indexSections } from './routes'

/**
 * The homepage as Markdown: a short entry point for an agent handed only the
 * docs' address. It says what the homepage says, from the same content
 * module and example file, then lists the docs by section and the agent
 * interfaces, from the same nav and resource list the indexes use.
 */
export function homepageMarkdown(link: (href: string) => string): string {
  return [
    `# ${siteTitle}`,
    tagline,
    '## Get started',
    quickStartIntro,
    `\`\`\`sh\n${installCommands.Bun}\n\`\`\``,
    `With npm: \`${installCommands.npm}\`.`,
    `\`examples/${exampleFile}\`:`,
    `\`\`\`ts\n${exampleSource(exampleFile)}\n\`\`\``,
    `Read the [quickstart](${link(links.quickstart)}). Agents: read [Using the docs from an agent](${link(links.agents)}).`,
    '## Docs',
    indexSections.map((section) => `- ${section.title}: ${section.items.map((item) => `[${item.title}](${link(item.href)})`).join(', ')}`).join('\n'),
    '## For agents',
    agentResources.map((resource) => `- [${resource.title}](${absoluteUrl(resource.href)}): ${resource.description}`).join('\n'),
  ].join('\n\n')
}
