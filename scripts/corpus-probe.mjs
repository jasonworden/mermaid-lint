#!/usr/bin/env node
// Runs the pipeline over a large outside corpus and compares the counts with
// a checked-in baseline, so a change in either direction is noticed.
//
// The corpus is the conformance fixtures of mmd-toolkit
// (https://github.com/mmd-toolkit/mmd-toolkit, MIT licence, copyright Yosuke
// Ota): `packages/tests/fixtures/<type>/<case>/input.mmd`, each beside an
// `expected.json` whose `accepted` field is the verdict mermaid 12.3.0 gave.
// The fixtures are adversarial edge cases written to pin down a parser, so
// the counts say where the pipeline and mermaid.js disagree, not how often a
// real diagram is misjudged. The corpus is never vendored here: it is
// downloaded at the commit pinned below and kept in a cache directory, each
// `expected.json` cut down to its `accepted` field.
//
// For every fixture the probe takes three verdicts:
//   - the pipeline: `lintDocument` on the file as a `.mmd`, semantic rules
//     off, rejected when it reports a syntax diagnostic;
//   - mermaid.js on the body the extractor hands the pipeline;
//   - mermaid.js on the raw file text.
// and reports, by diagram type (the fixture's directory) and in total:
//   - false accepts: the pipeline accepts a body mermaid.js rejects (the fast
//     path trusted merman where it should not have);
//   - false rejects: the pipeline rejects a file mermaid.js accepts as it
//     stands (the extractor changed its meaning);
//   - drift: bundled mermaid.js disagrees with the recorded 12.3.0 verdict.
//
// Run `pnpm -r build` first; the probe imports @mermaid-lint/core's dist.
//
// Usage:
//   node scripts/corpus-probe.mjs [<fixtures-dir>] [--cache-dir <dir>]
//     [--json <out.json>] [--list] [--update-baseline]
//
//   <fixtures-dir>     a directory of <type>/<case>/input.mmd to use instead
//                      of downloading (a checkout's packages/tests/fixtures)
//   --cache-dir <dir>  where a download is kept (default: mermaid-lint under
//                      $XDG_CACHE_HOME or ~/.cache)
//   --json <file>      write the counts and the name of every counted fixture
//   --list             print every counted fixture's name and input
//   --update-baseline  rewrite scripts/corpus-baseline.json from this run
//
// Exits 1 when any count, total or for one type, is above the baseline, 2 on
// a usage or setup error, else 0. A count below the baseline is reported and
// left to `--update-baseline`.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGunzip } from 'node:zlib';

const CORPUS_REPO = 'mmd-toolkit/mmd-toolkit';
// A commit, never a branch: the baseline's counts are for these fixtures.
// After changing it, run with --update-baseline.
const CORPUS_COMMIT = 'dc58f289ddc8266fd5a6e5f0771ca95ee0c93ef3';
const FIXTURES_PATH = 'packages/tests/fixtures';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist/index.js');
const BASELINE = join(ROOT, 'scripts/corpus-baseline.json');
const METRICS = [
  ['falseAccepts', 'false accepts (pipeline accepts, mermaid.js rejects)'],
  ['falseRejects', 'false rejects (pipeline rejects, mermaid.js accepts)'],
  ['drift', 'drift (bundled mermaid.js against the recorded 12.3.0 verdict)'],
];

function usage(message) {
  console.error(message);
  console.error(
    'usage: node scripts/corpus-probe.mjs [<fixtures-dir>] [--cache-dir <dir>] [--json <file>] [--list] [--update-baseline]',
  );
  process.exit(2);
}

const args = process.argv.slice(2);
let fixturesDir;
let cacheDir;
let jsonOut;
let list = false;
let updateBaseline = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--list') list = true;
  else if (arg === '--update-baseline') updateBaseline = true;
  else if (arg === '--json' || arg === '--cache-dir') {
    const value = args[++i];
    if (!value) usage(`${arg} needs a value`);
    if (arg === '--json') jsonOut = resolve(value);
    else cacheDir = resolve(value);
  } else if (arg.startsWith('-')) usage(`unknown argument: ${arg}`);
  else if (fixturesDir) usage(`unexpected argument: ${arg}`);
  else fixturesDir = resolve(arg);
}

if (!existsSync(CORE_DIST)) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}
const core = await import(pathToFileURL(CORE_DIST).href);

// ---------------------------------------------------------------------------
// Download. The tarball is read as a stream and only the two files the probe
// needs are written, under names rebuilt from checked path segments, so
// nothing in the archive chooses where a file lands.
// ---------------------------------------------------------------------------

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const WANTED = new Set(['input.mmd', 'expected.json']);

