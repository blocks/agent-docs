import { docs } from '../../agents/docs'

export const dynamic = 'force-static'
export const GET = () => docs.respond('/llms-full.txt')
