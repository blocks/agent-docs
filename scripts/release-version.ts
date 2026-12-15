/**
 * Version and pack bookkeeping for `make release`.
 *
 *   bun scripts/release-version.ts next <patch|minor|major>   print the next version
 *   bun scripts/release-version.ts apply <patch|minor|major>  bump package.json, date the changelog's
 *                                                             "## Unreleased" section, print the version
 *   bun scripts/release-version.ts pack                       check .pack/pack.json was packed clean from
 *                                                             HEAD at the package version, print the tarball path
 *
 * Bumps follow npm: a prerelease (0.1.0-rc.0) releases as its own version on
 * patch (0.1.0), and on minor or major when the lower parts are already zero.
 */
import { $ } from "bun";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const manifestPath = join(repo, "packages/agent-docs/package.json");
const changelogPath = join(repo, "packages/agent-docs/CHANGELOG.md");
const packRecordPath = join(repo, ".pack/pack.json");

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const currentVersion = (): string => JSON.parse(readFileSync(manifestPath, "utf8")).version;

function bump(version: string, kind: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) return fail(`Cannot bump version "${version}"`);
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const prerelease = version.includes("-");
  switch (kind) {
    case "patch":
      return prerelease ? `${major}.${minor}.${patch}` : `${major}.${minor}.${patch + 1}`;
    case "minor":
      return prerelease && patch === 0 ? `${major}.${minor}.0` : `${major}.${minor + 1}.0`;
    case "major":
      return prerelease && minor === 0 && patch === 0 ? `${major}.0.0` : `${major + 1}.0.0`;
    default:
      return fail(`Release type must be patch, minor or major, not "${kind}"`);
  }
}

/** The changelog with "## Unreleased" renamed to the version, refusing an empty section. */
function datedChangelog(version: string): string {
  const changelog = readFileSync(changelogPath, "utf8");
  const heading =
    /^## Unreleased[ \t]*$/m.exec(changelog) ??
    fail(
      'packages/agent-docs/CHANGELOG.md has no "## Unreleased" section.\n' +
        `Add one above the latest version describing what ${version} changes, commit it, then release.`,
    );
  const start = heading.index + heading[0].length;
  const next = changelog.slice(start).search(/^## /m);
  const notes = changelog.slice(start, next === -1 ? undefined : start + next);
  if (!notes.trim()) fail('The changelog\'s "## Unreleased" section is empty. Describe the release first.');
  if (new RegExp(`^## ${version.replaceAll(".", "\\.")}\\s*$`, "m").test(changelog)) {
    fail(`The changelog already has a "## ${version}" section.`);
  }
  return `${changelog.slice(0, heading.index)}## ${version}${changelog.slice(start)}`;
}

const [command, kind] = process.argv.slice(2);

if (command === "next" || command === "apply") {
  const version = bump(currentVersion(), kind ?? "");
  const changelog = datedChangelog(version);
  if (command === "apply") {
    const manifest = readFileSync(manifestPath, "utf8");
    const updated = manifest.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`);
    if (updated === manifest) fail("Could not find the version in packages/agent-docs/package.json");
    writeFileSync(manifestPath, updated);
    writeFileSync(changelogPath, changelog);
  }
  console.log(version);
} else if (command === "pack") {
  const record = JSON.parse(readFileSync(packRecordPath, "utf8"));
  const head = (await $`git rev-parse HEAD`.cwd(repo).text()).trim();
  if (record.version !== currentVersion()) fail(`.pack/pack.json is for ${record.version}, not ${currentVersion()}. Run bun run pack.`);
  if (record.gitSha !== head) fail(`.pack/pack.json was packed from ${record.gitSha}, not HEAD (${head}). Run bun run pack.`);
  if (record.clean !== true) fail(".pack/pack.json was packed from a dirty tree. Pack from a clean checkout.");
  console.log(join(".pack", record.tarball));
} else {
  fail("Usage: bun scripts/release-version.ts next|apply <patch|minor|major> | pack");
}
