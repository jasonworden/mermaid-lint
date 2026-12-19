import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// A failing block's message carries each related location as (line N: ...),
// N the document line. The block has to fail to show it, so the suite runs in
// a Vitest of its own, against the built package (needs `pnpm -r build`).
const VITEST = resolve(
  import.meta.dirname,
  '../node_modules/vitest/vitest.mjs',
);
const ENTRY = pathToFileURL(resolve(import.meta.dirname, '../dist/index.js'));

describe('a failing block with a related location', () => {
  it('writes it into the failure message', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-vitest-related-'));
    writeFileSync(join(dir, 'package.json'), '{}');
    writeFileSync(
      join(dir, 'doc.md'),
      '# T\n\n```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n',
    );
    writeFileSync(
      join(dir, 'related.test.mjs'),
      `import { defineMermaidTests } from ${JSON.stringify(ENTRY.href)};
defineMermaidTests({
  paths: [${JSON.stringify(join(dir, 'doc.md'))}],
  strict: true,
  rules: { 'no-experimental': 'off', 'require-acc-title': 'off' },
});
`,
    );
    const run = spawnSync(process.execPath, [VITEST, 'run', '--root', dir], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', CI: '' },
    });
    expect(run.status).toBe(1);
    expect(`${run.stdout}${run.stderr}`).toContain(
      'mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `set A` repeats an earlier one. Each copy is drawn, and the last size counts; declare each once. (line 5: First declared here: `set A`.)',
    );
  }, 60_000);
});
