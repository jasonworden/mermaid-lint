#!/usr/bin/env node
// Measures how far merman's verdicts can be trusted, against mermaid.js.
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
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
// Corpus. Seeds are the parity fixtures plus every Mermaid block in tracked
// Markdown. Each seed also yields mutations that usually break it; mermaid.js
// decides which of them really are broken.
// ---------------------------------------------------------------------------

const JUNK = [
  '@@@@',
  '$$ !! ??',
  'A ; B',
  '))((',
  '= x',
  'x |',
  '####',
  '-->',
  '}',
  '[',
  '"open',
  '::: :::',
  '<<<',
  'end end',
  '12 34 ^^',
];

const TRAILERS = [
  ['space', ' '],
  ['tab', '\t'],
  ['semi', ';'],
  ['comma', ','],
];

const STATEMENT_RE = /^\s*(classDef|style|linkStyle|click|class)\b/;

function seeds() {
  const out = [];
  for (const sub of ['valid', 'invalid']) {
    const dir = join(ROOT, 'packages/core/test/fixtures/parity', sub);
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.mmd'))
      .sort()) {
      out.push([`${sub}/${f}`, readFileSync(join(dir, f), 'utf8')]);
    }
  }
  const tracked = execFileSync('git', ['ls-files', '*.md'], { cwd: ROOT })
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
  for (const path of tracked) {
    const text = readFileSync(join(ROOT, path), 'utf8');
    core.extractMermaidBlocks(path, text).forEach((block, i) => {
      if (block.body?.trim()) out.push([`${path}#${i}`, block.body]);
    });
  }
  return out;
}

function mutations(name, body) {
  const out = [];
  const lines = body.split('\n');
  // Up to six non-header, non-blank lines.
  const picks = lines
    .map((l, i) => (l.trim() ? i : -1))
    .filter((i) => i > 0)
    .slice(0, 6);
  for (const i of picks) {
    const copy = [...lines];
    copy[i] = copy[i].slice(0, -1);
    out.push([`${name}~chop${i}`, copy.join('\n')]);
  }
  const bracket = body.search(/[\])}]/);
  if (bracket > 0) {
    out.push([
      `${name}~unclosed`,
      body.slice(0, bracket) + body.slice(bracket + 1),
    ]);
  }
  out.push([`${name}~half`, body.slice(0, Math.floor(body.length / 2))]);
  if (picks.length) {
    const copy = [...lines];
    copy.splice(picks[0], 0, lines[0]);
    out.push([`${name}~duphdr`, copy.join('\n')]);
  }
  const trimmed = body.replace(/\n+$/, '').split('\n');
  const indent = trimmed[trimmed.length - 1].match(/^\s*/)[0];
  const mid = Math.max(1, Math.floor(trimmed.length / 2));
  for (const junk of JUNK) {
    out.push([
      `${name}~end:${junk}`,
      `${trimmed.join('\n')}\n${indent}${junk}\n`,
    ]);
    const copy = [...trimmed];
    copy.splice(mid, 0, (copy[mid]?.match(/^\s*/)?.[0] ?? '') + junk);
    out.push([`${name}~mid:${junk}`, `${copy.join('\n')}\n`]);
  }
  // Trailers. merman trims a line before reading it and most of mermaid's
  // grammars do not, so a stray character at the end of a line is where the
  // two disagree most. Up to fourteen non-blank lines, header included.
  const nonBlank = trimmed
    .map((l, i) => (l.trim() ? i : -1))
    .filter((i) => i >= 0)
    .slice(0, 14);
  for (const i of nonBlank) {
    for (const [tag, trailer] of TRAILERS) {
      const copy = [...trimmed];
      copy[i] += trailer;
      out.push([`${name}~L${i}+${tag}`, copy.join('\n')]);
    }
  }
  // A whitespace-only line, which the indentation-sensitive grammars reject.
  for (const [tag, blank] of [
    ['spaces', '    '],
    ['tab', '\t'],
  ]) {
    const copy = [...trimmed];
    copy.splice(mid, 0, blank);
    out.push([`${name}~blank:${tag}`, copy.join('\n')]);
  }
  // Styling and click statements cut short, or followed by something.
  for (const i of nonBlank) {
    if (!STATEMENT_RE.test(trimmed[i])) continue;
    const lead = trimmed[i].match(/^\s*/)[0];
    const words = trimmed[i].trim().split(/\s+/);
    for (let k = 1; k < words.length; k++) {
      const copy = [...trimmed];
      copy[i] = lead + words.slice(0, k).join(' ');
      out.push([`${name}~L${i}:w${k}`, copy.join('\n')]);
    }
    for (const trailer of [' ;', ', ', ' "x', ';x']) {
      const copy = [...trimmed];
      copy[i] += trailer;
      out.push([`${name}~L${i}+${JSON.stringify(trailer)}`, copy.join('\n')]);
    }
    // A hex color rewritten as a CSS function, which some grammars cannot lex.
    if (/#[0-9a-fA-F]{3,8}\b/.test(trimmed[i])) {
      const copy = [...trimmed];
      copy[i] = copy[i].replace(/#[0-9a-fA-F]{3,8}\b/, 'rgb(1,2,3)');
      out.push([`${name}~L${i}:rgb`, copy.join('\n')]);
    }
  }
  return out;
}

function buildCorpus() {
  const seen = new Set();
  const corpus = [];
  const add = (name, body) => {
    if (seen.has(body)) return;
    seen.add(body);
    corpus.push([name, body]);
  };
  for (const [name, body] of seeds()) {
    add(name, body);
    for (const [n, b] of mutations(name, body)) add(n, b);
  }
  return corpus;
}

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

const corpus = buildCorpus();
let broken = 0;
const leaks = {};
const needless = {};
const accepts = { [`${pinned.name}@${pinned.version} (pinned)`]: {} };
for (const m of extras) accepts[m.label] = {};
const rows = [];

for (const [name, body] of corpus) {
  const type = core.detectDiagramType(body);
  const truth = (await core.validateWithMermaidJS(body)).ok;
  const pipeline = (
    await core.validateBlock({ path: 'probe.mmd', line: 1, col: 1, body, type })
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
