import createMDX from '@next/mdx'

const withMDX = createMDX({
  options: {
    remarkPlugins: ['remark-gfm', ['@blocks/agent-docs/remark', { pages: 'app/(docs)' }]],
    rehypePlugins: ['rehype-slug'],
  },
})

export default withMDX({
  pageExtensions: ['ts', 'tsx', 'mdx'],
  // /mcp reads the pages at request time, so ship them with its function.
  outputFileTracingIncludes: { '/mcp': ['./app/(docs)/**/page.mdx'] },
})
