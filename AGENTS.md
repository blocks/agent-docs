# Blocks Agent Docs

This repository builds `@blocks/agent-docs`, which serves a docs site to agents from the MDX pages it already has: every page as Markdown, llms.txt, llms-full.txt, a Markdown sitemap and an MCP server. Blocks' docs sites are its users.

## Commands

Bun 1.4.4 (pinned in `package.json`) and Node 22.12 or newer.

```sh
bun install --frozen-lockfile
bun run dev           # rebuilds the package as it changes
bun run lint          # Biome, warnings are errors
bun run typecheck     # the package, its tests and scripts/*.ts
bun run build         # tsc
bun run test          # bun test
bunx turbo run check  # dist exports, imports and the proxy's size budget, under Node and Bun
bun run pack          # pack and record the tarball's SHA-256 and Git SHA in .pack/
bun run pack:check    # pack, then install the tarball in the Node and Next fixtures outside the repo, build and run them
bun run verify        # all of the above: the shipping gate
```

Run `bun run verify` on the final SHA before calling a milestone done.

## Package contract

`packages/agent-docs` is built by `tsc -p tsconfig.build.json` alone into ES2022 modules and declarations.

| Entry | What's in it |
| --- | --- |
| `.` | `createSite`, `createAgentDocs` and helpers for writing Markdown |
| `./mdx` | `mdxToMarkdown` |
| `./mcp` | `createDocsMcpServer`, `mcpRoute`. Needs `@modelcontextprotocol/server`, an optional peer |
| `./next` | `markdownProxy`, `markdownRoute`. Needs `next`, an optional peer |
| `./remark` | the remark plugin, by name in `next.config`, since Turbopack takes only serializable options |

- **One source.** Every interface gets a page through `docs.load`, so no two can disagree. Don't read a page any other way.
- **The nav is the allowlist.** A path is looked up in the nav, never turned into a file name, and `page` is only called with a route that's in it.
- **Nothing vanishes.** A component, expression or link that can't be written as Markdown throws, with the page and the reason. Don't guess, and don't drop it.
- **A page is edited, not printed.** `mdxToMarkdown` replaces spans of the source and keeps every other byte. Don't serialize the syntax tree.
- **`createSite` stays light.** A proxy runs it on every request, so it can't import the code that reads pages. `scripts/check-dist.mjs` holds the bundle to 3 kB.
- No `node:` imports in `src`: the site does its own reading. No globals and no side effects on import.
- The source stays within TypeScript's erasable syntax. Exports are listed in `scripts/check-dist.mjs`; adding one is the owner's decision.
- The package `README.md` is the quickstart plus the full API, because it is what an agent finds in `node_modules`. Its files are the Next fixture's, and `test/readme.test.ts` fails when they differ. Notes for the next version go under `## Unreleased` in `packages/agent-docs/CHANGELOG.md`.

## Testing

`bun test` only, in `packages/agent-docs/test`, on a made-up docs site (`kite.ts`). The MCP tests use a real client, and the remark tests compile real MDX. `fixtures/next-consumer` is a whole docs site on the packed tarball: its `check.ts` asks the running site for its pages, indexes, HTML heads and MCP server. Do not weaken a test or a check to make it pass.

Next has one behavior worth knowing here: started with `--hostname 127.0.0.1`, it fetches a proxy's rewrite as a new request, so the proxy sees the handler's own path. That's why the handler's path isn't a 404.

## Releasing

Release `@blocks/agent-docs` in three steps from a clean, up-to-date `main`. Before releasing, describe the changes under `## Unreleased` in `packages/agent-docs/CHANGELOG.md` and commit them.

1. `make verify` runs `bun run verify`, the full shipping gate.
2. `make release [patch|minor|major]` (patch by default) assumes that passed and doesn't rerun it. Locally, it checks the branch, tree, changelog notes and tag; bumps `packages/agent-docs/package.json`, renames `## Unreleased` to the version, refreshes `bun.lock` and commits `Release @blocks/agent-docs X.Y.Z`; then runs `bun run pack` on that commit and tags `vX.Y.Z` with the tarball's SHA-256 and Git SHA. Nothing leaves the machine.
3. `make publish` checks the npm login, that the tag and packed tarball match `HEAD` and that the version isn't on npm yet; pushes the commit and tag to `main` atomically; and runs `npm publish` on that tarball with `--access public`. Pass `OTP=123456` for two-factor auth. If publishing fails after the push, fix the cause and run `make publish` again.

The `Makefile` header has the details. The `release` skill (`.agents/skills/release/SKILL.md`) runs the first two steps and hands the owner `make publish` with their OTP. Only the owner publishes.

## Shipping loop

Commit locally in small, plainly described commits and push nothing unless the owner asks: no `npm publish`, no deploy. Run `bun run verify` before calling work done. `README.md` at the root is a symlink to `packages/agent-docs/README.md`: edit that one, and link from it only with absolute URLs or `#` anchors, because relative links can't work in both places.
