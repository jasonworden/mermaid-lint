import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';

const SETUP = pathToFileURL(join(import.meta.dirname, 'test-tmp.mjs')).href;

test('the tests of a run share a temp folder of their own', () => {
  expect(basename(tmpdir())).toMatch(/^mermaid-lint-run-/);
});

test('the folder goes when the run ends, with all that is in it', () => {
  const outer = mkdtempSync(join(tmpdir(), 'mermaid-lint-test-tmp-'));
  const script = `
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { join } from 'node:path';
    import setup from ${JSON.stringify(SETUP)};
    setup();
    mkdirSync(join(tmpdir(), 'a'));
    writeFileSync(join(tmpdir(), 'a', 'b.md'), '');
    console.log(tmpdir());
    process.exit(3);
  `;
  const run = spawnSync(
    process.execPath,
    ['--input-type=module', '--eval', script],
    {
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: outer, TEMP: outer, TMP: outer },
    },
  );
  expect(run.status, run.stderr).toBe(3);
  const dir = run.stdout.trim();
  expect(basename(dir)).toMatch(/^mermaid-lint-run-/);
  expect(existsSync(dir)).toBe(false);
  expect(readdirSync(outer)).toEqual([]);
});
