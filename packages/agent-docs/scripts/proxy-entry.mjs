// What a site's proxy.ts imports, for check-dist.mjs to bundle and weigh.
import { createSite } from '@blocks/agent-docs'
import { markdownProxy } from '@blocks/agent-docs/next'

export default markdownProxy(createSite({ url: 'https://kite.example', title: 'Kite', description: 'Charts.', nav: [] }))
