import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChangedFilesError, discoverFiles } from '../src/discover.js';

describe('discoverFiles', () => {
  it('returns explicit paths that exist', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const file = join(tmp, 'test.md');
    writeFileSync(file, '# test');
    expect(discoverFiles({ paths: [file] })).toContain(file);
  });

  it('filters out non-existent explicit paths', () => {
    expect(discoverFiles({ paths: ['/non/existent/file.md'] })).toHaveLength(0);
  });

  it('discovers all .md files with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'a.md'), '# a');
    writeFileSync(join(tmp, 'b.md'), '# b');
    writeFileSync(join(tmp, 'c.txt'), 'not md');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result).toHaveLength(2);
    expect(result.every((p) => p.endsWith('.md'))).toBe(true);
  });

  it('skips node_modules with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'real.md'), '# real');
    const nm = join(tmp, 'node_modules');
    mkdirSync(nm);
    writeFileSync(join(nm, 'ignored.md'), '# ignored');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.includes('node_modules'))).toBe(false);
  });

  it('skips .git directory with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'real.md'), '# real');
    const gitDir = join(tmp, '.git');
    mkdirSync(gitDir);
    writeFileSync(join(gitDir, 'HEAD.md'), '# git file');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.includes('.git'))).toBe(false);
  });

  it('returns empty array when git ls-files fails (not a git repo)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const result = discoverFiles({ root: tmp });
    expect(result).toEqual([]);
  });

  it('discovers .mmd files with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'diagram.mmd'), 'flowchart LR\n  A-->B');
    writeFileSync(join(tmp, 'doc.md'), '# doc');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.endsWith('.mmd'))).toBe(true);
  });

  it('discovers .mermaid files with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'diagram.mermaid'), 'flowchart LR\n  A-->B');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.endsWith('.mermaid'))).toBe(true);
  });

  it('discovers .mdx files with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'page.mdx'), '# page');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.endsWith('.mdx'))).toBe(true);
  });

  it('discovers .markdown files with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'doc.markdown'), '# doc');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.endsWith('.markdown'))).toBe(true);
  });

  it.each(['.mdoc', '.markdoc'])(
    'discovers Markdoc %s files with all:true',
    (ext) => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(tmp, `page${ext}`);
      writeFileSync(file, '# page');
      expect(discoverFiles({ root: tmp, all: true })).toEqual([file]);
    },
  );

  it('discovers git-tracked Markdoc files by default', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    git(tmp, 'init', '-q');
    writeFileSync(join(tmp, 'a.mdoc'), '# a');
    writeFileSync(join(tmp, 'b.markdoc'), '# b');
    writeFileSync(join(tmp, 'untracked.mdoc'), '# untracked');
    git(tmp, 'add', 'a.mdoc', 'b.markdoc');
    expect(discoverFiles({ root: tmp }).sort()).toEqual([
      'a.mdoc',
      'b.markdoc',
    ]);
  });

  it('accepts .mmd explicit paths', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const file = join(tmp, 'diagram.mmd');
    writeFileSync(file, 'flowchart LR\n  A-->B');
    expect(discoverFiles({ paths: [file] })).toContain(file);
  });

  it('filters out files matching ignore patterns', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'keep.md'), '# keep');
    writeFileSync(join(tmp, 'skip.md'), '# skip');
    mkdirSync(join(tmp, 'dist'));
    writeFileSync(join(tmp, 'dist', 'generated.md'), '# gen');
    const result = discoverFiles({
      root: tmp,
      all: true,
      ignore: ['**/dist/**', '**/skip.md'],
    });
    expect(result.some((p) => p.includes('dist'))).toBe(false);
    expect(result.some((p) => p.includes('skip.md'))).toBe(false);
    expect(result.some((p) => p.includes('keep.md'))).toBe(true);
  });

  it('returns all files when ignore is empty array', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'a.md'), '# a');
    writeFileSync(join(tmp, 'b.md'), '# b');
    const result = discoverFiles({ root: tmp, all: true, ignore: [] });
    expect(result).toHaveLength(2);
  });

  it('keeps explicit paths regardless of extension', () => {
    // Explicit paths are always linted — the whitelist only gates discovery.
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const md = join(tmp, 'doc.md');
    const crv = join(tmp, 'page.crv');
    writeFileSync(md, '# doc');
    writeFileSync(crv, '```mermaid\nflowchart LR\n  A-->B\n```');
    const result = discoverFiles({ paths: [md, crv] });
    expect(result).toContain(md);
    expect(result).toContain(crv);
  });

  it('discovers extra extensions with all:true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'page.crv'), '```mermaid\nflowchart LR\n```');
    writeFileSync(join(tmp, 'doc.md'), '# doc');
    writeFileSync(join(tmp, 'other.txt'), 'nope');
    const result = discoverFiles({ root: tmp, all: true, extensions: ['crv'] });
    expect(result.some((p) => p.endsWith('.crv'))).toBe(true);
    expect(result.some((p) => p.endsWith('.md'))).toBe(true);
    expect(result.some((p) => p.endsWith('.txt'))).toBe(false);
  });

  it('does not discover extra extensions without the extensions option', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'page.crv'), '```mermaid\nflowchart LR\n```');
    const result = discoverFiles({ root: tmp, all: true });
    expect(result.some((p) => p.endsWith('.crv'))).toBe(false);
  });

  it('normalizes extension forms (case and leading dot)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'a.crv'), '```mermaid\nflowchart LR\n```');
    const withDot = discoverFiles({
      root: tmp,
      all: true,
      extensions: ['.CRV'],
    });
    expect(withDot.some((p) => p.endsWith('.crv'))).toBe(true);
    const bare = discoverFiles({ root: tmp, all: true, extensions: ['crv'] });
    expect(bare.some((p) => p.endsWith('.crv'))).toBe(true);
  });

  it('ignore patterns match absolute paths from all:true mode', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    mkdirSync(join(tmp, 'dist'));
    writeFileSync(join(tmp, 'keep.md'), '# keep');
    writeFileSync(join(tmp, 'dist', 'generated.md'), '# gen');
    // dist/** should work even though discoverAll returns absolute paths
    const result = discoverFiles({ root: tmp, all: true, ignore: ['dist/**'] });
    expect(result.some((p) => p.includes('dist'))).toBe(false);
    expect(result.some((p) => p.includes('keep.md'))).toBe(true);
  });
});

