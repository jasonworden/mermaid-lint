import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// This package is @mermaid-lint/cli under a short name, so all there is to
// check is that running it is running the CLI. scripts/pm-integration installs
// the packed package on its own with npm, pnpm and Yarn.
const ROOT = resolve(import.meta.dirname, '../../..');
const CLI = resolve(ROOT, 'packages/cli/dist/cli.js');
const pkg = JSON.parse(
  readFileSync(resolve(ROOT, 'packages/mermaid-lint/package.json'), 'utf8'),
);
const SHORT = resolve(
  ROOT,
  'packages/mermaid-lint',
  pkg.bin['mermaid-lint'] as string,
);

function run(bin: string, args: string[], input: string) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [bin, ...args],
    { encoding: 'utf8', input },
  );
  return { status, stdout, stderr };
}

describe('the mermaid-lint package', () => {
  it.each([
    ['a clean diagram', 0, ['-'], 'flowchart LR\n    A --> B\n'],
    ['a syntax error', 1, ['-'], 'flowchart LR\n    A[ --> B\n'],
    ['a subcommand', 0, ['fmt', '-'], 'flowchart LR\nA --> B\n'],
    ['an unknown flag', 2, ['--no-such-flag'], ''],
    ['--help', 0, ['--help'], ''],
  ])('does what the CLI does with %s', (_, status, args, input) => {
    const result = run(SHORT, args, input);
    expect(result.status, result.stderr).toBe(status);
    expect(result.stdout + result.stderr).not.toBe('');
    expect(result).toEqual(run(CLI, args, input));
  });
});
