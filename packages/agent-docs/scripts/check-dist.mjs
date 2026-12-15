// Checks the built package from a plain Node or Bun process, importing it by
// name. Run with `node` and with `bun`. It fails when:
//
//   1. an entry exports a value or a type that isn't listed here;
//   2. dist imports a module the manifest doesn't declare, or one of Node's
//      own, so a proxy on an edge runtime couldn't load it;
//   3. a proxy, which runs on every request, would bundle more than a budget
//      that leaves no room for the Markdown parser (bundled by Bun).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const sorted = (names) => [...names].sort()

const EXPORTS = {
  '.': {
    values: [
      'NoMarkdownError',
      'codeBlock',
      'createAgentDocs',
      'createSite',
      'inlineCode',
      'markdownPath',
      'mcpSetups',
      'prefersMarkdown',
      'table',
    ],
    types: [
      'AgentDocs',
      'AgentDocsOptions',
      'AgentResource',
      'IndexSection',
      'MarkdownDocument',
      'McpClientSetup',
      'McpIdentity',
      'NavGroup',
      'NavItem',
      'NavSection',
      'Negotiation',
      'PageMarkdown',
      'SearchHit',
      'SearchMatch',
      'Site',
      'SiteOptions',
      'SitePaths',
    ],
  },
  './mdx': { values: ['mdxToMarkdown'], types: ['ComponentMarkdown', 'MdxToMarkdownOptions', 'PageElement'] },
  './mcp': { values: ['createDocsMcpServer', 'mcpRoute'], types: ['DocsMcpOptions', 'McpRoute'] },
  './next': { values: ['markdownProxy', 'markdownRoute'], types: ['MarkdownRoute'] },
  './remark': { values: ['default'], types: ['RemarkAgentDocsOptions'] },
}
const PROXY_BUDGET = 3 * 1024

// 1. Exports, at runtime and in the declarations.
const entries = Object.keys(manifest.exports).filter((entry) => entry !== './package.json')
assert.deepEqual(sorted(entries), sorted(Object.keys(EXPORTS)), 'package.json has these entries only')
const program = ts.createProgram(
  entries.map((entry) => join(root, manifest.exports[entry].types)),
  { noEmit: true, skipLibCheck: true, types: [], module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
)
const checker = program.getTypeChecker()
const isValue = (symbol) => {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return (target.flags & ts.SymbolFlags.Value) !== 0
}
for (const entry of entries) {
  const { values, types } = EXPORTS[entry]
  const runtime = await import(join(manifest.name, entry))
  assert.deepEqual(sorted(Object.keys(runtime)), sorted(values), `${entry} exports these values only`)
  const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(join(root, manifest.exports[entry].types)))
  assert.ok(moduleSymbol, `${entry} has no module declarations`)
  const declared = checker.getExportsOfModule(moduleSymbol)
  assert.deepEqual(sorted(declared.filter(isValue).map((s) => s.name)), sorted(values), `${entry} declares these values only`)
  assert.deepEqual(sorted(declared.filter((s) => !isValue(s)).map((s) => s.name)), sorted(types), `${entry} declares these types only`)
}

// 2. Every import is declared: all of the JavaScript's, and those of the
// declarations that an entry reaches, whose types consumers need installed.
const dist = join(root, 'dist')
const shipped = [
  ...readdirSync(dist).filter((file) => file.endsWith('.js')).map((file) => join(dist, file)),
  ...program.getSourceFiles().map(({ fileName }) => fileName).filter((file) => file.startsWith(dist)),
]
const installed = { ...manifest.dependencies, ...manifest.peerDependencies }
for (const file of shipped) {
  for (const { fileName: specifier } of ts.preProcessFile(readFileSync(file, 'utf8')).importedFiles) {
    if (specifier.startsWith('.')) continue
    assert.ok(!specifier.startsWith('node:'), `${file} imports ${specifier}`)
    const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
    assert.ok(
      installed[name] || (file.endsWith('.d.ts') && installed[`@types/${name}`]),
      `${file} imports ${name}, which package.json doesn't declare`,
    )
  }
}

// 3. The proxy's bundle. Under Node, `bun` comes from PATH (the repo pins it).
const bun = typeof Bun === 'undefined' ? 'bun' : process.execPath
const proxy = join(root, 'scripts/proxy-entry.mjs')
const bundle = execFileSync(bun, ['build', proxy, '--minify', '--format=esm', '--external=next'], { cwd: root })
const size = gzipSync(bundle).length
assert.ok(size <= PROXY_BUDGET, `a proxy bundles ${size} B, over the ${PROXY_BUDGET} B budget`)

const where = typeof Bun === 'undefined' ? `node ${process.version}` : `bun ${Bun.version}`
console.log(`${where}: exports and imports match, a proxy bundles ${size} B min+gz (budget ${PROXY_BUDGET} B)`)
