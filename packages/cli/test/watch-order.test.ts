import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUNDLED, resolveRules } from '@mermaid-lint/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The order the watch takes its first steps in, recorded through the two
// calls that matter: opening a directory watcher and reading a file to lint.
const calls: string[] = [];

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    watch: ((...args: Parameters<typeof fs.watch>) => {
      calls.push('watch');
      return fs.watch(...args);
    }) as typeof fs.watch,
    readFileSync: ((...args: Parameters<typeof fs.readFileSync>) => {
      if (String(args[0]).endsWith('a.md')) calls.push('read');
      return fs.readFileSync(...args);
    }) as typeof fs.readFileSync,
  };
});

const { runWatch } = await import('../src/watch.js');

afterEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
});

describe('runWatch start-up order', () => {
  // A watcher opened after the first lint misses every save made during it,
  // and one opened after the "watching" line misses a save made in answer to
  // that line: inotify does not replay events from before a watch exists.
  it('watches before the first lint and before saying it is watching', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-watch-order-'));
    const file = join(dir, 'a.md');
    writeFileSync(file, '```mermaid\nflowchart LR\n  A --> B\n```\n');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      if (String(chunk).includes('watching ')) calls.push('watching');
      return true;
    });

    const exit = runWatch({
      files: [file],
      rules: resolveRules(),
      fences: ['backtick', 'tilde'],
      engine: { mermaid: BUNDLED, render: false },
      strict: false,
      quiet: false,
    });
    await vi.waitFor(() => expect(calls).toContain('watching'));
    process.emit('SIGTERM');
    expect(await exit).toBe(0);

    expect(calls).toEqual(['watch', 'read', 'watching']);
  });
});
