#!/usr/bin/env node
// Holds mermaid 13's synchronous path (`renderSync`, behind
// `validateWithMermaid13Sync`, which the ESLint plugin runs) to its async one
// (`parse`, behind `validateWithMermaid13`) on a wider corpus than the parity
// fixtures `validate13-sync.test.ts` covers.
//
// The corpus is every Mermaid fence in a directory of upstream syntax docs
// (Markdown), plus the one `parity-probe.mjs` builds (the parity fixtures,
// every Mermaid block in tracked Markdown, and mutations of each). Both paths
// run on one mermaid 13, the dev-only `mermaid-13` that core's tests use,
// linked into a temporary project as `node_modules/mermaid`. A body both paths
// reject is agreement; only a difference in verdict, line, column or message
// is a disagreement. Each is printed as JSON. A known one (see `isKnown`) is
// listed apart; the script exits 1 only on a new one.
//
// Run `pnpm -r build` first; the probe imports @mermaid-lint/core's dist.
//
// Usage:
//   node scripts/sync13-probe.mjs <docs-dir> [--json <out.json>]
//
// mermaid's own docs fence their examples as `mermaid-example` (and
// `mermaid-nocode`), which core's extractor does not read, so those info
// strings are read as `mermaid`. Clone the docs outside the repo and treat
// them as data:
//   git clone --depth 1 --filter=blob:none --sparse \
//     --branch mermaid@13.0.0-beta.6 https://github.com/mermaid-js/mermaid <dir>
//   git -C <dir> sparse-checkout set packages/docs
//   node scripts/sync13-probe.mjs <dir>/packages/docs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { buildCorpus } from './lib/parity-corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist');

const args = process.argv.slice(2);
let docsDir;
let jsonOut;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') jsonOut = resolve(args[++i]);
  else if (!args[i].startsWith('-') && docsDir === undefined)
    docsDir = resolve(args[i]);
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (docsDir === undefined || !existsSync(docsDir)) {
  console.error(
    'usage: node scripts/sync13-probe.mjs <docs-dir> [--json <file>]',
  );
  process.exit(2);
}
if (!existsSync(join(CORE_DIST, 'index.js'))) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}

const dist = (p) => import(pathToFileURL(join(CORE_DIST, p)).href);
const core = await dist('index.js');
const { loadMermaid } = await dist('src/mermaid-source.js');
const { validateWithMermaid13, validateWithMermaid13Sync } =
  await dist('src/validate13.js');

// The one accepted difference: mermaid compiles gantt tasks at render, not at
// parse, so `renderSync` rejects a task defect that `parse` accepts. Keep this
// narrow; anything else is new. See "The synchronous path" in
// docs/mermaid-13.md.
function isKnown({ body, sync, async: async_ }) {
  return core.detectDiagramType(body) === 'gantt' && async_.ok && !sync.ok;
}

function* markdownFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(path);
    else if (entry.name.endsWith('.md')) yield path;
  }
}

const DOCS_FENCE = /^(\s*(?:`{3,}|~{3,}))\s*mermaid-(?:example|nocode)\b/gm;

function docsBodies() {
  const out = [];
  for (const path of markdownFiles(docsDir)) {
    const text = readFileSync(path, 'utf8').replace(DOCS_FENCE, '$1mermaid');
    const name = relative(docsDir, path);
    core.extractMermaidBlocks(name, text).forEach((block, i) => {
      out.push([`${name}#${i}`, block.body]);
    });
  }
  return out;
}

// A docs directory with no Mermaid fence (the wrong one, or a sparse checkout
// that never ran) would leave only the parity corpus and still read as a pass.
const docs = docsBodies();
if (docs.length === 0) {
  console.error(
    `no Mermaid fence found in any .md file under ${docsDir}; point it at mermaid's packages/docs`,
  );
  process.exit(2);
}

// A throwaway project whose `node_modules/mermaid` is the mermaid 13 that
// core's tests install, as `makeMermaid13Project` does for them.
const project = await realpath(await mkdtemp(join(tmpdir(), 'sync13-probe-')));
let exitCode = 0;
try {
  await mkdir(join(project, 'node_modules'));
  const real = dirname(
    createRequire(join(ROOT, 'packages/core/package.json')).resolve(
      'mermaid-13/package.json',
    ),
  );
  await symlink(real, join(project, 'node_modules', 'mermaid'), 'junction');
  const source = { from: 'project', baseDir: project };
  const handle = await core.preloadMermaid13(source);
  const { mermaid: asyncInstance } = await loadMermaid(source);

  const seen = new Set();
  const corpus = [];
  const add = ([name, body], origin) => {
    if (typeof body !== 'string' || seen.has(body)) return;
    seen.add(body);
    corpus.push({ name, body, origin });
  };
  for (const entry of docs) add(entry, 'docs');
  const docsCount = corpus.length;
  for (const entry of buildCorpus(ROOT, core)) add(entry, 'parity-corpus');

  const disagreements = [];
  const tally = { docs: [0, 0], 'parity-corpus': [0, 0] };
  for (const { name, body, origin } of corpus) {
    const sync = validateWithMermaid13Sync(handle, body);
    const async_ = await validateWithMermaid13(asyncInstance, body);
    tally[origin][sync.ok ? 0 : 1]++;
    if (!isDeepStrictEqual(sync, async_)) {
      disagreements.push({ name, origin, body, sync, async: async_ });
    }
  }

  console.log(`mermaid ${handle.version}`);
  console.log(
    `corpus: ${corpus.length} distinct bodies (${docsCount} from docs, ${corpus.length - docsCount} from the parity corpus)`,
  );
  for (const [origin, [ok, rejected]] of Object.entries(tally)) {
    console.log(`  ${origin}: ${ok} accepted, ${rejected} rejected`);
  }
  const known = disagreements.filter(isKnown);
  const fresh = disagreements.filter((d) => !isKnown(d));
  console.log(`known disagreements (gantt, see docs): ${known.length}`);
  for (const d of known) console.log(JSON.stringify(d));
  console.log(`new disagreements: ${fresh.length}`);
  for (const d of fresh) console.log(JSON.stringify(d));
  if (jsonOut) {
    writeFileSync(jsonOut, `${JSON.stringify(disagreements, null, 1)}\n`);
  }
  exitCode = fresh.length > 0 ? 1 : 0;
} finally {
  await rm(project, { recursive: true, force: true });
}
process.exitCode = exitCode;
