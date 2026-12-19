import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeMermaidProject } from '../../core/test/helpers/mermaid-project.js';
import { run, runWithStdin } from './cli-helpers.js';

// The CLI suite is split across cli*.test.ts files by topic so vitest can run
// them in parallel: each test spawns the CLI, and tests within one file run
// one after another.

describe('mermaid-lint CLI', () => {
  describe('--cache', () => {
    // One file of each kind the formatters handle differently: a fixable
    // parse error (message, raw, suggestion, fixable), an error-severity rule,
    // a warn-severity rule, a valid .mmd, and a second diagram type so the
    // type distribution prints.
    function cacheProject(): string {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-cache-'));
      mkdirSync(join(dir, 'docs'));
      writeFileSync(
        join(dir, 'docs', 'mixed.md'),
        [
          '# Mixed',
          '',
          '```mermaid',
          'sequenceDiagram',
          '  Alice->>Bob hello there',
          '```',
          '',
          '```mermaid',
          'flowchart LR',
          '  A[Start] --> B',
          '  A[Begin] --> C',
          '```',
          '',
          '```mermaid',
          'graph LR',
          '  A-->B',
          '```',
          '',
        ].join('\n'),
      );
      writeFileSync(join(dir, 'ok.mmd'), 'flowchart LR\n  A --> B\n');
      return dir;
    }

    const FILES = ['docs/mixed.md', 'ok.mmd'];
    const CACHE = '.mermaidlintcache';

    /** Rewrite every stored diagnostic message, so a replay is recognizable. */
    function poisonCache(location: string): void {
      const data = JSON.parse(readFileSync(location, 'utf8'));
      for (const entry of Object.values(data.files) as Array<{
        blocks: Array<{ diagnostics: Array<{ message: string }> }>;
      }>) {
        for (const block of entry.blocks) {
          for (const d of block.diagnostics) d.message = 'FROM-THE-CACHE';
        }
      }
      writeFileSync(location, JSON.stringify(data));
    }

    const outcome = (r: ReturnType<typeof run>) => ({
      status: r.status,
      stdout: r.stdout,
      stderr: r.stderr,
    });

    for (const flags of [
      [],
      ['--quiet'],
      ['--strict'],
      ['--quiet', '--strict'],
      ['--format', 'json'],
      ['--format', 'json', '--strict'],
      ['--format', 'sarif'],
      ['--format', 'sarif', '--strict'],
    ]) {
      it(`output is byte-identical with and without the cache: ${flags.join(' ') || '(defaults)'}`, () => {
        const dir = cacheProject();
        const env = { FORCE_COLOR: '1' };
        const uncached = run([...flags, ...FILES], dir, env);
        const cold = run(['--cache', ...flags, ...FILES], dir, env);
        expect(existsSync(join(dir, CACHE))).toBe(true);
        const warm = run(['--cache', ...flags, ...FILES], dir, env);
        expect(uncached.status).toBe(1);
        expect(outcome(cold)).toEqual(outcome(uncached));
        expect(outcome(warm)).toEqual(outcome(uncached));
      });
    }

    it('replays stored diagnostics for unchanged files', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      const r = run(['--cache', ...FILES], dir);
      expect(r.stdout).toContain('FROM-THE-CACHE');
    });

    it('does not read or write a cache without --cache', () => {
      const dir = cacheProject();
      run(FILES, dir);
      expect(existsSync(join(dir, CACHE))).toBe(false);
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      expect(run(FILES, dir).stdout).not.toContain('FROM-THE-CACHE');
    });

    it('re-lints a file whose contents changed', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      writeFileSync(join(dir, 'ok.mmd'), 'flowchart LR\n  A -->|broken\n');
      const r = run(['--cache', 'ok.mmd'], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('ok.mmd');
      expect(r.stdout).toContain('parse error:');
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
    });

    it('invalidates the cache when the config changes', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ rules: { 'prefer-flowchart': 'off' } }),
      );
      const r = run(['--cache', ...FILES], dir);
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
      expect(r.stdout).not.toContain('prefer-flowchart');
    });

    // `frontmatter-must-be-first` is off by default on mermaid 13 and runs
    // there only when the config names it, even at its default severity
    // (`error`). So `{}` and `{ rules: { 'frontmatter-must-be-first':
    // 'error' } }` resolve to maps with equal entries that lint differently:
    // the key has to see which rules the config named.
    it('invalidates the cache when a rule that is off by default on mermaid 13 is turned on, then off', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-cache-'));
      writeFileSync(
        join(dir, 'late.mmd'),
        '%% a comment above the frontmatter\n---\ntitle: Late\n---\nflowchart LR\n  A --> B\n',
      );
      const rc = join(dir, '.mermaidlintrc.json');
      const lint = () => run(['--cache', 'late.mmd'], dir);

      writeFileSync(rc, JSON.stringify({}));
      const off = lint();
      expect(off.status).toBe(0);
      expect(off.stdout).not.toContain('frontmatter-must-be-first');

      writeFileSync(
        rc,
        JSON.stringify({ rules: { 'frontmatter-must-be-first': 'error' } }),
      );
      const on = lint();
      expect(on.status).toBe(1);
      expect(on.stdout).toContain('frontmatter-must-be-first');

      writeFileSync(rc, JSON.stringify({}));
      const offAgain = lint();
      expect(offAgain.status).toBe(0);
      expect(offAgain.stdout).not.toContain('frontmatter-must-be-first');
    });

    it("invalidates the cache when one mermaid warning code's severity changes", () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-cache-'));
      writeFileSync(
        join(dir, 'style.mmd'),
        'flowchart LR\n  accTitle: T\n  A --> B\n  style ghost fill:#cfc\n',
      );
      const rc = join(dir, '.mermaidlintrc.json');
      const lint = () => run(['--cache', 'style.mmd'], dir);

      writeFileSync(rc, JSON.stringify({}));
      expect(lint().stdout).toContain('warning: mermaid/STYLE_UNKNOWN_NODE');
      writeFileSync(
        rc,
        JSON.stringify({ rules: { 'mermaid/STYLE_UNKNOWN_NODE': 'error' } }),
      );
      const error = lint();
      expect(error.status).toBe(1);
      expect(error.stdout).toContain('error: mermaid/STYLE_UNKNOWN_NODE');
      writeFileSync(
        rc,
        JSON.stringify({ rules: { 'mermaid/STYLE_UNKNOWN_NODE': 'off' } }),
      );
      expect(lint().stdout).not.toContain('STYLE_UNKNOWN_NODE');
    });

    it('invalidates the cache when a result-changing flag changes', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      const r = run(['--cache', '--no-semantic', ...FILES], dir);
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
      expect(r.stdout).not.toContain('duplicate-ids');
    });

    it('invalidates the cache when the stored version key differs', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      const data = JSON.parse(readFileSync(join(dir, CACHE), 'utf8'));
      data.key = 'written-by-another-version';
      writeFileSync(join(dir, CACHE), JSON.stringify(data));
      const r = run(['--cache', ...FILES], dir);
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
    });

    it('ignores and rewrites a corrupt cache file', () => {
      const dir = cacheProject();
      writeFileSync(join(dir, CACHE), '{this is not json');
      const uncached = run(FILES, dir);
      const r = run(['--cache', ...FILES], dir);
      expect(outcome(r)).toEqual(outcome(uncached));
      expect(() =>
        JSON.parse(readFileSync(join(dir, CACHE), 'utf8')),
      ).not.toThrow();
    });

    it('--fix neither reads nor writes the cache', () => {
      const dir = cacheProject();
      run(['--cache', ...FILES], dir);
      poisonCache(join(dir, CACHE));
      const before = readFileSync(join(dir, CACHE), 'utf8');
      const r = run(['--cache', '--fix', ...FILES], dir);
      expect(r.stdout).not.toContain('FROM-THE-CACHE');
      expect(readFileSync(join(dir, CACHE), 'utf8')).toBe(before);
    });

    it('stdin input bypasses the cache', () => {
      const dir = cacheProject();
      const r = runWithStdin(
        ['--cache', '-'],
        dir,
        '```mermaid\nflowchart LR\n  A --> B\n```\n',
      );
      expect(r.status).toBe(0);
      expect(existsSync(join(dir, CACHE))).toBe(false);
    });

    it('--cache-location writes the cache where it is told', () => {
      const dir = cacheProject();
      mkdirSync(join(dir, 'tmp'));
      run(['--cache', '--cache-location', 'tmp/lint.cache', ...FILES], dir);
      expect(existsSync(join(dir, CACHE))).toBe(false);
      expect(existsSync(join(dir, 'tmp', 'lint.cache'))).toBe(true);
      // The `=` form too, and the stored cache is what a later run reads.
      poisonCache(join(dir, 'tmp', 'lint.cache'));
      const r = run(
        ['--cache', '--cache-location=tmp/lint.cache', ...FILES],
        dir,
      );
      expect(r.stdout).toContain('FROM-THE-CACHE');
    });

    it('exits 2 when --cache-location has no argument', () => {
      const dir = cacheProject();
      const r = run(['--cache', '--cache-location'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--cache-location requires');
    });

    it('warns, without failing the run, when the cache cannot be written', () => {
      const dir = cacheProject();
      const uncached = run(FILES, dir);
      // The parent directory does not exist.
      const r = run(
        ['--cache', '--cache-location', 'missing/x', ...FILES],
        dir,
      );
      expect(r.status).toBe(uncached.status);
      expect(r.stdout).toBe(uncached.stdout);
      expect(r.stderr).toContain('warning: cannot write cache');
    });

    // A stale file-scope directive (a document-level finding) and two
    // warn-severity rules, so the rollup prints and every count it reads has
    // to survive the cache.
    function documentFindingsProject(): string {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-cache-'));
      writeFileSync(
        join(dir, 'doc.md'),
        [
          '<!-- mermaid-lint-disable-file duplicate-ids: stale -->',
          '',
          '```mermaid',
          'flowchart LR',
          '  A --> A',
          '```',
          '',
          '```mermaid',
          'graph LR',
          '  B --> C',
          '```',
          '',
        ].join('\n'),
      );
      return dir;
    }

    for (const flags of [[], ['--format', 'json'], ['--format', 'sarif']]) {
      it(`replays document-level findings and the rollup: ${flags.join(' ') || '(defaults)'}`, () => {
        const dir = documentFindingsProject();
        const uncached = run([...flags, 'doc.md'], dir);
        const cold = run(['--cache', ...flags, 'doc.md'], dir);
        const warm = run(['--cache', ...flags, 'doc.md'], dir);
        expect(uncached.stdout).toContain('suppression-unused');
        if (flags.length === 0) {
          expect(uncached.stderr).toContain('most common:');
        }
        expect(outcome(cold)).toEqual(outcome(uncached));
        expect(outcome(warm)).toEqual(outcome(uncached));
      });
    }

    it('stores document-level findings in the cache entry', () => {
      const dir = documentFindingsProject();
      run(['--cache', 'doc.md'], dir);
      const data = JSON.parse(readFileSync(join(dir, CACHE), 'utf8'));
      expect(data.files['doc.md'].document).toEqual([
        expect.objectContaining({ ruleId: 'suppression-unused', line: 1 }),
      ]);
    });

    it('documents --cache and --cache-location in --help', () => {
      const r = run(['--help'], '.');
      expect(r.stdout).toContain('--cache ');
      expect(r.stdout).toContain('--cache-location <path>');
    });
    it('does not replay results across a project mermaid version change', async () => {
      const dir = await makeMermaidProject({ version: '12.9.0' });
      writeFileSync(join(dir, 'a.mmd'), 'graph TD\n  A-->\n');
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ mermaid: 'project' }),
      );
      const first = run(['--cache', 'a.mmd'], dir);
      expect(first.status).toBe(0);
      expect(run(['--cache', 'a.mmd'], dir).status).toBe(0);

      // Another version, rejecting what the first accepted.
      const pkg = join(dir, 'node_modules', 'mermaid');
      writeFileSync(
        join(pkg, 'package.json'),
        JSON.stringify({
          name: 'mermaid',
          version: '12.9.1',
          type: 'module',
          exports: { '.': { default: './index.mjs' } },
        }),
      );
      writeFileSync(
        join(pkg, 'index.mjs'),
        "export default { initialize() {}, async parse() { throw Object.assign(new Error('Parse error on line 1:\\nstub'), { hash: { loc: { first_line: 1, first_column: 0 } } }); } };\n",
      );
      const after = run(['--cache', 'a.mmd'], dir);
      expect(after.status).toBe(1);
    });
    it('check --cache does not replay results across a project mermaid version change', async () => {
      const dir = await makeMermaidProject({ version: '12.9.0' });
      writeFileSync(join(dir, 'a.mmd'), 'graph TD\n  A-->\n');
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ mermaid: 'project' }),
      );
      const ok = (r: ReturnType<typeof run>) =>
        JSON.parse(r.stdout).files[0].diagrams[0].ok as boolean;
      const check = () =>
        run(['check', '--cache', '--format', 'json', 'a.mmd'], dir);
      expect(ok(check())).toBe(true);
      expect(ok(check())).toBe(true);

      // Another version, rejecting what the first accepted.
      const pkg = join(dir, 'node_modules', 'mermaid');
      writeFileSync(
        join(pkg, 'package.json'),
        JSON.stringify({
          name: 'mermaid',
          version: '12.9.1',
          type: 'module',
          exports: { '.': { default: './index.mjs' } },
        }),
      );
      writeFileSync(
        join(pkg, 'index.mjs'),
        "export default { initialize() {}, async parse() { throw Object.assign(new Error('Parse error on line 1:\\nstub'), { hash: { loc: { first_line: 1, first_column: 0 } } }); } };\n",
      );
      expect(ok(check())).toBe(false);
    });
  });
});
