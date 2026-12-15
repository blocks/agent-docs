import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { site } from '../agents/site'

export const metadata: Metadata = { metadataBase: site.url, title: site.title, description: site.description }

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
