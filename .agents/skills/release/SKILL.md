---
name: release
description: Cut a release of @blocks/agent-docs. Runs make verify and make release on main, then hands the user the make publish command to run with their npm one-time password. Use when asked to release, cut a version, or publish the package.
---

# Release

Cut `@blocks/agent-docs` from `main` with the Makefile's three steps. You run `make verify` and `make release`. The user runs `make publish`, because it pushes to `main`, publishes to npm and needs their one-time password. Never run `make publish` yourself, and never ask for the OTP so you can run it.

The argument picks the bump: `patch` (default), `minor` or `major`. If none was given and the Unreleased notes add or remove public API, say which bump you would choose and why, then ask before releasing.

## 1. Check the release is ready

1. `git fetch origin main`. Confirm the branch is `main`, the working tree is clean, and `origin/main` is an ancestor of `HEAD`. List `git log --oneline origin/main..HEAD`: everything there ships with the release, so tell the user about unpushed commits.
2. Read `## Unreleased` in `packages/agent-docs/CHANGELOG.md`. It must exist and describe the changes since the last tag (`git log --oneline $(git describe --tags --abbrev=0)..HEAD`; with no tag yet, this is the first release and the notes cover the whole package). If it is missing, empty or misses a user-facing change, stop and say what to add; don't write release notes on the user's behalf unless they ask.
3. Confirm the next tag doesn't exist yet: `bun scripts/release-version.ts next <bump>`, then `git tag -l v<next>`.

Stop at the first failure and report it. Don't stash, reset, rebase or commit to get past a check.

## 2. Run `make verify`

Run `make verify` on the `HEAD` you'll release and record that SHA. It runs the full shipping gate (lint, typecheck, build, `bun test`, check and `pack:check`, which builds and runs a Next site on the packed tarball).

If it fails, stop: report the failing step and its output, and don't release. If `HEAD` moves before you release, run `make verify` again.

## 3. Run `make release`

Run `make release <bump>` on the verified SHA. It commits "Release @blocks/agent-docs X.Y.Z", packs that commit with `bun run pack` and tags `vX.Y.Z`. Nothing leaves the machine.

If it fails, report its output, including the undo command it prints. Don't run the undo yourself unless the user asks.

On success, gather:

- the version and `git log -1 --oneline`
- the tag: `git show vX.Y.Z --no-patch` (tarball, SHA-256, Git SHA)
- `.pack/pack.json`: `sha256` and `gitSha` match the tag, `gitSha` is `HEAD` and `clean` is `true`

## 4. Hand off `make publish`

Check what `make publish` will check, so the user's run doesn't fail on something you could have caught:

- `npm whoami` succeeds. If not, ask the user to run `! npm login` first.
- `vX.Y.Z` points at `HEAD`.
- `npm view @blocks/agent-docs@X.Y.Z version` finds nothing: the version isn't on npm yet.
- `git fetch origin main` shows `origin/main` is still an ancestor of `HEAD`, so the push will fast-forward.

If everything passes, report the verified SHA, the release commit, the tag, the tarball and its SHA-256, and what publishing will do: push the release commit and tag to `origin/main` atomically and publish the tarball to npm. Then end with the command on its own line for the user to run with their current code:

```
! make publish OTP=<code from your authenticator>
```

If anything isn't ready, say what and how to fix it instead of handing off the command.

## 5. Confirm it published

When the user has run `make publish`, read its output. If it pushed but npm failed, help fix the cause, then have the user rerun `make publish`; it is safe to rerun. Once it succeeds, confirm:

- `npm view @blocks/agent-docs@X.Y.Z version` prints `X.Y.Z`
- after `git fetch origin main --tags`, `origin/main` is the release commit and `vX.Y.Z` is on `origin`
