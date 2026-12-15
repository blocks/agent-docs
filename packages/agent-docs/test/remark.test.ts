import { describe, expect, test } from 'bun:test'
import { evaluate } from '@mdx-js/mdx'
import * as runtime from 'react/jsx-runtime'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
import { VFile } from 'vfile'
import { mdxToMarkdown } from '../src/mdx.js'
import remarkAgentDocs, { type RemarkAgentDocsOptions } from '../src/remark.js'
import { pages, site } from './kite.js'

/** The metadata Next reads from a page: what its module exports, once compiled. */
async function metadataOf(source: string, path = 'app/(docs)/install/page.mdx', options?: RemarkAgentDocsOptions) {
  const frontmatter = source.startsWith('---')
  const { metadata } = await evaluate(new VFile({ value: source, path, cwd: '/site' }), {
    ...runtime,
    remarkPlugins: [
      remarkFrontmatter,
      [remarkAgentDocs, options],
      ...(frontmatter ? [[remarkMdxFrontmatter, { name: 'metadata' }] as [typeof remarkMdxFrontmatter, object]] : []),
    ],
  })
  return metadata as Record<string, unknown>
}

describe('a docs page', () => {
  test.each(Object.entries(pages))('at %p says in its HTML what its Markdown says', async (href, source) => {
    const metadata = await metadataOf(source, `app/(docs)${href}/page.mdx`)
    const { title, description } = mdxToMarkdown(source)
    expect(metadata).toEqual({ title, description, alternates: site.alternates(href) })
  })

  test('is described by its words, not by the code among them', async () => {
    const source = "export const metadata = { title: 'A' }\n\n# A\n\n{/* TODO */}Maps {'<T>'} to a <b>string</b>.{/* why? */}\n\nMore."
    expect(await metadataOf(source)).toMatchObject({ description: 'Maps <T> to a string.' })
  })

  test('keeps the rest of its metadata', async () => {
    const own = "export const metadata = { 'title': 'A', description: '', robots: { index: false } }\n\n# A\n\nAll *about* A."
    expect(await metadataOf(own)).toMatchObject({ title: 'A', description: 'All about A.', robots: { index: false } })
    const yaml = '---\n# a comment\ntitle: "A: B"\nopenGraph:\n  type: article\n---\n\n# A\n\nIt’s "quoted": yes.'
    expect(await metadataOf(yaml)).toMatchObject({ title: 'A: B', description: 'It’s "quoted": yes.', openGraph: { type: 'article' } })
  })

  test.each([
    ["export const metadata = { title: 'A' }\n\n# A", 'needs a `description` or an opening paragraph'],
    ['# A\n\nText.', 'needs a `title` in its metadata'],
    ["export const metadata = { title: { absolute: 'A' } }\n\n# A\n\nText.", '`title` must be written out'],
    ["export const metadata = { title: 'A', description: ['a'].join() }\n\n# A\n\nText.", '`description` must be written out'],
    ["export const metadata = { title: 'A', alternates: {} }\n\n# A\n\nText.", 'remove its own'],
    ['---\ntitle: A\nalternates: {}\n---\n\n# A\n\nText.', 'remove its own'],
  ])('%j fails the build', async (source, reason) => {
    await expect(metadataOf(source)).rejects.toThrow(reason)
  })
})

describe('the pages', () => {
  const page = "export const metadata = { title: 'A' }\n\n# A\n\nText."
  const routeOf = async (path: string, options?: RemarkAgentDocsOptions) =>
    ((await metadataOf(page, path, options)).alternates as { canonical: string } | undefined)?.canonical

  test('are those in the given folders, by route', async () => {
    const docs = { pages: ['app/(docs)', 'app/docs'] }
    expect(await routeOf('app/(docs)/guides/(start)/install/page.mdx', docs)).toBe('/guides/install')
    expect(await routeOf('/site/app/docs/install/page.mdx', docs)).toBe('/docs/install')
    expect(await routeOf('app/docs/page.mdx', docs)).toBe('/docs')
    expect(await routeOf('src/app/install/page.mdx', { pages: './src/app/' })).toBe('/install')
    expect(await routeOf('D:\\site\\app\\docs\\install\\page.mdx', { pages: 'D:\\site\\app\\docs' })).toBe('/docs/install')
  })

  test('are all of the app’s by default, and nothing else', async () => {
    expect(await routeOf('app/page.mdx')).toBe('/')
    for (const path of ['app/(docs)/install/intro.mdx', 'components/page.mdx', '/elsewhere/app/page.mdx']) expect(await routeOf(path)).toBeUndefined()
    expect(await routeOf('app/blog/post/page.mdx', { pages: 'app/docs' })).toBeUndefined()
    await expect(routeOf('docs/install/page.mdx', { pages: 'docs' })).rejects.toThrow("isn't in an app folder")
  })
})
