#!/usr/bin/env node
// SPIKE (#229): diffs mermaid 13's verdicts and positions against mermaid 12.
//
// mermaid 12 (`validateWithMermaidJS`) is the reference, because it is what
// renderers run today. For every body in the corpus the probe records both
// verdicts and, where both reject, both positions, then reports:
//
//   - bodies 12 accepts and 13 rejects, and the reverse, by diagram type;
//   - how often the two agree on the line and the column of a defect;
//   - the warnings 13 attaches to diagrams it accepts, by code;
//   - wall time for each parser over the whole corpus.
//
// The corpus is the parity probe's (fixtures, tracked Markdown, and mutations
// of both) plus, with --docs, every example in a checkout of upstream's syntax
// docs, unmutated. Run `pnpm -r build` first.
//
// Usage:
//   node scripts/mermaid13-probe.mjs [--docs <dir>]... [--json <out.json>]
//     [--examples <n>]
//
// To fetch upstream's docs as of the pinned mermaid:
//   git clone --depth 1 --filter=blob:none --sparse --branch mermaid@12.4.1 \
//     https://github.com/mermaid-js/mermaid /tmp/mermaid
//   git -C /tmp/mermaid sparse-checkout set packages/mermaid/src/docs/syntax
//   node scripts/mermaid13-probe.mjs \
//     --docs /tmp/mermaid/packages/mermaid/src/docs/syntax
//
// Always exits 0: this measures a difference, it does not gate on one.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildCorpus } from './lib/probe-corpus.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist');

const args = process.argv.slice(2);
const docsDirs = [];
let jsonOut;
let examples = 3;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--docs') docsDirs.push(resolve(args[++i]));
  else if (args[i] === '--json') jsonOut = resolve(args[++i]);
  else if (args[i] === '--examples') examples = Number(args[++i]);
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

if (!existsSync(join(CORE_DIST, 'src/validate13.js'))) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}
const core = await import(pathToFileURL(join(CORE_DIST, 'index.js')).href);
const { validateWithMermaid13 } = await import(
  pathToFileURL(join(CORE_DIST, 'src/validate13.js')).href
);

// Upstream's docs fence their examples as `mermaid-example` (rendered beside
// its source) or `mermaid`. A fence longer than three backticks is a Markdown
// sample showing how to embed a diagram, not a diagram, so it is skipped.
const DOC_OPEN_RE = /^(\s*)```(?:mermaid-example|mermaid)\s*$/;

function docSeeds(dir) {
  const out = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const lines = readFileSync(join(dir, file), 'utf8').split('\n');
    let n = 0;
    for (let i = 0; i < lines.length; i++) {
      const open = DOC_OPEN_RE.exec(lines[i]);
      if (!open) continue;
      const close = lines.findIndex(
        (l, j) => j > i && l.trim() === '```' && l.startsWith(open[1]),
      );
      if (close < 0) break;
      const body = lines
        .slice(i + 1, close)
        .map((l) => (l.startsWith(open[1]) ? l.slice(open[1].length) : l))
        .join('\n');
      if (body.trim()) out.push([`docs/${file}#${n++}`, `${body}\n`]);
      i = close;
    }
  }
  return out;
}

const corpus = buildCorpus(ROOT, core).map(([name, body]) => [
  name,
  body,
  'corpus',
]);
const seen = new Set(corpus.map(([, body]) => body));
for (const dir of docsDirs) {
  for (const [name, body] of docSeeds(dir)) {
    if (seen.has(body)) continue;
    seen.add(body);
    corpus.push([name, body, 'docs']);
  }
}

const tally = (obj, key) => {
  obj[key] = (obj[key] ?? 0) + 1;
};
const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
const sorted = (obj) =>
  Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)),
  );

// Warm both parsers so load time is not charged to the first body.
await core.validateWithMermaidJS('flowchart TD\n  A --> B\n');
await validateWithMermaid13('flowchart TD\n  A --> B\n');