/** Run git in `cwd` with a throwaway identity and no signing or hooks. */
function git(cwd: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=mermaid-lint test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, stdio: 'pipe' },
  );
}

/**
 * A repo with one commit holding `a.md`, `b.md`, `docs/c.md` and `notes.txt`,
 * a `base` branch pointing at it, and `feature` checked out.
 */
function makeRepo(): string {
  const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
  git(tmp, 'init', '-q');
  mkdirSync(join(tmp, 'docs'));
  writeFileSync(join(tmp, 'a.md'), '# a');
  writeFileSync(join(tmp, 'b.md'), '# b');
  writeFileSync(join(tmp, 'docs', 'c.md'), '# c');
  writeFileSync(join(tmp, 'notes.txt'), 'notes');
  writeFileSync(join(tmp, '.gitignore'), 'ignored.md\n');
  git(tmp, 'add', '.');
  git(tmp, 'commit', '-q', '--no-verify', '-m', 'init');
  git(tmp, 'branch', 'base');
  git(tmp, 'checkout', '-q', '-b', 'feature');
  return tmp;
}

function commitAll(repo: string, message: string): void {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--no-verify', '-m', message);
}

describe('discoverFiles changedSince', () => {
  it('keeps only files committed on the branch since the ref', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a changed');
    commitAll(repo, 'change a');
    expect(discoverFiles({ root: repo, changedSince: 'base' })).toEqual([
      'a.md',
    ]);
  });

  it('adds staged, unstaged and untracked changes, minus gitignored files', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a staged');
    git(repo, 'add', 'a.md');
    writeFileSync(join(repo, 'b.md'), '# b unstaged');
    writeFileSync(join(repo, 'new.md'), '# untracked');
    writeFileSync(join(repo, 'ignored.md'), '# gitignored');
    expect(discoverFiles({ root: repo, changedSince: 'base' }).sort()).toEqual([
      'a.md',
      'b.md',
      'new.md',
    ]);
  });

  it('diffs from the merge base, so later commits on the ref do not count', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a changed');
    commitAll(repo, 'change a');
    git(repo, 'checkout', '-q', 'base');
    writeFileSync(join(repo, 'b.md'), '# b changed upstream');
    commitAll(repo, 'change b upstream');
    git(repo, 'checkout', '-q', 'feature');
    expect(discoverFiles({ root: repo, changedSince: 'base' })).toEqual([
      'a.md',
    ]);
  });

  it("with 'HEAD' keeps working-tree changes but not committed ones", () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a committed');
    commitAll(repo, 'change a');
    writeFileSync(join(repo, 'b.md'), '# b staged');
    git(repo, 'add', 'b.md');
    writeFileSync(join(repo, 'docs', 'c.md'), '# c unstaged');
    writeFileSync(join(repo, 'new.md'), '# untracked');
    expect(discoverFiles({ root: repo, changedSince: 'HEAD' }).sort()).toEqual([
      'b.md',
      'docs/c.md',
      'new.md',
    ]);
  });

  it('skips deleted files, committed or not', () => {
    const repo = makeRepo();
    rmSync(join(repo, 'a.md'));
    commitAll(repo, 'delete a');
    rmSync(join(repo, 'b.md'));
    writeFileSync(join(repo, 'docs', 'c.md'), '# c changed');
    expect(discoverFiles({ root: repo, changedSince: 'base' })).toEqual([
      'docs/c.md',
    ]);
  });

  it('keeps a renamed file under its new name', () => {
    const repo = makeRepo();
    git(repo, 'mv', 'a.md', 'renamed.md');
    commitAll(repo, 'rename a');
    expect(discoverFiles({ root: repo, changedSince: 'base' })).toEqual([
      'renamed.md',
    ]);
  });

  it('matches git paths when the root is a subdirectory of the repo', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a changed');
    writeFileSync(join(repo, 'docs', 'c.md'), '# c changed');
    writeFileSync(join(repo, 'docs', 'new.md'), '# untracked');
    expect(
      discoverFiles({ root: join(repo, 'docs'), changedSince: 'HEAD' }).sort(),
    ).toEqual(['c.md', 'new.md']);
  });

  it('handles file names git would otherwise quote', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'spaced naïve.md'), '# untracked');
    commitAll(repo, 'add odd name');
    writeFileSync(join(repo, 'spaced naïve.md'), '# changed');
    writeFileSync(join(repo, 'tab\u00e9 new.md'), '# untracked');
    expect(discoverFiles({ root: repo, changedSince: 'HEAD' }).sort()).toEqual([
      'spaced naïve.md',
      'tab\u00e9 new.md',
    ]);
  });

  it('still applies the extension filter and ignore globs', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'notes.txt'), 'changed');
    writeFileSync(join(repo, 'a.md'), '# a changed');
    writeFileSync(join(repo, 'docs', 'c.md'), '# c changed');
    expect(
      discoverFiles({
        root: repo,
        changedSince: 'HEAD',
        ignore: ['docs/**'],
      }),
    ).toEqual(['a.md']);
  });

  it('also filters with all:true discovery', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'b.md'), '# b changed');
    const result = discoverFiles({
      root: repo,
      all: true,
      changedSince: 'HEAD',
    });
    expect(result).toEqual([join(repo, 'b.md')]);
  });

  it('filters explicit paths to the changed ones', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'a.md'), '# a changed');
    expect(
      discoverFiles({
        root: repo,
        paths: [join(repo, 'a.md'), join(repo, 'b.md')],
        changedSince: 'HEAD',
      }),
    ).toEqual([join(repo, 'a.md')]);
  });

  it('returns an empty list when nothing changed', () => {
    const repo = makeRepo();
    expect(discoverFiles({ root: repo, changedSince: 'HEAD' })).toEqual([]);
  });

  it('throws outside a git repository instead of listing everything', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'a.md'), '# a');
    expect(() =>
      discoverFiles({ root: tmp, all: true, changedSince: 'HEAD' }),
    ).toThrow(ChangedFilesError);
    expect(() =>
      discoverFiles({ root: tmp, all: true, changedSince: 'HEAD' }),
    ).toThrow(/not a git repository/);
  });

  it('throws on an unknown ref', () => {
    const repo = makeRepo();
    expect(() => discoverFiles({ root: repo, changedSince: 'nope' })).toThrow(
      /unknown git ref "nope"/,
    );
  });

  it('rejects a ref that git would read as an option', () => {
    const repo = makeRepo();
    expect(() =>
      discoverFiles({ root: repo, changedSince: '--output=x' }),
    ).toThrow(/unknown git ref "--output=x"/);
  });

  it('throws when the ref shares no history with HEAD', () => {
    const repo = makeRepo();
    git(repo, 'checkout', '-q', '--orphan', 'unrelated');
    commitAll(repo, 'unrelated root');
    expect(() => discoverFiles({ root: repo, changedSince: 'base' })).toThrow(
      /no merge base/,
    );
  });
});
