import type { MDXComponents } from 'mdx/types'
import type { ReactNode } from 'react'

const components: MDXComponents = {
  Note: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
}

export const useMDXComponents = () => components
