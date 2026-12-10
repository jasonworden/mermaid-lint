#!/usr/bin/env node
// SPIKE (#229): times the mermaid 13 backend against what ships today.
//
// "What ships" is `validateBlock`: merman first, mermaid 12 when merman
// rejects a body or its verdict is not trusted. Semantic rules are switched
// off on that side so both sides do the same job, which is deciding whether a
// body parses and where it does not.
//
// Reports, over the mermaid13-probe corpus:
//   - cold start: a fresh process importing a backend and validating one
//     flowchart, for the pipeline's fast path, its fallback, and mermaid 13;
//   - warm time per input set for the pipeline, mermaid 13, and each raw
//     parser, as the median of several passes;
//   - how many valid bodies the pipeline sent on to mermaid 12.
//
// Run `pnpm -r build` first.
//
// Usage:
//   node scripts/mermaid13-bench.mjs [--docs <dir>]... [--passes <n>]
//     [--cold-runs <n>]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildProbeCorpus } from './lib/probe-corpus.mjs';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist');
const SAMPLE = 'flowchart TD\n  A --> B\n';

const args = process.argv.slice(2);
const docsDirs = [];
let passes = 5;
let coldRuns = 7;
let cold;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--docs') docsDirs.push(resolve(args[++i]));
  else if (args[i] === '--passes') passes = Number(args[++i]);
  else if (args[i] === '--cold-runs') coldRuns = Number(args[++i]);
  else if (args[i] === '--cold') cold = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

if (!existsSync(join(CORE_DIST, 'src/validate13.js'))) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}
const dist = (file) => import(pathToFileURL(join(CORE_DIST, file)).href);

// One backend per name, loaded on demand so a cold run pays only for its own.
const backends = {
  pipeline: async () => {
    const core = await dist('index.js');
    const off = core.resolveRules({ semantic: false });
    return (body) =>
      core.validateBlock(
        {
          path: 'bench.mmd',
          line: 1,
          col: 1,
          body,
          type: core.detectDiagramType(body),
        },
        off,
      );
  },
  merman: async () => (await dist('src/merman.js')).validateWithMerman,
  mermaid12: async () => (await dist('index.js')).validateWithMermaidJS,
  mermaid13: async () =>
    (await dist('src/validate13.js')).validateWithMermaid13,
};

// Internal: `--cold <backend>` is one fresh-process measurement.
if (cold) {
  const start = performance.now();
  const validate = await backends[cold]();
  await validate(SAMPLE);
  console.log((performance.now() - start).toFixed(2));
  process.exit(0);
}

const median = (values) =>
  [...values].sort((a, b) => a - b)[values.length >> 1];

console.log(`cold start, import plus one flowchart (median of ${coldRuns}):`);
for (const [name, label] of [
  ['pipeline', 'pipeline, fast path only (merman)'],
  ['mermaid12', 'pipeline fallback (mermaid 12 and jsdom)'],
  ['mermaid13', 'mermaid 13'],
]) {
  const runs = [];
  for (let i = 0; i < coldRuns; i++) {
    runs.push(
      Number(execFileSync(process.execPath, [SELF, '--cold', name]).toString()),
    );
  }
  console.log(`  ${label}: ${median(runs).toFixed(0)} ms`);
}

const core = await dist('index.js');
const loaded = {};
for (const name of Object.keys(backends)) {
  loaded[name] = await backends[name]();
  await loaded[name](SAMPLE);
}

// Sets are the bodies both parsers agree on, so each side does the same work.
// A name with `~` is a mutation; one without is a diagram someone wrote.
const valid = [];
const real = [];
const broken = [];
for (const [name, body] of buildProbeCorpus(ROOT, core, docsDirs)) {
  const ok12 = (await loaded.mermaid12(body)).ok;
  const ok13 = (await loaded.mermaid13(body)).ok;
  if (ok12 && ok13) {
    valid.push(body);
    if (!name.includes('~')) real.push(body);
  } else if (!ok12 && !ok13) broken.push(body);
}
const sets = [
  ['real valid (unmutated)', real],
  ['all valid', valid],
  ['broken', broken],
];

async function time(validate, bodies) {
  const runs = [];
  for (let i = 0; i < passes; i++) {
    const start = performance.now();
    for (const body of bodies) await validate(body);
    runs.push(performance.now() - start);
  }
  return median(runs);
}

console.log(`\nwarm, median of ${passes} passes:`);
for (const [label, bodies] of sets) {
  console.log(`  ${label}: ${bodies.length} bodies`);
  const ms = {};
  for (const name of Object.keys(loaded)) {
    // merman's verdict on a broken body is not the pipeline's, so raw merman
    // is only timed where it is the whole answer.
    if (name === 'merman' && bodies === broken) continue;
    ms[name] = await time(loaded[name], bodies);
    console.log(
      `    ${name.padEnd(9)} ${ms[name].toFixed(0).padStart(6)} ms  ` +
        `${(ms[name] / bodies.length).toFixed(3)} ms each`,
    );
  }
  console.log(
    `    mermaid 13 is ${(ms.pipeline / ms.mermaid13).toFixed(0)}x the pipeline's speed`,
  );
}

// How often the pipeline's fast path was not taken: count calls into mermaid
// 12's `parse`, on the same module instance core imported.
const coreRequire = createRequire(join(CORE_DIST, 'index.js'));
const { default: mermaid } = await import(
  pathToFileURL(coreRequire.resolve('mermaid')).href
);
let calls = 0;
const parse = mermaid.parse.bind(mermaid);
mermaid.parse = (...rest) => {
  calls++;
  return parse(...rest);
};
console.log('\nvalid bodies the pipeline sent on to mermaid 12:');
for (const [label, bodies] of sets.slice(0, 2)) {
  let fallbacks = 0;
  const byType = {};
  for (const body of bodies) {
    const before = calls;
    await loaded.pipeline(body);
    if (calls === before) continue;
    fallbacks++;
    const type = core.detectDiagramType(body);
    byType[type] = (byType[type] ?? 0) + 1;
  }
  const top = Object.entries(byType)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 6)
    .map(([type, n]) => `${type} ${n}`)
    .join(', ');
  console.log(`  ${label}: ${fallbacks} of ${bodies.length} (${top})`);
}
if (calls === 0) {
  console.log(
    '  (no call seen: the spy did not reach the mermaid instance core uses)',
  );
}
