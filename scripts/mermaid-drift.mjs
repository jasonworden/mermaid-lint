#!/usr/bin/env node
// Checks a mermaid release against the parity fixtures, to catch a new minor
// or patch that changes a verdict before a project running it with
// `"mermaid": "project"` does. Works for either supported major: 13, the
// default, and 12, the legacy pipeline.
//
// Loads the mermaid installed in <dir> as a project source and runs
// validateWithMermaidJS on every fixture: those under valid/ must parse, those
// under invalid/ must not. The fixtures record mermaid 12's verdicts; for a
// mermaid 13, the invalid/ fixtures listed in the fixtures' mermaid-13.json
// must parse instead. Each mismatch prints one line:
//
//   drift: <file> expected <valid|invalid>, got <valid|invalid>
//
// Run `pnpm -r build` first; the script imports @mermaid-lint/core's dist.
// The weekly mermaid-drift workflow runs it on the latest mermaid@^13 and
// mermaid@^12:
//   npm install --prefix /tmp/drift mermaid@^13
//   node scripts/mermaid-drift.mjs /tmp/drift
//
// Exits 1 on any drift, 2 if mermaid can't be loaded from <dir>, else 0.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist/index.js');
const FIXTURES = join(ROOT, 'packages/core/test/fixtures/parity');

const dir = process.argv[2];
if (!dir || process.argv.length > 3) {
  console.error('usage: node scripts/mermaid-drift.mjs <dir>');
  process.exit(2);
}
if (!existsSync(CORE_DIST)) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}

const { loadMermaid, mermaidSource, validateWithMermaidJS } = await import(
  pathToFileURL(CORE_DIST).href
);

const source = mermaidSource('project', dir);
let version;
let major;
try {
  ({ version, major } = await loadMermaid(source));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

// What mermaid 13 accepts among the fixtures mermaid 12 rejects.
const accepts13 = new Set(
  major === 13
    ? JSON.parse(readFileSync(join(FIXTURES, 'mermaid-13.json'), 'utf8'))
        .acceptsInvalid
    : [],
);

let checked = 0;
let drifted = 0;
for (const expected of ['valid', 'invalid']) {
  const sub = join(FIXTURES, expected);
  const files = readdirSync(sub)
    .filter((f) => f.endsWith('.mmd'))
    .sort();
  for (const file of files) {
    const body = readFileSync(join(sub, file), 'utf8').trim();
    const result = await validateWithMermaidJS(body, { mermaid: source });
    const got = result.ok ? 'valid' : 'invalid';
    const want =
      expected === 'invalid' && accepts13.has(file) ? 'valid' : expected;
    checked++;
    if (got !== want) {
      drifted++;
      console.log(`drift: ${expected}/${file} expected ${want}, got ${got}`);
    }
  }
}

console.log(
  `mermaid ${version}: ${checked} fixtures checked, ${drifted} drifted`,
);
process.exit(drifted > 0 ? 1 : 0);
