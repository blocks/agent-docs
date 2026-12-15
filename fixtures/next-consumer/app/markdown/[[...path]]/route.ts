import { markdownRoute } from '@blocks/agent-docs/next'
import { docs } from '../../../agents/docs'

export const dynamic = 'force-static'
export const dynamicParams = false
export const { GET, generateStaticParams } = markdownRoute(docs)
