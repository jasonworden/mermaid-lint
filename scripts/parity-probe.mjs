#!/usr/bin/env node
// Measures how far merman's verdicts can be trusted, against mermaid 12.
//
// This is the legacy pipeline, which runs for a project on mermaid 12
// (`"mermaid": "project"`); the default, mermaid 13, has no fast path. The
// probe names the mermaid 12 core's tests use as its mermaid source.
//
// The fast path returns "valid" without consulting mermaid.js, so the costly
// mistake is merman accepting a diagram mermaid.js rejects: that diagram ships
// broken. This probe builds a corpus of valid and deliberately broken diagram
// bodies, uses mermaid.js as ground truth, and reports:
//
//   - the full pipeline (`validateBlock`): broken bodies reported clean, which
//     should be 0, and valid bodies merman rejects (a needless, slow fallback);
//   - raw merman, for the pinned version and any extra builds passed with
//     --merman: broken bodies it accepts, by diagram type.
//
// Run `pnpm -r build` first; the probe imports @mermaid-lint/core's dist.
//
// Usage:
//   node scripts/parity-probe.mjs [--merman <package-dir>]... [--json <out.json>]
//
// To compare another merman release, install it outside the repo and pass its
// package directory. Both @mermanjs/web (0.7) and @mermanjs/web-analysis
// (0.8+) layouts are supported:
//   npm install --prefix /tmp/merman-0.9.3 @mermanjs/web-analysis@0.9.3
//   node scripts/parity-probe.mjs \
//     --merman /tmp/merman-0.9.3/node_modules/@mermanjs/web-analysis
//
// Exits 1 when the pipeline reports any broken body clean.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mermaid12Source } from './lib/mermaid12-project.mjs';
import { buildCorpus } from './lib/parity-corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist');

const args = process.argv.slice(2);
const mermanDirs = [];
let jsonOut;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--merman') mermanDirs.push(resolve(args[++i]));
  else if (args[i] === '--json') jsonOut = resolve(args[++i]);
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

if (!existsSync(join(CORE_DIST, 'index.js'))) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}
const core = await import(pathToFileURL(join(CORE_DIST, 'index.js')).href);
const { validateWithMerman } = await import(
  pathToFileURL(join(CORE_DIST, 'src/merman.js')).href
);

// ---------------------------------------------------------------------------
// Extra merman builds. Every release ships wasm-bindgen glue
// (`merman_wasm.js`) beside its `.wasm`: under `pkg/` in @mermanjs/web 0.7,
// under `artifacts/wasm/` in @mermanjs/web-analysis.
// ---------------------------------------------------------------------------

async function loadMerman(dir) {
  const sub = ['artifacts/wasm', 'pkg'].find((s) =>
    existsSync(join(dir, s, 'merman_wasm.js')),
  );
  if (!sub) throw new Error(`no merman_wasm.js under ${dir}`);
  const glue = await import(
    pathToFileURL(join(dir, sub, 'merman_wasm.js')).href
  );
  glue.initSync({
    module: readFileSync(join(dir, sub, 'merman_wasm_bg.wasm')),
  });
  const { name, version } = JSON.parse(
    readFileSync(join(dir, 'package.json'), 'utf8'),
  );
  const validate = (body) => {
    try {
      return glue.validate(body).valid === true;
    } catch {
      return false;
    }
  };
  return { label: `${name}@${version}`, validate };
}

// ---------------------------------------------------------------------------

const tally = (obj, key) => {
  obj[key] = (obj[key] ?? 0) + 1;
};
const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
const sorted = (obj) =>
  Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)),
  );

const pinned = JSON.parse(
  readFileSync(
    join(
      ROOT,
      'packages/core/node_modules/@mermanjs/web-analysis/package.json',
    ),
    'utf8',
  ),
);
const extras = [];
for (const dir of mermanDirs) extras.push(await loadMerman(dir));

const corpus = buildCorpus(ROOT, core);
const mermaid = await mermaid12Source(ROOT);
let broken = 0;
const leaks = {};
const needless = {};
const accepts = { [`${pinned.name}@${pinned.version} (pinned)`]: {} };
for (const m of extras) accepts[m.label] = {};
const rows = [];

for (const [name, body] of corpus) {
  const type = core.detectDiagramType(body);
  const truth = (await core.validateWithMermaidJS(body, { mermaid })).ok;
  const pipeline = (
    await core.validateBlock(
      { path: 'probe.mmd', line: 1, col: 1, body, type },
      undefined,
      undefined,
      { mermaid },
    )
  ).ok;
  const merman = (await validateWithMerman(body)).valid;
  const others = Object.fromEntries(
    extras.map((m) => [m.label, m.validate(body)]),
  );

  if (truth) {
    if (!merman) tally(needless, type);
  } else {
    broken++;
    if (pipeline) tally(leaks, type);
    if (merman)
      tally(accepts[`${pinned.name}@${pinned.version} (pinned)`], type);
    for (const [label, ok] of Object.entries(others)) {
      if (ok) tally(accepts[label], type);
    }
  }
  rows.push({ name, type, mermaidjs: truth, pipeline, merman, ...others });
}

console.log(
  `corpus: ${corpus.length} bodies, ${broken} broken, ${corpus.length - broken} valid (mermaid.js verdict)`,
);
console.log('\npipeline (validateBlock):');
console.log(`  broken reported clean: ${sum(leaks)}`, sorted(leaks));
console.log(
  `  valid but merman rejects (slow fallback): ${sum(needless)}`,
  sorted(needless),
);
console.log('\nraw merman, broken bodies accepted:');
for (const [label, byType] of Object.entries(accepts)) {
  console.log(`  ${label}: ${sum(byType)}`, sorted(byType));
}

if (jsonOut) {
  writeFileSync(jsonOut, `${JSON.stringify(rows, null, 1)}\n`);
  console.log(`\nper-body verdicts written to ${jsonOut}`);
}
process.exitCode = sum(leaks) > 0 ? 1 : 0;