// Where an archive member belongs under the fixtures directory, or undefined
// for everything the probe does not read.
function fixtureTarget(memberPath) {
  const parts = memberPath.split('/');
  // <repo>-<commit>/packages/tests/fixtures/<type>/<case>/<file>
  if (parts.length !== 7) return undefined;
  if (parts.slice(1, 4).join('/') !== FIXTURES_PATH) return undefined;
  const [type, name, file] = parts.slice(4);
  if (!WANTED.has(file)) return undefined;
  if (!SAFE_SEGMENT.test(type) || !SAFE_SEGMENT.test(name)) return undefined;
  return [type, name, file];
}

const field = (header, start, length) =>
  header
    .subarray(start, start + length)
    .toString('utf8')
    .replace(/\0.*$/s, '');

// The `path` record of a pax extended header, which carries a name too long
// for the 100-byte field. Records are `<length> <key>=<value>\n`.
function paxPath(data) {
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space < 0) break;
    const length = Number(data.subarray(offset, space).toString('ascii'));
    if (!Number.isInteger(length) || length <= 0) break;
    const record = data
      .subarray(space + 1, offset + length - 1)
      .toString('utf8');
    if (record.startsWith('path=')) return record.slice(5);
    offset += length;
  }
  return undefined;
}

// Yields [path, contents] for each regular file in a tar stream whose path
// `wanted` accepts.
async function* tarFiles(stream, wanted) {
  let buffer = Buffer.alloc(0);
  const chunks = stream[Symbol.asyncIterator]();
  // Resolves to `size` bytes, or undefined when the stream ends first.
  const read = async (size) => {
    while (buffer.length < size) {
      const { value, done } = await chunks.next();
      if (done) return undefined;
      buffer = buffer.length ? Buffer.concat([buffer, value]) : value;
    }
    const out = buffer.subarray(0, size);
    buffer = buffer.subarray(size);
    return out;
  };
  let longPath;
  for (;;) {
    const header = await read(512);
    if (!header || header.every((byte) => byte === 0)) return;
    const size = Number.parseInt(field(header, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156]);
    const padded = Math.ceil(size / 512) * 512;
    const data = await read(padded);
    if (!data) throw new Error('the archive ends inside a file');
    if (type === 'x') {
      longPath = paxPath(data.subarray(0, size));
      continue;
    }
    if (type === 'L') {
      longPath = data.subarray(0, size).toString('utf8').replace(/\0.*$/s, '');
      continue;
    }
    const prefix = field(header, 345, 155);
    const name = field(header, 0, 100);
    const path = longPath ?? (prefix ? `${prefix}/${name}` : name);
    longPath = undefined;
    if ((type === '0' || type === '\0') && wanted(path)) {
      // A copy: `data` is a view of a buffer the next read replaces.
      yield [path, Buffer.from(data.subarray(0, size))];
    }
  }
}

