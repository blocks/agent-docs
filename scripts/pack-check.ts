/**
 * Packs @blocks/agent-docs once and proves the same tarball works outside the
 * workspace: each fixture under fixtures/ is copied to a fresh temp directory
 * outside the repo (no workspace links and no access to the repo's
 * node_modules), installs the tarball, and runs it.
 *
 *   node-consumer  index.mjs serves docs from plain Node, with neither Next
 *                  nor the MCP SDK installed; types.ts typechecked with
 *                  moduleResolution "nodenext" and "bundler"
 *   next-consumer  a docs site on Next: built, typechecked, started, and
 *                  checked over HTTP and MCP by its check.ts
 *
 *   bun run pack:check            pack, check the tarball, run the consumers
 *   bun run pack:check --keep     leave the temp directories for inspection
 *   bun run pack                  pack, check and record only (no consumers)
 *
 * Writes .pack/blocks-agent-docs-<version>.tgz and .pack/pack.json with the
 * tarball's SHA-256, the Git revision it was packed from, whether the tree
 * was clean, its file list and its packed and unpacked size.
 */
import { $ } from "bun";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const packageDir = join(repo, "packages/agent-docs");
const outDir = join(repo, ".pack");
const keep = process.argv.includes("--keep");

const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

const fail = (message: string): never => {
  throw new Error(message);
};
const isInside = (child: string, parent: string) => {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !path.startsWith(sep));
};

await $`bunx turbo run build --filter=@blocks/agent-docs --output-logs=errors-only`.cwd(repo);

/** The tarball holds these files and nothing else: a .js and a .d.ts for each source module. */
const modules = [...new Bun.Glob("*.ts").scanSync(join(packageDir, "src"))].map((file) => file.replace(/\.ts$/, ""));
const expectedFiles = [
  "CHANGELOG.md",
  "LICENSE",
  "README.md",
  "package.json",
  ...modules.flatMap((name) => [`dist/${name}.d.ts`, `dist/${name}.js`]),
].sort();

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
await $`bun pm pack --destination ${outDir} --quiet`.cwd(packageDir).quiet();
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
const tarballName = `blocks-agent-docs-${manifest.version}.tgz`;
const tarball = join(outDir, tarballName);
if (!existsSync(tarball)) fail(`Expected ${tarball}`);

const sha256 = new Bun.CryptoHasher("sha256").update(readFileSync(tarball)).digest("hex");
const gitSha = (await $`git rev-parse HEAD`.cwd(repo).text()).trim();
const clean = (await $`git status --porcelain`.cwd(repo).text()).trim() === "";

