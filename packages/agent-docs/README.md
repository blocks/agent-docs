# @blocks/agent-docs

Serves a docs site to agents as well as people, from the MDX pages it already has. Give it your nav and a function that loads a page, and the site answers at:

| URL | Response |
| --- | --- |
| `/install.md` | A page as Markdown. `/install` returns the same to a request with `Accept: text/markdown`, and HTML to everyone else. |
| `/llms.txt` | Every page's Markdown URL with what it's for, in the [llms.txt](https://llmstxt.org) format. |
| `/llms-full.txt` | Every page, whole, in one file. |
| `/sitemap.md` | The nav as a nested list of links. |
| `/mcp` | An MCP server with `search_docs` and `get_doc` tools, and every page as a resource. |

They all come from the same loaded page, so they can't disagree, and only pages in the nav can be asked for.

A page's Markdown is its MDX with the imports and metadata removed, each component replaced by a Markdown form you write, and links made absolute. Everything else is what its author wrote, byte for byte. A component without a Markdown form fails the build, so nothing goes missing unnoticed.

## Add it to a Next.js site

You need Next 16.4 or newer with the App Router, and docs pages in `page.mdx` files through `@next/mdx`.

```sh
npm install @blocks/agent-docs @modelcontextprotocol/server
```

These are the files of a small docs site for Kite, a made-up chart library.

### 1. Describe the site

```ts
// agents/site.ts
import { createSite } from '@blocks/agent-docs'

export const site = createSite({
  url: process.env.DOCS_ORIGIN ?? 'http://localhost:3000',
  title: 'Kite',
  description: 'Kite draws charts from plain arrays.',
  nav: [
    { title: 'Getting started', items: [{ title: 'Install', href: '/install' }] },
    { title: 'Reference', items: [{ title: 'chart()', href: '/reference/chart' }] },
    { title: 'Integrations', items: [{ title: 'Next.js', href: '/integrations/next.js' }] },
  ],
  mcp: { name: 'kite', uri: 'kite://docs/' },
})
```

Use the nav your sidebar renders, so the two stay the same.

### 2. Load a page

```ts
// agents/docs.ts
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createAgentDocs } from '@blocks/agent-docs'
import { mdxToMarkdown } from '@blocks/agent-docs/mdx'
import { site } from './site'

const pages = join(process.cwd(), 'app/(docs)')

export const docs = createAgentDocs(site, {
  async page(href) {
    if (href === '/') {
      const markdown = `# Kite\n\n${site.description} Start with [Install](${site.link('/install')}).`
      return { title: site.title, description: site.description, markdown }
    }
    const source = await readFile(/* turbopackIgnore: true */ join(pages, href, 'page.mdx'), 'utf8')
    return mdxToMarkdown(source, {
      link: site.link,
      components: {
        Note: (element) => `> **Note:** ${element.children()}`,
      },
    })
  },
})
```

`components` has one entry for each component your pages use. See [Components](#components).

### 3. Serve it

The proxy sends Markdown requests to one route handler, which has every page prerendered:

```ts
// proxy.ts
import { markdownProxy } from '@blocks/agent-docs/next'
import { site } from './agents/site'

export default markdownProxy(site)

export const config = { matcher: '/((?!_next/).*)' }
```

```ts
// app/markdown/[[...path]]/route.ts
import { markdownRoute } from '@blocks/agent-docs/next'
import { docs } from '../../../agents/docs'

export const dynamic = 'force-static'
export const dynamicParams = false
export const { GET, generateStaticParams } = markdownRoute(docs)
```

The indexes are a route each: this one, and the same for `/llms-full.txt` and `/sitemap.md`.

```ts
// app/llms.txt/route.ts
import { docs } from '../../agents/docs'

export const dynamic = 'force-static'
export const GET = () => docs.respond('/llms.txt')
```

```ts
// app/mcp/route.ts
import { createDocsMcpServer, mcpRoute } from '@blocks/agent-docs/mcp'
import { docs } from '../../agents/docs'

