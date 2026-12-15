# Verify, release and publish @blocks/agent-docs.
#
#   make verify           the full shipping gate (bun run verify)
#   make release          cut a patch release locally (the default)
#   make release minor    ... or minor / major
#   make publish          push the release to GitHub and publish it to npm
#
# Run `make verify` on main first: `make release` assumes it passed and does
# not run it again. Describe the changes under "## Unreleased" in
# packages/agent-docs/CHANGELOG.md and commit them. Then:
#
#   make release   checks you are on an up-to-date, clean main and the
#                  changelog has notes; bumps package.json, renames
#                  "## Unreleased" to the version, refreshes bun.lock and
#                  commits "Release @blocks/agent-docs X.Y.Z"; packs that
#                  commit (bun run pack) and tags vX.Y.Z with the tarball's
#                  SHA-256 and Git SHA. Nothing leaves your machine.
#
#   make publish   checks you are logged in to npm and the tag and packed
#                  tarball match HEAD; pushes the commit and tag to main
#                  atomically; npm publishes that tarball. Safe to rerun: if
#                  publishing fails after the push, fix the cause and run it
#                  again. With npm two-factor auth: make publish OTP=123456.

SHELL := /bin/bash

PKG := packages/agent-docs
NAME := @blocks/agent-docs
REMOTE := origin
BRANCH := main
BUMP_TYPES := patch minor major

BUMP ?= patch
ifneq ($(filter $(BUMP_TYPES),$(MAKECMDGOALS)),)
BUMP := $(filter $(BUMP_TYPES),$(MAKECMDGOALS))
endif

VERSION := node -p "require('./$(PKG)/package.json').version"

.DEFAULT_GOAL := help
.NOTPARALLEL:
.PHONY: help verify release publish release-preflight release-version release-pack $(BUMP_TYPES)

help:
	@echo "make verify                        run the full shipping gate (bun run verify)"
	@echo "make release [patch|minor|major]   commit, pack and tag the next version locally (default: patch)"
	@echo "make publish [OTP=123456]          push the release to GitHub and publish it to npm"

# `make release minor` passes "minor" as a goal; it only selects the bump.
$(BUMP_TYPES):
	@:

verify:
	bun run verify

release:
	@start=$$(git rev-parse HEAD); \
	$(MAKE) --no-print-directory release-preflight release-version release-pack BUMP="$(BUMP)" || { \
	  v=$$($(VERSION)); \
	  echo ""; \
	  echo "Release stopped. Nothing was pushed or published."; \
	  if [ "$$(git rev-parse HEAD)" != "$$start" ]; then \
	    echo "  To undo the local release commit and tag:"; \
	    echo "    git reset --hard $$start && git tag -d v$$v 2>/dev/null"; \
	  fi; \
	  exit 1; \
	}
	@echo ""
	@echo "Released $(NAME) $$($(VERSION)) locally. Run \"make publish\" to push it to GitHub and npm."

release-preflight:
	@if [ "$(words $(BUMP))" != 1 ] || [ -z "$(filter $(BUMP_TYPES),$(BUMP))" ]; then \
	  echo "Choose one release type: make release [patch|minor|major]"; exit 1; fi
	@if [ "$$(git rev-parse --abbrev-ref HEAD)" != "$(BRANCH)" ]; then \
	  echo "Release from $(BRANCH), not $$(git rev-parse --abbrev-ref HEAD)."; exit 1; fi
	@if [ -n "$$(git status --porcelain)" ]; then \
	  echo "The working tree has changes. Commit or stash them first."; git status --short; exit 1; fi
	@git fetch --quiet $(REMOTE) $(BRANCH)
	@if ! git merge-base --is-ancestor $(REMOTE)/$(BRANCH) HEAD; then \
	  echo "$(BRANCH) is behind $(REMOTE)/$(BRANCH). Pull or rebase first."; exit 1; fi
	@next=$$(bun scripts/release-version.ts next $(BUMP)) || exit 1; \
	if git rev-parse -q --verify "refs/tags/v$$next" >/dev/null; then \
	  echo "Tag v$$next already exists."; exit 1; fi; \
	ahead=$$(git rev-list --count $(REMOTE)/$(BRANCH)..HEAD); \
	echo "Releasing $(NAME) $$($(VERSION)) -> $$next ($(BUMP)), assuming make verify passed on $$(git rev-parse --short HEAD)"; \
	if [ "$$ahead" != 0 ]; then echo "  includes $$ahead local commit(s) not yet on $(REMOTE)/$(BRANCH)"; fi

release-version:
	@v=$$(bun scripts/release-version.ts apply $(BUMP)) && \
	bun install --silent && \
	git add $(PKG)/package.json $(PKG)/CHANGELOG.md bun.lock && \
	git commit --quiet -m "Release $(NAME) $$v" && \
	echo "Committed $$(git rev-parse --short HEAD): Release $(NAME) $$v"

release-pack:
	bun run pack
	@v=$$($(VERSION)); \
	tarball=$$(bun scripts/release-version.ts pack) || exit 1; \
	sha256=$$(node -p "require('./.pack/pack.json').sha256"); \
	git tag -a "v$$v" -m "$(NAME) $$v" \
	  -m "Tarball: $$(basename $$tarball)" -m "SHA-256: $$sha256" -m "Git SHA: $$(git rev-parse HEAD)" && \
	echo "Tagged v$$v (sha256 $$sha256)"

publish:
	@v=$$($(VERSION)); \
	if ! npm whoami >/dev/null 2>&1; then \
	  echo "Not logged in to the npm registry. Run: npm login"; exit 1; fi; \
	if [ "$$(git rev-parse -q --verify "v$$v^{commit}")" != "$$(git rev-parse HEAD)" ]; then \
	  echo "Tag v$$v does not point at HEAD. Run make release first."; exit 1; fi; \
	tarball=$$(bun scripts/release-version.ts pack) || exit 1; \
	if npm view "$(NAME)@$$v" version >/dev/null 2>&1; then \
	  echo "$(NAME) $$v is already on npm."; exit 1; fi; \
	echo "Publishing $(NAME) $$v from $$(git rev-parse --short HEAD) as $$(npm whoami)"; \
	git push --atomic $(REMOTE) HEAD:refs/heads/$(BRANCH) "refs/tags/v$$v" || exit 1; \
	npm publish "$$tarball" --access public $(if $(OTP),--otp=$(OTP)) || { \
	  echo ""; echo "Pushed $$v to $(REMOTE)/$(BRANCH), but npm publish failed. Fix the cause, then: make publish"; exit 1; }; \
	echo "Published $(NAME) $$v from $$(git rev-parse --short HEAD) ($$tarball)"
