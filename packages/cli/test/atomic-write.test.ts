import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileAtomic } from '../src/atomic-write.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-atomic-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('writeFileAtomic', () => {
  it('replaces the contents of an existing file', () => {
    const file = join(dir, 'doc.md');
    writeFileSync(file, 'old', 'utf8');
    writeFileAtomic(file, 'new');
    expect(readFileSync(file, 'utf8')).toBe('new');
  });

  it('creates a file that does not exist yet', () => {
    const file = join(dir, 'fresh.mmd');
    writeFileAtomic(file, 'graph TD\n');
    expect(readFileSync(file, 'utf8')).toBe('graph TD\n');
  });

  it('leaves no temporary file behind', () => {
    const file = join(dir, 'doc.md');
    writeFileSync(file, 'old', 'utf8');
    writeFileAtomic(file, 'new');
    expect(readdirSync(dir)).toEqual(['doc.md']);
  });

  it('leaves the original intact and cleans up when the write fails', () => {
    // A directory where the file should be: the rename cannot replace it.
    const target = join(dir, 'taken');
    writeFileSync(join(dir, 'keep.md'), 'keep', 'utf8');
    mkdirSync(target);
    writeFileSync(join(target, 'inner'), 'x', 'utf8');
    expect(() => writeFileAtomic(target, 'new')).toThrow();
    expect(readdirSync(dir).sort()).toEqual(['keep.md', 'taken']);
    expect(readFileSync(join(target, 'inner'), 'utf8')).toBe('x');
  });

  it.skipIf(process.platform === 'win32')('keeps the file mode', () => {
    const file = join(dir, 'script.mmd');
    writeFileSync(file, 'old', 'utf8');
    chmodSync(file, 0o640);
    writeFileAtomic(file, 'new');
    expect(statSync(file).mode & 0o777).toBe(0o640);
  });

  it.skipIf(process.platform === 'win32')(
    'keeps a private file private',
    () => {
      const file = join(dir, 'private.md');
      writeFileSync(file, 'old', 'utf8');
      chmodSync(file, 0o600);
      writeFileAtomic(file, 'new');
      expect(statSync(file).mode & 0o777).toBe(0o600);
    },
  );

  it.skipIf(process.platform === 'win32')(
    'writes through a symlink rather than replacing it',
    () => {
      const real = join(dir, 'real.md');
      const link = join(dir, 'link.md');
      writeFileSync(real, 'old', 'utf8');
      symlinkSync(real, link);
      writeFileAtomic(link, 'new');
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readFileSync(real, 'utf8')).toBe('new');
    },
  );
});
