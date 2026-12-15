import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '../../..')
const readme = readFileSync(join(root, 'packages/agent-docs/README.md'), 'utf8')

// `bun run pack:check` builds, runs and checks that site.
test('the README’s files are those of the site that proves the package works', () => {
  const files = [...readme.matchAll(/^```[jt]s\n\/\/ (\S+)\n([\s\S]*?)^```$/gm)].map(([, path = '', code]) => ({ path, code }))
  expect(files.map(({ path }) => path)).toEqual([
    'agents/site.ts',
    'agents/docs.ts',
    'proxy.ts',
    'app/markdown/[[...path]]/route.ts',
    'app/llms.txt/route.ts',
    'app/mcp/route.ts',
    'next.config.mjs',
  ])
  for (const { path, code } of files) {
    expect(code).toBe(readFileSync(join(root, 'fixtures/next-consumer', path), 'utf8'))
  }
})
