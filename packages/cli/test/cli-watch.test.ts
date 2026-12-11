import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BIN } from './cli-helpers.js';

const VALID = '```mermaid\nflowchart LR\n  A --> B\n```\n';
const BROKEN = '```mermaid\nflowchart LR\n  A -->|broken B\n```\n';

/** A running `mermaid-lint --watch`, with everything it has printed so far. */
interface Watcher {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  /** Resolve once stderr has printed `count` reports in all. */
  reports: (count: number) => Promise<void>;
}

const running: ChildProcess[] = [];
afterEach(() => {
  for (const child of running.splice(0)) child.kill('SIGKILL');
});

function startWatch(args: string[], cwd: string): Watcher {
  const child = spawn(process.execPath, [BIN, '--watch', ...args], { cwd });
  running.push(child);
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    out += d;
  });
  child.stderr.setEncoding('utf8').on('data', (d: string) => {
    err += d;
  });
  const reports = (count: number) =>
    new Promise<void>((resolveReady, reject) => {
      const timer = setInterval(() => {
        if ((err.match(/^watching /gm) ?? []).length >= count) {
          clearInterval(timer);
          resolveReady();
        } else if (child.exitCode !== null) {
          clearInterval(timer);
          reject(new Error(`exited ${child.exitCode}: ${err}`));
        }
      }, 25);
    });
  return { child, stdout: () => out, stderr: () => err, reports };
}

describe('mermaid-lint --watch', () => {
  it('lints once, then re-lints a file when it changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-watch-'));
    writeFileSync(join(dir, 'a.md'), VALID);
    writeFileSync(join(dir, 'b.mmd'), 'flowchart LR\n  X --> Y\n');
    const w = startWatch(['a.md', 'b.mmd'], dir);

    await w.reports(1);
    expect(w.stderr()).toContain('checked 2 diagrams in 2 files — all valid');
    expect(w.stderr()).toContain('watching 2 files for changes');
    expect(w.stdout()).toBe('');

    writeFileSync(join(dir, 'a.md'), BROKEN);
    await w.reports(2);
    expect(w.stderr()).toContain('after a change to a.md — 1 failure');
    expect(w.stdout()).toMatch(/^a\.md:3:\d+: parse error: /m);

    // The report is the whole set's current state: fixing the file takes
    // its error out of the next one.
    writeFileSync(join(dir, 'a.md'), VALID);
    await w.reports(3);
    expect(w.stderr()).toMatch(/after a change to a\.md — all valid\n/);
  }, 30_000);

  it('follows a file an editor saves by renaming a new copy over it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-watch-'));
    writeFileSync(join(dir, 'a.md'), VALID);
    const w = startWatch(['a.md'], dir);
    await w.reports(1);

    writeFileSync(join(dir, 'a.md.tmp'), BROKEN);
    renameSync(join(dir, 'a.md.tmp'), join(dir, 'a.md'));
    await w.reports(2);
    expect(w.stderr()).toContain('after a change to a.md — 1 failure');

    // The watch holds the directory, not the replaced file, so it still
    // hears the next save.
    writeFileSync(join(dir, 'a.md'), VALID);
    await w.reports(3);
    expect(w.stderr()).toMatch(/after a change to a\.md — all valid\n/);
  }, 30_000);

  it('does not re-lint for a change to a file it is not watching', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-watch-'));
    writeFileSync(join(dir, 'a.md'), VALID);
    const w = startWatch(['a.md'], dir);
    await w.reports(1);

    writeFileSync(join(dir, 'other.md'), BROKEN);
    writeFileSync(join(dir, 'a.md'), BROKEN);
    await w.reports(2);
    expect(w.stderr()).not.toContain('other.md');
    expect(w.stdout()).not.toContain('other.md');
  }, 30_000);

  // Windows has no SIGINT to send a child: kill() ends it outright.
  it.skipIf(process.platform === 'win32')(
    'exits 0 on Ctrl+C (SIGINT)',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-watch-'));
      writeFileSync(join(dir, 'a.md'), BROKEN);
      const w = startWatch(['a.md'], dir);
      await w.reports(1);
      const exit = new Promise<number | null>((done) =>
        w.child.on('exit', (code) => done(code)),
      );
      w.child.kill('SIGINT');
      expect(await exit).toBe(0);
    },
    30_000,
  );
});
