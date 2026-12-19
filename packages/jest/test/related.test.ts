import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from '@jest/globals';

// A failing block's message carries each related location as (line N: ...),
// N the document line. The block has to fail to show it, so the suite runs in
// a Jest of its own, against the built package (needs `pnpm -r build`).
const JEST = fileURLToPath(
  new URL('../node_modules/jest/bin/jest.js', import.meta.url),
);
const ENTRY = new URL('../dist/index.js', import.meta.url).href;

describe('a failing block with a related location', () => {
  test('writes it into the failure message', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-jest-related-'));
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ jest: { testMatch: ['**/*.test.mjs'], transform: {} } }),
    );
    writeFileSync(
      join(dir, 'doc.md'),
      '# T\n\n```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n',
    );
    writeFileSync(
      join(dir, 'related.test.mjs'),
      `import { defineMermaidTests } from ${JSON.stringify(ENTRY)};
defineMermaidTests({
  paths: [${JSON.stringify(join(dir, 'doc.md'))}],
  strict: true,
  rules: { 'no-experimental': 'off', 'require-acc-title': 'off' },
});
`,
    );
    const run = spawnSync(process.execPath, [JEST, '--rootDir', dir], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_OPTIONS: '--experimental-vm-modules',
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    });
    expect(run.status).toBe(1);
    expect(`${run.stdout}${run.stderr}`).toContain(
      'mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `set A` repeats an earlier one. Each copy is drawn, and the last size counts; declare each once. (line 5: First declared here: `set A`.)',
    );
  }, 60_000);
});