// The file list, exactly. Every entry counts, so a stray directory or link fails too.
const entries = (await $`tar -tzf ${tarball}`.text()).trim().split("\n").sort();
const files = entries.map((entry) => entry.replace(/^package\//, "")).sort();
if (entries.some((entry) => !entry.startsWith("package/")) || JSON.stringify(files) !== JSON.stringify(expectedFiles)) {
  const extra = files.filter((file) => !expectedFiles.includes(file));
  const missing = expectedFiles.filter((file) => !files.includes(file));
  fail(`The tarball's files are wrong. Extra: ${extra.join(", ") || "none"}. Missing: ${missing.join(", ") || "none"}.`);
}

// The manifest as packed, which is what npm installs.
const unpacked = mkdtempSync(join(tmpdir(), "blocks-agent-docs-unpacked-"));
let unpackedBytes = 0;
let packedManifest: Record<string, unknown>;
const packedFiles = new Map<string, Buffer>();
try {
  await $`tar -xzf ${tarball} -C ${unpacked}`;
  for (const file of files) {
    const path = join(unpacked, "package", file);
    unpackedBytes += statSync(path).size;
    packedFiles.set(file, readFileSync(path));
  }
  packedManifest = JSON.parse(readFileSync(join(unpacked, "package/package.json"), "utf8"));
} finally {
  rmSync(unpacked, { recursive: true, force: true });
}
if (packedManifest.name !== manifest.name || packedManifest.version !== manifest.version) {
  fail(`The packed manifest is ${packedManifest.name}@${packedManifest.version}, not ${manifest.name}@${manifest.version}`);
}
const scripts = (packedManifest.scripts ?? {}) as Record<string, unknown>;
for (const script of INSTALL_SCRIPTS) {
  if (scripts[script] !== undefined) fail(`The packed package.json must not have an "${script}" script`);
}

const record: Record<string, unknown> = {
  name: manifest.name,
  version: manifest.version,
  tarball: tarballName,
  sha256,
  gitSha,
  clean,
  files,
  packedBytes: statSync(tarball).size,
  unpackedBytes,
};
const writeRecord = () => writeFileSync(join(outDir, "pack.json"), `${JSON.stringify(record, null, 2)}\n`);
writeRecord();
console.log(`Packed ${tarballName}\n  sha256 ${sha256}\n  from ${gitSha}${clean ? "" : " (uncommitted changes)"}`);
console.log(`  ${files.length} files, ${record.packedBytes} B packed, ${unpackedBytes} B unpacked`);

if (process.argv.includes("--pack-only")) process.exit(0);

/** Copies a fixture out of the repo and installs the tarball in it. */
async function install(root: string, name: string): Promise<string> {
  const dir = join(root, name);
  cpSync(join(repo, "fixtures", name), dir, { recursive: true });
  console.log(`\n${name}: installing the tarball in ${dir}`);
  await $`bun install --no-save`.cwd(dir).quiet();
  // The package must be the tarball's files, installed in the consumer, not a link to the workspace.
  const installed = join(dir, "node_modules/@blocks/agent-docs");
  if (!isInside(realpathSync(installed), dir)) fail(`${installed} resolves to ${realpathSync(installed)}, outside the consumer`);
  for (const [file, bytes] of packedFiles) {
    if (!readFileSync(join(installed, file)).equals(bytes)) fail(`${installed}/${file} differs from the tarball's`);
  }
  return dir;
}

function freePort(): number {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = server;
  server.stop(true);
  return port ?? fail("No free port");
}

async function checkNode(root: string) {
  const dir = await install(root, "node-consumer");
  for (const peer of Object.keys(manifest.peerDependencies)) {
    if (existsSync(join(dir, "node_modules", peer))) fail(`${peer} is optional, but installing the package installed it`);
  }
  await $`node index.mjs`.cwd(dir);
  for (const mode of ["nodenext", "bundler"]) {
    await $`node_modules/.bin/tsc -p tsconfig.${mode}.json`.cwd(dir);
    console.log(`node-consumer: types.ts typechecks with moduleResolution "${mode}" (skipLibCheck off)`);
  }
}

async function checkNext(root: string) {
  const dir = await install(root, "next-consumer");
  const port = freePort();
  const origin = `http://localhost:${port}`;
  const env = { ...process.env, DOCS_ORIGIN: origin, NEXT_TELEMETRY_DISABLED: "1" };
  await $`bun run build`.cwd(dir).env(env).quiet().catch((error) => fail(`next build failed\n${error.stdout}\n${error.stderr}`));
  await $`bun run typecheck`.cwd(dir).env(env).quiet().catch((error) => fail(`typecheck failed\n${error.stdout}\n${error.stderr}`));
  console.log("next-consumer: builds and typechecks");
  // Its own binary, not `bun run start`, so killing it doesn't leave a child behind.
  const server = Bun.spawn([join(dir, "node_modules/.bin/next"), "start", "--port", String(port)], {
    cwd: dir,
    env,
    stdout: "ignore",
    stderr: "inherit",
  });
  try {
    const deadline = Date.now() + 30_000;
    while (!(await fetch(origin).then(({ ok }) => ok, () => false))) {
      if (server.exitCode !== null || Date.now() > deadline) fail("next start never answered");
      await Bun.sleep(100);
    }
    await $`bun check.ts ${origin}`.cwd(dir);
  } finally {
    server.kill();
    await server.exited;
  }
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "blocks-agent-docs-consumers-")));
if (isInside(root, realpathSync(repo))) fail(`The consumers must live outside the repo, but ${root} is inside it. Set TMPDIR elsewhere.`);
try {
  cpSync(tarball, join(root, "blocks-agent-docs.tgz"));
  await checkNode(root);
  await checkNext(root);
} finally {
  if (keep) console.log(`\nKept consumers in ${root}`);
  else rmSync(root, { recursive: true, force: true });
}

const nodeVersion = (await $`node --version`.text()).trim();
record.consumers = { node: nodeVersion, bun: Bun.version };
writeRecord();
console.log(`\nPacked consumers passed under Node ${nodeVersion} and Bun ${Bun.version} with ${tarballName} (sha256 ${sha256})`);