export const dynamic = 'force-dynamic'
export const { GET, POST, DELETE, OPTIONS } = mcpRoute(() => createDocsMcpServer(docs))
```

### 4. Name the Markdown in each page's HTML

```js
// next.config.mjs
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
```

The remark plugin gives each page a canonical link and a `<link rel="alternate" type="text/markdown">`, and uses its opening paragraph as its description when it has none. A page that isn't MDX, such as the homepage, says so itself:

```ts
export const metadata = { alternates: site.alternates('/') }
```

Then try it:

```sh
curl http://localhost:3000/install.md
curl -H 'Accept: text/markdown' http://localhost:3000/install
claude mcp add --transport http kite http://localhost:3000/mcp
```

### With a proxy of your own

`markdownProxy` returns undefined for any request that isn't an agent's, so yours can follow it:

```ts
const markdown = markdownProxy(site)

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  return markdown(request) ?? clerk(request, event)
}
```

That's the order for public docs: a sign-in would only redirect an agent. If the docs are private, check the request first.

## Components

A component's Markdown form is a function from the element on the page to Markdown:

```ts
import { codeBlock, table } from '@blocks/agent-docs'
import type { ComponentMarkdown } from '@blocks/agent-docs/mdx'

export const components: Record<string, ComponentMarkdown> = {
  Card: (element) => `[${element.required('title')}](${element.link(element.required('href'))}): ${element.children()}`,
  Example: (element) => codeBlock(exampleSource(element.required('src')), 'tsx'),
  PropsTable: (element) => table(['Prop', 'Type'], propsOf(element.required('of'))),
}
```

| Member | |
| --- | --- |
| `attribute(name)` | Its text. Undefined when it isn't set, and empty when it has no value, as in `<Note open>`. |
| `required(name)` | The same, but it must be set and not empty. |
| `children()` | The children as Markdown, with their own components replaced and links made absolute. |
| `link(url)` | An absolute URL, written as the page's own links are. |
| `name`, `node`, `source` | The component's name, its syntax tree, and the page's source, for anything else. |

Forms can span lines: inside a list item or a quote, they stay inside it. HTML elements written as JSX, such as `<kbd>`, need a form too.

## API

### `createSite(options)`

What the docs are and which routes have Markdown. It reads no pages, so a proxy can import it: with `markdownProxy`, about 2 kB minified and gzipped.

| Option | |
| --- | --- |
| `url` | The docs' public origin. Every URL an agent gets starts with it. |
| `title`, `description` | What the docs are, in a name and a sentence or two. |
| `nav` | Sections in reading order: `{ title, items?, groups? }`. An item is `{ title, href }`. A group is `{ title, items }`, and is listed as a section named "Section: Group". |
| `home` | Whether `/` has Markdown too, at `/index.md`. `true` by default, and then `page` is called with `/`. |
| `base` | Where most pages live, such as `/docs`, so that `install` also names `/docs/install`. |
| `aliases` | Other origins that serve the docs, whose URLs `get_doc` accepts. |
| `mcp` | The MCP server's `name`, and the `uri` that every page's resource URI starts with. Leave it out if you don't serve one. |
| `paths` | Moves the `sitemap`, the `mcp` endpoint or the `handler` that the proxy rewrites to, `/markdown`. |
| `resources` | Changes the list of interfaces that llms.txt ends with: `(standard) => resources`. |

The site has those values, and:

- `sections`, `pages`, `routes`: the nav as the indexes list it, each page once, and every route with Markdown.
- `absoluteUrl(path)`, `hasMarkdown(href)`.
- `link(url)`: a root-relative link made absolute, at the page's Markdown when it has some. Other links are left alone.
- `alternates(href)`: a page's `alternates`, as Next's metadata takes them.
- `resolve(path)`: the route that a route, URL or `.md` path names, or undefined.
- `negotiate(pathname, accept)`: `{ kind: 'markdown', href }`, `{ kind: 'not-found' }` for an unknown `.md` URL, or `{ kind: 'page' }`.

### `createAgentDocs(site, options)`

| Option | |
| --- | --- |
| `page` | Loads a page: `(href) => ({ title, description, markdown })`, or a promise of it. It's only called with a route from the nav, or `/`. |
| `summary` | What llms.txt opens with. Defaults to the site's description. |
| `search` | Searches the docs, for a site that already has an index: `(query, limit) => matches`. The built-in search finds the sections that have every word of the query, and ranks titles and headings above text. |

It returns `load(href)`, `llmsTxt()`, `llmsFullTxt()`, `sitemap()`, `search(query, limit?)`, and `respond(pathname, accept?)`, which is the whole site as a function: a `Response` for any agent interface but `/mcp`, and undefined for anything else. `load` rejects with a `NoMarkdownError` for a route that has no Markdown.

### `mdxToMarkdown(source, options)` from `@blocks/agent-docs/mdx`

Returns `{ title, description, markdown }`. The title and description are the page's own, from `export const metadata` or YAML frontmatter, then its h1 and its opening paragraph. Comments are dropped, and strings and numbers in `{braces}` are written out. Any other expression throws, since only rendering the page could evaluate it.

| Option | |
| --- | --- |
| `components` | The Markdown form of each component, by its name in the MDX. |
| `link` | Rewrites each link's and image's URL. Pass `site.link`. |
| `format` | `'md'` for a plain Markdown file, where `<`, `{` and `import` are only text. |

### `createDocsMcpServer(docs, options?)` and `mcpRoute(createServer)` from `@blocks/agent-docs/mcp`

A read-only `McpServer` for the docs, and the handlers that serve one over Streamable HTTP: stateless, a new server for each request, open to any origin. Register more tools on the server before you return it.

| Option | |
| --- | --- |
| `topics` | What an agent would look up, for the tools' descriptions: `'a component, prop or token'`. |
| `queries` | Searches that find something, as examples: `['max_height', 'npm install']`. |
| `pages` | Routes to name as examples. Defaults to the first two in the nav. |
| `contents` | A sentence on what pages hold that an agent wouldn't expect. |
| `instructions` | Replaces the server's instructions. |
| `version` | The server's version. Defaults to `1.0.0`. |

Search results link to headings by the ids that `rehype-slug` gives them.

### `markdownProxy(site)` and `markdownRoute(docs)` from `@blocks/agent-docs/next`

The proxy and the route handler it rewrites to, as in [Serve it](#3-serve-it). The handler answers at `/markdown/…` too, so keep crawlers out of `site.paths.handler` in `robots.ts`.

### `@blocks/agent-docs/remark`

| Option | |
| --- | --- |
| `pages` | The folders whose `page.mdx` files are docs pages, one or several. Absolute, or relative to the folder Next runs in. Defaults to `app`. |

With YAML frontmatter, put it after `remark-frontmatter` and before `remark-mdx-frontmatter`.

### Helpers

- `codeBlock(code, language?)`, `inlineCode(text)`, `table(header, rows)`: Markdown that backticks, pipes and line breaks in the content can't break.
- `mcpSetups(site)`: how Claude Code, Cursor and VS Code connect to the MCP server, for a page that says so.
- `markdownPath(href)`: `/install.md` for `/install`, and `/index.md` for `/`.
- `prefersMarkdown(accept)`: whether an `Accept` header asks for Markdown over HTML.

## Without Next

`respond` is everything but the MCP server, on any server with web `Request` and `Response`:

```ts
Bun.serve({
  async fetch(request) {
    const { pathname } = new URL(request.url)
    return (await docs.respond(pathname, request.headers.get('accept'))) ?? servePage(request)
  },
})
```

Pages don't have to be MDX either: `page` can return Markdown from anywhere.

## Limits

- The docs are at the root of their origin. Next's `basePath` and `trailingSlash` aren't supported.
- A page's title and description must be written out as strings, so that the HTML and the Markdown say the same.
