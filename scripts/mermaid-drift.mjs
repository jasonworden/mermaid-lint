#!/usr/bin/env node
// Checks a mermaid release against the parity fixtures, to catch a new minor
// or patch that changes a verdict before a project running it with
// `"mermaid": "project"` does. The release must be a mermaid 13, the only
// major core validates with.
//
// Loads the mermaid installed in <dir> as a project source and runs
// validateWithMermaidJS on every fixture: those under valid/ must parse and
// those under invalid/ must not, as on the mermaid core bundles. Each
// mismatch prints one line:
//
//   drift: <file> expected <valid|invalid>, got <valid|invalid>
//
// Run `pnpm -r build` first; the script imports @mermaid-lint/core's dist.
// The weekly mermaid-drift workflow runs it on the latest mermaid@^13:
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
try {
  ({ version } = await loadMermaid(source));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
}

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
    checked++;
    if (got !== expected) {
      drifted++;
      console.log(
        `drift: ${expected}/${file} expected ${expected}, got ${got}`,
      );
    }
  }
}

console.log(
  `mermaid ${version}: ${checked} fixtures checked, ${drifted} drifted`,
);
process.exit(drifted > 0 ? 1 : 0);
