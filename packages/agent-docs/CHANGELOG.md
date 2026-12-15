# Changelog

## Unreleased

The first release of `@blocks/agent-docs`, from the code that Blocks' docs sites each had a copy of.

- `createSite` and `createAgentDocs`: every page in a docs nav as Markdown, at its `.md` URL or with `Accept: text/markdown`, with llms.txt, llms-full.txt and a Markdown sitemap.
- `@blocks/agent-docs/mdx`: an MDX page as Markdown, each component replaced by a form the site gives it.
- `@blocks/agent-docs/mcp`: a public MCP server with `search_docs` and `get_doc`, and every page as a resource.
- `@blocks/agent-docs/next`: the proxy and route handler that serve it from Next.
- `@blocks/agent-docs/remark`: names each page's Markdown in its HTML, and describes a page by its opening paragraph.
