import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

function run(args: string[], cwd: string, input?: string) {
  const { NO_COLOR: _, FORCE_COLOR: __, ...inherited } = process.env;
  return spawnSync(process.execPath, [BIN, 'check', ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...inherited, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
}

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-check-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

function git(cwd: string, ...args: string[]) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, stdio: 'pipe' },
  );
}

/** The one command check names to clear what it found. */
const HINT = 'run mermaid-lint fix to fix what can be fixed and reformat';
const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
/** Valid and formatted. */
const CLEAN_MMD = 'flowchart LR\n    A --> B\n';
const CLEAN_MD = md(CLEAN_MMD);
/** Valid, but fmt would indent the subgraph. */
const MESSY_MMD = 'flowchart TD\nsubgraph S\nA --> B\nend\n';
const MESSY_MD = md(MESSY_MMD);
/** Formatted, but a parse error. */
const BROKEN_MMD = 'flowchart LR\n    A -> B\n';
const BROKEN_MD = md(BROKEN_MMD);
/** A parse error and a layout fmt would change. */
const BOTH_MMD = 'flowchart TD\nsubgraph S\nA -> B\nend\n';
const BOTH_MD = md(BOTH_MMD);

describe('mermaid-lint check', () => {
  describe.each([
    ['.mmd', 'flow.mmd', CLEAN_MMD, MESSY_MMD, BROKEN_MMD, BOTH_MMD],
    ['fenced Markdown', 'doc.md', CLEAN_MD, MESSY_MD, BROKEN_MD, BOTH_MD],
  ])('on %s', (_, name, clean, messy, broken, both) => {
    it('exits 0 when every diagram is valid and formatted', () => {
      const dir = project({ [name]: clean });
      const r = run([name], dir);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain(
        'checked 1 diagram in 1 file — all valid and formatted',
      );
      expect(r.stderr).not.toContain(HINT);
    });

    it('exits 1 on a lint error alone', () => {
      const dir = project({ [name]: broken });
      const r = run([name], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(new RegExp(`^${name}:\\d+:\\d+: parse error:`));
      expect(r.stdout).not.toContain('would reformat');
      expect(r.stderr).toContain('— 1 failure\n');
      expect(r.stderr).toContain(HINT);
    });

    it('exits 1 on a file that would reformat alone, and writes nothing', () => {
      const dir = project({ [name]: messy });
      const r = run([name], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toBe(`${name}: would reformat\n`);
      expect(r.stderr).toContain('— 1 file would be reformatted\n');
      expect(r.stderr).toContain(HINT);
      expect(readFileSync(join(dir, name), 'utf8')).toBe(messy);
    });

    it('runs both checks when lint fails, findings first', () => {
      const dir = project({ [name]: both });
      const r = run([name], dir);
      expect(r.status).toBe(1);
      const lines = r.stdout.trimEnd().split('\n');
      expect(lines[0]).toMatch(new RegExp(`^${name}:\\d+:\\d+: parse error:`));
      expect(lines.at(-1)).toBe(`${name}: would reformat`);
      expect(r.stderr).toContain('— 1 failure, 1 file would be reformatted\n');
    });
  });

  it('agrees with lint and fmt --check run apart', () => {
    const files = {
      'a.md': CLEAN_MD,
      'b.mmd': MESSY_MMD,
      'c.md': BROKEN_MD,
      'd.mmd': BOTH_MMD,
    };
    const dir = project(files);
    const names = Object.keys(files);
    const lint = spawnSync(process.execPath, [BIN, ...names], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    const fmt = spawnSync(process.execPath, [BIN, 'fmt', '--check', ...names], {
      cwd: dir,
      encoding: 'utf8',
    });

    const r = run(names, dir);

    expect(r.status).toBe(1);
    const findings = r.stdout
      .split('\n')
      .filter((l) => l !== '' && !l.endsWith(': would reformat'));
    expect(findings).toEqual(lint.stdout.split('\n').filter((l) => l !== ''));
    const reformat = r.stdout
      .split('\n')
      .filter((l) => l.endsWith(': would reformat'))
      .map((l) => l.slice(0, -': would reformat'.length));
    expect(reformat).toEqual(fmt.stdout.split('\n').filter((l) => l !== ''));
  });

  it('applies the config: fmt.indent to layout, rules and strict to lint', () => {
    const twoSpace = 'flowchart TD\n  subgraph S\n    A --> A\n  end\n';
    const dir = project({
      'f.mmd': twoSpace,
      '.mermaidlintrc.json': JSON.stringify({ fmt: { indent: 2 } }),
    });
    const r = run(['f.mmd'], dir);
    // Laid out at 2, as the config says; the self-loop is only a warning.
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('warning: no-self-loop');

    expect(run(['--strict', 'f.mmd'], dir).status).toBe(1);
    expect(run(['--quiet', 'f.mmd'], dir).stdout).toBe('');
    expect(run(['--no-semantic', 'f.mmd'], dir).stdout).toBe('');
  });

  it('notes a diagram fmt leaves unformatted without failing', () => {
    const off = 'graph TD\nsubgraph S\n   A\nend\n%% mermaid-lint-fmt: off\n';
    const dir = project({ 'off.mmd': off });
    const r = run(['off.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(
      'note: off.mmd:1: left unformatted: formatting is turned off',
    );
    expect(r.stderr).toContain('1 diagram left unformatted');
    expect(run(['--quiet', 'off.mmd'], dir).stderr).not.toContain('note:');
  });

  it('exits 2 when no files are found', () => {
    const dir = project({});
    const r = run(['nothing-*.md'], dir);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no files matched the given paths');
  });

  // chmod cannot make a file unreadable on Windows, or to root.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'exits 2 on a file it cannot read, after checking the rest',
    () => {
      const dir = project({ 'a.mmd': MESSY_MMD, 'locked.mmd': CLEAN_MMD });
      chmodSync(join(dir, 'locked.mmd'), 0o000);
      const r = run(['a.mmd', 'locked.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stdout).toContain('a.mmd: would reformat\n');
      expect(r.stdout).toContain(
        'locked.mmd:0:0: parse error: cannot read file',
      );
    },
  );

  it('accepts --format text', () => {
    const dir = project({ 'a.mmd': CLEAN_MMD });
    expect(run(['--format', 'text', 'a.mmd'], dir).status).toBe(0);
  });

  it.each([['--fix'], ['--check'], ['--indent=2']])(
    'rejects %s as a usage error',
    (flag) => {
      const dir = project({ 'a.mmd': CLEAN_MMD });
      const r = run([flag, 'a.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('is not supported by check');
    },
  );

  it('exits 0 for --changed when only ignored files changed', () => {
    const dir = project({
      'ok.md': CLEAN_MD,
      '.mermaidlintrc.json': JSON.stringify({ ignore: ['vendor.md'] }),
    });
    git(dir, 'init', '-q');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '--no-verify', '-m', 'init');
    // Broken and messy, but ignored by the config.
    writeFileSync(join(dir, 'vendor.md'), BOTH_MD);

    const r = run(['--changed'], dir);

    expect(r.status).toBe(0);
    expect(r.stderr).toBe('no changed files to check\n');
  });

  it('checks only changed files with --changed', () => {
    const dir = project({ 'ok.md': CLEAN_MD, 'old.md': BOTH_MD });
    git(dir, 'init', '-q');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '--no-verify', '-m', 'init');
    writeFileSync(join(dir, 'new.md'), MESSY_MD);

    const r = run(['--changed'], dir);

    expect(r.status).toBe(1);
    expect(r.stdout).toBe('new.md: would reformat\n');
  });

  describe('stdin (-)', () => {
    it.each([
      ['a bare diagram', CLEAN_MMD, MESSY_MMD, BROKEN_MMD],
      ['Markdown', CLEAN_MD, MESSY_MD, BROKEN_MD],
    ])('checks %s as <stdin>', (_, clean, messy, broken) => {
      const dir = project({});
      expect(run(['-'], dir, clean).status).toBe(0);

      const m = run(['-'], dir, messy);
      expect(m.status).toBe(1);
      expect(m.stdout).toBe('<stdin>: would reformat\n');

      const b = run(['-'], dir, broken);
      expect(b.status).toBe(1);
      expect(b.stdout).toMatch(/^<stdin>:\d+:\d+: parse error/);
    });

    it('cannot be combined with paths', () => {
      const dir = project({ 'a.mmd': CLEAN_MMD });
      const r = run(['-', 'a.mmd'], dir, CLEAN_MMD);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('- cannot be combined with paths for check');
    });
  });

  describe('--diff', () => {
    it('prints the diff fmt --diff prints, in place of "would reformat"', () => {
      const dir = project({ 'a.mmd': MESSY_MMD });
      const r = run(['--diff', 'a.mmd'], dir);
      const fmt = spawnSync(process.execPath, [BIN, 'fmt', '--diff', 'a.mmd'], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      });
      expect(r.status).toBe(1);
      expect(r.stdout).toBe(fmt.stdout);
      expect(r.stdout).not.toContain('would reformat');
      expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(MESSY_MMD);
    });

    it('prints the lint findings first, then the diff', () => {
      const dir = project({ 'a.md': BOTH_MD });
      const r = run(['--diff', 'a.md'], dir);
      expect(r.status).toBe(1);
      const parse = r.stdout.indexOf('parse error');
      const diff = r.stdout.indexOf('--- a.md\n+++ a.md\n');
      expect(parse).toBeGreaterThanOrEqual(0);
      expect(diff).toBeGreaterThan(parse);
    });

    it('prints nothing extra for a formatted file', () => {
      const dir = project({ 'a.mmd': CLEAN_MMD });
      const r = run(['--diff', 'a.mmd'], dir);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
    });

    it('diffs stdin as <stdin>', () => {
      const r = run(['--diff', '-'], project({}), MESSY_MMD);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('--- <stdin>\n+++ <stdin>\n');
    });
  });

  // chmod cannot make a file unreadable on Windows, or to root.
  it
    .skipIf(process.platform === 'win32' || process.getuid?.() === 0)
    .each([['text'], ['json'], ['sarif']])(
    'exits 2 on a file it cannot read with --format %s',
    (format) => {
      const dir = project({ 'a.mmd': CLEAN_MMD, 'locked.mmd': CLEAN_MMD });
      chmodSync(join(dir, 'locked.mmd'), 0o000);
      const r = run(['--format', format, 'a.mmd', 'locked.mmd'], dir);
      expect(r.status).toBe(2);
    },
  );

  describe('--format json', () => {
    const json = (args: string[], dir: string, input?: string) => {
      const r = run(['--format', 'json', ...args], dir, input);
      return { ...r, report: JSON.parse(r.stdout) };
    };

    it('is the lint run JSON, plus formatted and reformat', () => {
      const dir = project({ 'a.mmd': MESSY_MMD, 'b.mmd': CLEAN_MMD });
      const lint = spawnSync(
        process.execPath,
        [BIN, '--format', 'json', 'a.mmd', 'b.mmd'],
        { cwd: dir, encoding: 'utf8' },
      );
      const r = json(['a.mmd', 'b.mmd'], dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toBe('');
      const expected = JSON.parse(lint.stdout);
      expected.files[0].formatted = false;
      expected.files[1].formatted = true;
      expected.summary.reformat = 1;
      expect(r.report).toEqual(expected);
    });

    it('exits 0 when every file is valid and formatted', () => {
      const r = json(['a.mmd'], project({ 'a.mmd': CLEAN_MMD }));
      expect(r.status).toBe(0);
      expect(r.report.summary.reformat).toBe(0);
    });

    it('exits 1 on a lint failure alone', () => {
      const r = json(['a.mmd'], project({ 'a.mmd': BROKEN_MMD }));
      expect(r.status).toBe(1);
      expect(r.report.files[0].formatted).toBe(true);
      expect(r.report.summary.errors).toBe(1);
    });

    it('reports stdin as <stdin>', () => {
      const r = json(['-'], project({}), MESSY_MD);
      expect(r.status).toBe(1);
      expect(r.report.files[0]).toMatchObject({
        path: '<stdin>',
        formatted: false,
      });
    });

    it('applies fmt.indent from the config', () => {
      const twoSpace = 'flowchart TD\n  subgraph S\n    A --> B\n  end\n';
      const dir = project({
        'a.mmd': twoSpace,
        '.mermaidlintrc.json': '{ "fmt": { "indent": 2 } }',
      });
      expect(json(['a.mmd'], dir).report.files[0].formatted).toBe(true);
    });

    it('cannot be combined with --diff', () => {
      const r = run(
        ['--format', 'json', '--diff', 'a.mmd'],
        project({ 'a.mmd': MESSY_MMD }),
      );
      expect(r.status).toBe(2);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain(
        '--diff cannot be combined with --format json',
      );
    });

    it('reports an empty, parseable result when nothing changed', () => {
      const dir = project({ 'a.mmd': CLEAN_MMD });
      git(dir, 'init', '-q');
      git(dir, 'add', '.');
      git(dir, 'commit', '-q', '--no-verify', '-m', 'init');
      const r = json(['--changed'], dir);
      expect(r.status).toBe(0);
      expect(r.report.files).toEqual([]);
      expect(r.report.summary.reformat).toBe(0);
    });
  });
  describe('--cache', () => {
    const CACHE = '.mermaidlintcache';
    /** Rewrite every stored message, so a replayed lint is recognizable. */
    function poison(dir: string): void {
      const path = join(dir, CACHE);
      const data = JSON.parse(readFileSync(path, 'utf8'));
      for (const entry of Object.values(data.files) as Array<{
        blocks: Array<{ diagnostics: Array<{ message: string }> }>;
      }>) {
        for (const block of entry.blocks) {
          for (const d of block.diagnostics) d.message = 'FROM-THE-CACHE';
        }
      }
      writeFileSync(path, JSON.stringify(data));
    }

    it('writes the cache, and replays the lint for unchanged files', () => {
      const dir = project({ 'a.mmd': BROKEN_MMD });
      const first = run(['--cache', 'a.mmd'], dir);
      expect(existsSync(join(dir, CACHE))).toBe(true);
      poison(dir);
      const second = run(['--cache', 'a.mmd'], dir);
      expect(second.status).toBe(first.status);
      expect(second.stdout).toContain('FROM-THE-CACHE');
    });

    it('shares the lint run cache', () => {
      const dir = project({ 'a.mmd': BROKEN_MMD });
      spawnSync(process.execPath, [BIN, '--cache', 'a.mmd'], { cwd: dir });
      poison(dir);
      expect(run(['--cache', 'a.mmd'], dir).stdout).toContain('FROM-THE-CACHE');
    });

    it('prints the same output with and without the cache', () => {
      const dir = project({ 'a.md': BOTH_MD, 'b.mmd': CLEAN_MMD });
      const plain = run(['a.md', 'b.mmd'], dir);
      run(['--cache', 'a.md', 'b.mmd'], dir);
      const cached = run(['--cache', 'a.md', 'b.mmd'], dir);
      expect(cached.status).toBe(plain.status);
      expect(cached.stdout).toBe(plain.stdout);
    });

    it('re-lints a file whose contents changed', () => {
      const dir = project({ 'a.mmd': BROKEN_MMD });
      run(['--cache', 'a.mmd'], dir);
      poison(dir);
      writeFileSync(join(dir, 'a.mmd'), CLEAN_MMD);
      const r = run(['--cache', 'a.mmd'], dir);
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
    });

    it('never caches the layout check: an fmt.indent change shows on a hit', () => {
      const twoSpace = 'flowchart TD\n  subgraph S\n    A --> B\n  end\n';
      const dir = project({
        'a.mmd': twoSpace,
        '.mermaidlintrc.json': '{ "fmt": { "indent": 2 } }',
      });
      expect(run(['--cache', 'a.mmd'], dir).status).toBe(0);
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        '{ "fmt": { "indent": 4 } }',
      );
      const r = run(['--cache', 'a.mmd'], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('a.mmd: would reformat');
    });

    it('caches the lint in JSON and SARIF mode too, keeping stderr silent', () => {
      const dir = project({ 'a.mmd': BROKEN_MMD });
      run(['--cache', 'a.mmd'], dir);
      poison(dir);
      for (const format of ['json', 'sarif']) {
        const r = run(['--cache', '--format', format, 'a.mmd'], dir);
        expect(r.stderr).toBe('');
        expect(r.stdout).toContain('FROM-THE-CACHE');
      }
    });

    it('never caches stdin', () => {
      const dir = project({});
      run(['--cache', '-'], dir, BROKEN_MMD);
      expect(existsSync(join(dir, CACHE))).toBe(false);
    });

    it('honors --cache-location', () => {
      const dir = project({ 'a.mmd': CLEAN_MMD });
      run(['--cache', '--cache-location', 'here.cache', 'a.mmd'], dir);
      expect(existsSync(join(dir, 'here.cache'))).toBe(true);
      expect(existsSync(join(dir, CACHE))).toBe(false);
    });
  });
});