const rows = [];
let ms12 = 0;
let ms13 = 0;
for (const [name, body, source] of corpus) {
  const type = core.detectDiagramType(body);
  let t = performance.now();
  const v12 = await core.validateWithMermaidJS(body);
  ms12 += performance.now() - t;
  t = performance.now();
  const v13 = await validateWithMermaid13(body);
  ms13 += performance.now() - t;
  rows.push({
    name,
    source,
    type,
    ok12: v12.ok,
    ok13: v13.ok,
    ...(v12.ok
      ? {}
      : {
          line12: v12.error.line,
          col12: v12.error.col,
          message12: v12.error.message,
        }),
    ...(v13.ok
      ? { warnings13: v13.warnings.map((w) => w.code) }
      : {
          code13: v13.error.code,
          diagnostic13: v13.error.diagnostics[0]?.code,
          line13: v13.error.line,
          col13: v13.error.col,
          message13: v13.error.message,
          errors13: v13.error.diagnostics.length,
        }),
    body,
  });
}

function report(label, set) {
  const both = set.filter((r) => r.ok12 && r.ok13);
  const neither = set.filter((r) => !r.ok12 && !r.ok13);
  const only12 = set.filter((r) => r.ok12 && !r.ok13);
  const only13 = set.filter((r) => !r.ok12 && r.ok13);
  console.log(`\n== ${label}: ${set.length} bodies ==`);
  console.log(
    `  both accept ${both.length}, both reject ${neither.length}, ` +
      `12 accepts / 13 rejects ${only12.length}, ` +
      `12 rejects / 13 accepts ${only13.length}`,
  );

  const byType = (list) => {
    const out = {};
    for (const r of list) tally(out, r.type);
    return sorted(out);
  };
  const show = (list) => {
    const shown = {};
    for (const r of list) {
      if ((shown[r.type] ?? 0) >= examples) continue;
      tally(shown, r.type);
      console.log(`    - ${r.name} [${r.type}]`);
      if (r.message12) console.log(`        12: ${r.message12.split('\n')[0]}`);
      if (r.message13) {
        console.log(
          `        13: ${r.code13}${r.diagnostic13 ? `/${r.diagnostic13}` : ''} ` +
            `${r.line13 ?? '?'}:${r.col13 ?? '?'} ${r.message13.split('\n')[0]}`,
        );
      }
    }
  };

  console.log('\n  12 accepts / 13 rejects, by type:', byType(only12));
  const codes = {};
  for (const r of only12) {
    tally(codes, r.diagnostic13 ? `${r.code13}/${r.diagnostic13}` : r.code13);
  }
  console.log('  ...by 13 error code:', sorted(codes));
  show(only12);
  console.log('\n  12 rejects / 13 accepts, by type:', byType(only13));
  show(only13);

  // UNSUPPORTED_DIAGRAM carries no position, so it is left out of the
  // position comparison rather than counted as a disagreement.
  const located = neither.filter((r) => r.line13 !== undefined);
  const has12 = located.filter((r) => r.line12 !== undefined);
  const sameLine = has12.filter((r) => r.line12 === r.line13);
  const bothCol = sameLine.filter((r) => r.col12 !== undefined);
  const sameCol = bothCol.filter((r) => r.col12 === r.col13);
  const delta = {};
  for (const r of has12) {
    if (r.line12 === r.line13) continue;
    const d = r.line13 - r.line12;
    tally(delta, d < -1 ? '13 earlier by 2+' : d > 1 ? '13 later by 2+' : d);
  }
  console.log(
    `\n  positions, where both reject and 13 locates the defect (${located.length}):`,
  );
  console.log(
    `    12 has no line: ${located.length - has12.length}; ` +
      `same line: ${sameLine.length}/${has12.length}; ` +
      `same column (of same-line, 12 has a column): ${sameCol.length}/${bothCol.length}`,
  );
  console.log('    line13 - line12, where they differ:', delta);
  console.log(
    `    13 reports more than one error: ${neither.filter((r) => r.errors13 > 1).length}`,
  );

  const warnings = {};
  for (const r of set) for (const c of r.warnings13 ?? []) tally(warnings, c);
  console.log(
    `\n  13 warnings on accepted bodies: ${sum(warnings)}`,
    sorted(warnings),
  );
}

report(
  'corpus (fixtures, tracked Markdown, mutations)',
  rows.filter((r) => r.source === 'corpus'),
);
if (docsDirs.length) {
  report(
    'upstream syntax docs',
    rows.filter((r) => r.source === 'docs'),
  );
}

console.log(
  `\ntime over ${rows.length} bodies, parsers warm: ` +
    `mermaid 12 ${ms12.toFixed(0)} ms, mermaid 13 ${ms13.toFixed(0)} ms`,
);

if (jsonOut) {
  writeFileSync(jsonOut, `${JSON.stringify(rows, null, 1)}\n`);
  console.log(`per-body results written to ${jsonOut}`);
}
