import { markdownProxy } from '@blocks/agent-docs/next'
import { site } from './agents/site'

export default markdownProxy(site)

export const config = { matcher: '/((?!_next/).*)' }
