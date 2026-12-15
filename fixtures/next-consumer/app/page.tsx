import type { Metadata } from 'next'
import { site } from '../agents/site'

export const metadata: Metadata = { alternates: site.alternates('/') }

export default function Home() {
  return <h1>Kite</h1>
}