async function download(target) {
  const url = `https://codeload.github.com/${CORPUS_REPO}/tar.gz/${CORPUS_COMMIT}`;
  console.error(`downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  // Extract beside the target and rename when complete, so an interrupted
  // download is never mistaken for the corpus.
  const partial = `${target}.partial-${process.pid}`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  const tar = Readable.fromWeb(response.body).pipe(createGunzip());
  let files = 0;
  for await (const [path, contents] of tarFiles(tar, fixtureTarget)) {
    const [type, name, file] = fixtureTarget(path);
    mkdirSync(join(partial, type, name), { recursive: true });
    // An expected.json also records the parsed diagram, 40 MB across the
    // corpus; the verdict is all the probe reads.
    const kept =
      file === 'expected.json'
        ? JSON.stringify({ accepted: JSON.parse(contents).accepted })
        : contents;
    writeFileSync(join(partial, type, name, file), kept);
    files++;
  }
  if (files === 0) throw new Error(`${url}: no fixtures in the archive`);
  rmSync(target, { recursive: true, force: true });
  renameSync(partial, target);
}

async function cachedCorpus() {
  const base =
    cacheDir ??
    join(
      process.env.XDG_CACHE_HOME || join(homedir(), '.cache'),
      'mermaid-lint',
    );
  const target = join(base, `mmd-toolkit-${CORPUS_COMMIT}`);
  if (!existsSync(target)) {
    mkdirSync(base, { recursive: true });
    await download(target);
  }
  return target;
}

// ---------------------------------------------------------------------------
// Probe.
// ---------------------------------------------------------------------------

const subdirs = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

function fixtures(dir) {
  const out = [];
  for (const type of subdirs(dir)) {
    for (const name of subdirs(join(dir, type))) {
      const input = join(dir, type, name, 'input.mmd');
      const expected = join(dir, type, name, 'expected.json');
      if (!existsSync(input) || !existsSync(expected)) continue;
      out.push({
        type,
        name: `${type}/${name}`,
        text: readFileSync(input, 'utf8'),
        recorded: JSON.parse(readFileSync(expected, 'utf8')).accepted,
      });
    }
  }
  return out;
}

const tally = (counts, type) => {
  counts[type] = (counts[type] ?? 0) + 1;
};
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

let dir = fixturesDir;
if (!dir) {
  try {
    dir = await cachedCorpus();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
} else if (!existsSync(dir)) usage(`no such directory: ${dir}`);
const corpus = fixtures(dir);
if (corpus.length === 0) {
  console.error(`no <type>/<case>/input.mmd fixtures under ${dir}`);
  process.exit(2);
}

const rules = core.resolveRules({ semantic: false });
const counts = { falseAccepts: {}, falseRejects: {}, drift: {} };
const counted = { falseAccepts: [], falseRejects: [], drift: [] };
const fixturesByType = {};
const mark = (metric, fixture) => {
  tally(counts[metric], fixture.type);
  counted[metric].push(fixture);
};

for (const [i, fixture] of corpus.entries()) {
  // The run takes minutes; show that it is moving when someone is watching.
  if (process.stderr.isTTY && i % 500 === 0) {
    process.stderr.write(`\r${i} of ${corpus.length}`);
  }
  const { text } = fixture;
  tally(fixturesByType, fixture.type);
  const result = await core.lintDocument('x.mmd', text, {}, rules);
  const pipeline = !result.blocks.some(({ diagnostics }) =>
    diagnostics.some((d) => d.ruleId === core.SYNTAX_RULE_ID),
  );
  const body = result.blocks[0]?.block.body;
  const raw = (await core.validateWithMermaidJS(text)).ok;
  // No block means the pipeline validated nothing, so nothing was trusted.
  const extracted =
    body === undefined || body === text
      ? raw
      : (await core.validateWithMermaidJS(body)).ok;

  if (pipeline && body !== undefined && !extracted) {
    mark('falseAccepts', fixture);
  }
  if (!pipeline && raw) mark('falseRejects', fixture);
  if (typeof fixture.recorded === 'boolean' && raw !== fixture.recorded) {
    mark('drift', fixture);
  }
}

if (process.stderr.isTTY) process.stderr.write('\r\x1b[K');

const sorted = (obj) =>
  Object.fromEntries(
    Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)),
  );
const report = {
  corpus: fixturesDir
    ? { fixtures: corpus.length }
    : { repo: CORPUS_REPO, commit: CORPUS_COMMIT, fixtures: corpus.length },
  ...Object.fromEntries(
    METRICS.map(([metric]) => [
      metric,
      { total: total(counts[metric]), byType: sorted(counts[metric]) },
    ]),
  ),
};

console.log(
  `corpus: ${corpus.length} fixtures, ${Object.keys(fixturesByType).length} diagram types`,
);
for (const [metric, label] of METRICS) {
  console.log(`\n${label}: ${report[metric].total}`);
  for (const [type, n] of Object.entries(report[metric].byType)) {
    console.log(`  ${type}: ${n} of ${fixturesByType[type]}`);
  }
}

if (list) {
  for (const [metric, label] of METRICS) {
    console.log(`\n# ${label}`);
    for (const { name, text } of counted[metric]) {
      console.log(`${name}\t${JSON.stringify(text)}`);
    }
  }
}

if (jsonOut) {
  const names = Object.fromEntries(
    METRICS.map(([metric]) => [metric, counted[metric].map((f) => f.name)]),
  );
  writeFileSync(
    jsonOut,
    `${JSON.stringify({ ...report, fixtures: names }, null, 2)}\n`,
  );
  console.log(`\ncounts and fixture names written to ${jsonOut}`);
}

// ---------------------------------------------------------------------------
// Baseline.
// ---------------------------------------------------------------------------

if (updateBaseline) {
  writeFileSync(BASELINE, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nbaseline written to ${BASELINE}`);
  process.exit(0);
}

if (!existsSync(BASELINE)) {
  console.error(`\n${BASELINE} not found; run with --update-baseline.`);
  process.exit(2);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = [];
const fallen = [];
for (const [metric] of METRICS) {
  const now = { total: report[metric].total, ...report[metric].byType };
  const then = {
    total: baseline[metric]?.total ?? 0,
    ...baseline[metric]?.byType,
  };
  for (const key of new Set([...Object.keys(now), ...Object.keys(then)])) {
    const [a, b] = [then[key] ?? 0, now[key] ?? 0];
    if (a === b) continue;
    (b > a ? risen : fallen).push(`  ${metric} ${key}: ${a} -> ${b}`);
  }
}

console.log('');
if (baseline.corpus?.fixtures !== corpus.length) {
  console.log(
    `note: the baseline was taken on ${baseline.corpus?.fixtures} fixtures, this run on ${corpus.length}.`,
  );
}
if (fallen.length) {
  console.log(
    `below the baseline (run \`pnpm probe:corpus --update-baseline\` to record it):\n${fallen.join('\n')}`,
  );
}
if (risen.length) {
  console.log(`above the baseline:\n${risen.join('\n')}`);
  process.exitCode = 1;
} else if (!fallen.length) {
  console.log('matches the baseline.');
}
