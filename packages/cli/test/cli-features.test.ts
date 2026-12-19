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
  describe('--fix', () => {
    it('fixes an arrow normalization error in place', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(file, '```mermaid\nflowchart LR\n  A -> B\n```\n');
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        '```mermaid\nflowchart LR\n  A --> B\n```\n',
      );
    });

    it('fixes a frontmatter-prefixed diagram without touching the YAML', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.mmd');
      writeFileSync(file, '---\ntitle: A -> B\n---\nflowchart LR\n  A -> B\n');
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        '---\ntitle: A -> B\n---\nflowchart LR\n  A --> B\n',
      );
    });

    it('fixes a state note mermaid would cut, and lints it clean', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(
        file,
        '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A:hello\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(1);
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A: hello\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('puts the # into a quadrant colour on mermaid 12, and lints it clean', async () => {
      const dir = await makeMermaidProject({
        version: '12.9.0',
        accept: 'quadrantChart',
      });
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ mermaid: 'project' }),
      );
      const file = join(dir, 'test.md');
      const before =
        '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00, stroke-color: 0f0\n```\n';
      writeFileSync(file, before);
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      const after = readFileSync(file, 'utf8');
      expect(after).toBe(
        '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: #f00, stroke-color: #0f0\n```\n',
      );
      expect(after.split('\n')).toHaveLength(before.split('\n').length);
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('leaves a quadrant colour without # alone on mermaid 13, which draws it', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      const before =
        '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00\n```\n';
      writeFileSync(file, before);
      expect(run(['--fix', file], dir).status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(before);
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('fixes a gantt excludes word mermaid ignores, and lints it clean', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.mmd');
      writeFileSync(
        file,
        'gantt\n  dateFormat YYYY-MM-DD\n  excludes weekend\n  section S\n  T : 2024-01-04, 4d\n',
      );
      expect(run(['--strict', file], dir).status).toBe(1);
      expect(run(['--fix', file], dir).status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        'gantt\n  dateFormat YYYY-MM-DD\n  excludes weekends\n  section S\n  T : 2024-01-04, 4d\n',
      );
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('fixes the case of a word mermaid ignores, and lints it clean', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(
        file,
        '```mermaid\nxychart Horizontal\n  x-axis [a, b]\n  y-axis "n" 0 --> 3\n  bar [1, 2]\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(1);
      expect(run(['--fix', file], dir).status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        '```mermaid\nxychart horizontal\n  x-axis [a, b]\n  y-axis "n" 0 --> 3\n  bar [1, 2]\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('fixes a sequence link with no @, and lints it clean', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(
        file,
        '```mermaid\nsequenceDiagram\n  participant A\n  link A: Docs https://example.com\n  A->>A: x\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(1);
      expect(run(['--fix', file], dir).status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        '```mermaid\nsequenceDiagram\n  participant A\n  link A: Docs @ https://example.com\n  A->>A: x\n```\n',
      );
      expect(run(['--strict', file], dir).status).toBe(0);
    });

    it('leaves a rule-backed fix alone where its rule is off or suppressed', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        '{"rules":{"keyword-case-ignored":"off"}}\n',
      );
      // Laid out as `fix` lays them out, so it changes nothing else.
      const init =
        '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n    A --> B\n';
      const note =
        'stateDiagram-v2\n    A --> B\n    %% mermaid-lint-disable-next-line state-truncated-text: meant\n    note left of A:hi\n';
      writeFileSync(join(dir, 'a.mmd'), init);
      writeFileSync(join(dir, 'b.mmd'), note);
      for (const args of [['--fix'], ['fix']]) {
        const r = run([...args, 'a.mmd', 'b.mmd'], dir);
        expect(r.status, args.join(' ')).toBe(0);
        expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(init);
        expect(readFileSync(join(dir, 'b.mmd'), 'utf8')).toBe(note);
      }
      // Both still lint clean: the directive still suppresses a finding.
      const r = run(['--strict', 'a.mmd', 'b.mmd'], dir);
      expect(r.status).toBe(0);
      expect(r.stdout + r.stderr).not.toContain('suppression-unused');
      // With the rule on (the default), the same file is fixed.
      writeFileSync(join(dir, '.mermaidlintrc.json'), '{}\n');
      expect(run(['fix', 'a.mmd'], dir).status).toBe(0);
      expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(
        init.replace('INIT', 'init'),
      );
    });

    it('exits 0 when file was already valid (nothing to fix)', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(file, '```mermaid\nflowchart LR\n  A --> B\n```\n');
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
    });

    it('exits 1 when file still has errors after fix', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(
        file,
        '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n',
      );
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(1);
    });

    it('fixes unclosed fence in place', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(file, 'text\n```mermaid\nflowchart LR\n  A --> B\n');
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      expect(readFileSync(file, 'utf8')).toContain('```');
    });

    it('reports fixed: <path> on stderr', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(file, '```mermaid\nflowchart LR\n  A -> B\n```\n');
      const r = run(['--fix', file], dir);
      expect(r.stderr).toContain('fixed:');
    });

    it('writes fixed content to stdout for stdin (-) with --fix', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const r = runWithStdin(
        ['--fix', '-'],
        dir,
        '```mermaid\nflowchart LR\n  A -> B\n```\n',
      );
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('A --> B');
    });
  });

  describe('commonmark fences', () => {
    it('validates a tilde-fenced diagram', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'bad.md'),
        '~~~mermaid\nflowchart LR\n  A -->|broken\n~~~\n',
      );
      const r = run([join(tmp, 'bad.md')], tmp);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('parse error');
    });

    it('ignores tilde fences when config restricts to backtick', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, '.mermaidlintrc.json'),
        JSON.stringify({ fences: ['backtick'] }),
      );
      writeFileSync(
        join(tmp, 'bad.md'),
        '~~~mermaid\nflowchart LR\n  A -->|broken\n~~~\n',
      );
      // Tilde fence not recognized → no diagrams → no failures.
      const r = run([join(tmp, 'bad.md')], tmp);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 0 diagrams');
    });

    it('exits 2 with error when config fences is invalid', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, '.mermaidlintrc.json'),
        JSON.stringify({ fences: ['curly'] }),
      );
      writeFileSync(
        join(tmp, 'ok.md'),
        '```mermaid\nflowchart LR\n  A-->B\n```\n',
      );
      const r = run([join(tmp, 'ok.md')], tmp);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('config error');
    });

    it('--fix closes an unclosed tilde fence with tildes', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(dir, 'test.md');
      writeFileSync(file, 'text\n~~~mermaid\nflowchart LR\n  A --> B\n');
      const r = run(['--fix', file], dir);
      expect(r.status).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(
        'text\n~~~mermaid\nflowchart LR\n  A --> B\n~~~\n',
      );
    });
  });

  describe('custom file extensions', () => {
    it('lints an explicitly-named .crv file without --ext', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(tmp, 'doc.crv');
      writeFileSync(file, '```mermaid\nflowchart LR\n  A --> B\n```\n');
      const r = run([file], tmp);
      expect(r.status).toBe(0);
    });

    it('reports errors in an explicitly-named .crv file', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const file = join(tmp, 'bad.crv');
      writeFileSync(file, '```mermaid\nflowchart LR\n  A -->|broken\n```\n');
      const r = run([file], tmp);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('parse error');
    });

    it('discovers .crv files with --ext during --all scan', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'bad.crv'),
        '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
      );
      const r = run(['--all', '--ext', 'crv'], tmp);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('bad.crv');
    });

    it('ignores .crv files during --all scan without --ext', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'bad.crv'),
        '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
      );
      const r = run(['--all'], tmp);
      // No supported files discovered → usage exit 2, not a validation run.
      expect(r.status).toBe(2);
    });

    it('reads extensions from config (package.json#mermaidLint)', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'package.json'),
        JSON.stringify({ mermaidLint: { extensions: ['crv'] } }),
      );
      writeFileSync(
        join(tmp, 'bad.crv'),
        '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
      );
      const r = run(['--all'], tmp);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('bad.crv');
    });

    it('accepts comma-separated and dotted/uppercase --ext values', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'a.crv'),
        '```mermaid\nflowchart LR\n  A --> B\n```\n',
      );
      writeFileSync(
        join(tmp, 'b.foo'),
        '```mermaid\nflowchart LR\n  C --> D\n```\n',
      );
      const r = run(['--all', '--ext', '.CRV,foo'], tmp);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('2 files');
    });

    it('errors when --ext has no argument', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const r = run(['--ext'], tmp);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--ext requires');
    });

    it('documents --ext in --help', () => {
      const r = run(['--help'], '.');
      expect(r.stdout).toContain('--ext');
    });
  });

  describe('suppression directives', () => {
    it('a -disable-diagram mermaid: <reason> directive suppresses a syntax error (exit 0)', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'suppressed.mmd'),
        '%% mermaid-lint-disable-diagram mermaid: pinned parser predates this syntax\nflowchart LR\n  A[Start] -->\n',
      );
      const r = run([join(tmp, 'suppressed.mmd')], tmp);
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain('parse error');
    });

    it('a directive with an unknown rule id surfaces suppression-unknown-rule', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'typo.mmd'),
        '%% mermaid-lint-disable-next-line dupilcate-ids: reason given\nflowchart LR\n  A --> B\n',
      );
      const r = run([join(tmp, 'typo.mmd')], tmp);
      expect(r.stdout).toContain('suppression-unknown-rule');
    });

    it('a directive with no reason surfaces suppression-malformed', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'noreason.mmd'),
        '%% mermaid-lint-disable-next-line duplicate-ids\nflowchart LR\n  A --> B\n',
      );
      const r = run([join(tmp, 'noreason.mmd')], tmp);
      expect(r.stdout).toContain('suppression-malformed');
    });

    it('surfaces suppression findings through --format json too', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'noreason.mmd'),
        '%% mermaid-lint-disable-next-line duplicate-ids\nflowchart LR\n  A --> B\n',
      );
      const r = run(['--format', 'json', join(tmp, 'noreason.mmd')], tmp);
      const json = JSON.parse(r.stdout);
      expect(json.files[0].diagrams[0].warnings).toContainEqual(
        expect.objectContaining({ ruleId: 'suppression-malformed' }),
      );
    });
  });

  describe('--changed / --since', () => {
    const VALID = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const BROKEN = '```mermaid\nflowchart LR\n  A -->|broken\n```\n';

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
     * A repo whose first commit holds a valid `ok.md`, a broken `broken.md`
     * and a valid `docs/page.md`, with `base` marking that commit and
     * `feature` checked out. The broken file proves which files were linted.
     */
    function makeRepo(): string {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      git(tmp, 'init', '-q');
      mkdirSync(join(tmp, 'docs'));
      writeFileSync(join(tmp, 'ok.md'), VALID);
      writeFileSync(join(tmp, 'broken.md'), BROKEN);
      writeFileSync(join(tmp, 'docs', 'page.md'), VALID);
      git(tmp, 'add', '.');
      git(tmp, 'commit', '-q', '--no-verify', '-m', 'init');
      git(tmp, 'branch', 'base');
      git(tmp, 'checkout', '-q', '-b', 'feature');
      return tmp;
    }

    it('--changed lints only uncommitted changes, untracked files included', () => {
      const repo = makeRepo();
      writeFileSync(join(repo, 'ok.md'), `${VALID}\n`);
      writeFileSync(join(repo, 'new.md'), VALID);
      const r = run(['--changed'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('scanning ok.md');
      expect(r.stderr).toContain('scanning new.md');
      expect(r.stderr).not.toContain('broken.md');
      expect(r.stderr).toContain('checked 2 diagrams in 2 files');
    });

    it('--since <ref> lints files changed on the branch', () => {
      const repo = makeRepo();
      writeFileSync(join(repo, 'docs', 'page.md'), BROKEN);
      git(repo, 'commit', '-q', '--no-verify', '-am', 'break page');
      const r = run(['--since', 'base'], repo);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('docs/page.md');
      expect(r.stdout).not.toContain('broken.md');
    });

    it('accepts --since=<ref>', () => {
      const repo = makeRepo();
      writeFileSync(join(repo, 'ok.md'), `${VALID}\n`);
      git(repo, 'commit', '-q', '--no-verify', '-am', 'touch ok');
      const r = run(['--since=base'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 1 diagram in 1 file');
    });

    it('prints cwd-relative paths when run from a subdirectory', () => {
      const repo = makeRepo();
      writeFileSync(join(repo, 'docs', 'page.md'), BROKEN);
      writeFileSync(join(repo, 'ok.md'), `${VALID}\n`);
      const r = run(['--changed'], join(repo, 'docs'));
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/^page\.md:\d+:\d+: /m);
      expect(r.stderr).toContain('checked 1 diagram in 1 file');
    });

    it('narrows explicit paths and globs to the changed files', () => {
      const repo = makeRepo();
      writeFileSync(join(repo, 'ok.md'), `${VALID}\n`);
      const r = run(['--changed', 'ok.md', 'broken.md'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 1 diagram in 1 file');
      const g = run(['--changed', '*.md'], repo);
      expect(g.status).toBe(0);
      expect(g.stderr).toContain('checked 1 diagram in 1 file');
    });

    it('exits 0 with a message when nothing changed', () => {
      const repo = makeRepo();
      const r = run(['--changed'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('no changed files to lint');
      expect(r.stdout).toBe('');
    });

    it('fmt exits 0 with a message when nothing changed', () => {
      const repo = makeRepo();
      const r = run(['fmt', '--changed'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('no changed files to format\n');
      expect(r.stdout).toBe('');
    });

    it('emits valid, empty JSON when nothing changed', () => {
      const repo = makeRepo();
      const r = run(['--changed', '--format', 'json'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      const out = JSON.parse(r.stdout);
      expect(out.files).toEqual([]);
      expect(out.summary.files).toBe(0);
    });

    it('emits a valid, empty SARIF log when nothing changed', () => {
      const repo = makeRepo();
      const r = run(['--changed', '--format', 'sarif'], repo);
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      const log = JSON.parse(r.stdout);
      expect(log.version).toBe('2.1.0');
      expect(log.runs).toHaveLength(1);
      expect(log.runs[0].results).toEqual([]);
    });

    it('exits 2 outside a git repository', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(join(tmp, 'ok.md'), VALID);
      const r = run(['--changed', '--all'], tmp);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('not a git repository');
      expect(r.stderr).not.toContain('scanning');
    });

    it('exits 2 for an unknown ref', () => {
      const repo = makeRepo();
      const r = run(['--since', 'no-such-ref'], repo);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('unknown git ref "no-such-ref"');
    });

    it('exits 2 when both flags are given', () => {
      const repo = makeRepo();
      const r = run(['--changed', '--since', 'base'], repo);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--changed and --since cannot be combined');
    });

    it('exits 2 when --since has no ref', () => {
      const repo = makeRepo();
      expect(run(['--since'], repo).status).toBe(2);
      const r = run(['--since', '--quiet'], repo);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('--since requires a git ref');
    });

    it('exits 2 when combined with stdin', () => {
      const repo = makeRepo();
      const r = runWithStdin(['--changed', '-'], repo, VALID);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('cannot be combined with stdin');
    });
  });

  describe('document-level findings', () => {
    const STALE =
      '<!-- mermaid-lint-disable-file duplicate-ids: stale -->\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';

    function writeTmp(name: string, content: string) {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(join(tmp, name), content);
      return { tmp, file: join(tmp, name) };
    }

    it('text mode reports an unused file directive', () => {
      const { tmp, file } = writeTmp('stale.md', STALE);
      const r = run([file], tmp);
      expect(r.stdout).toContain(':1:1: ');
      expect(r.stdout).toContain('warning: suppression-unused:');
      expect(r.status).toBe(0);
    });

    it('--strict fails on an unused file directive', () => {
      const { tmp, file } = writeTmp('stale.md', STALE);
      const r = run(['--strict', file], tmp);
      expect(r.status).toBe(1);
    });

    it('an error-severity document finding fails the run in text and json', () => {
      const { tmp, file } = writeTmp('stale.md', STALE);
      writeFileSync(
        join(tmp, '.mermaidlintrc.json'),
        JSON.stringify({ rules: { 'suppression-unused': 'error' } }),
      );
      const r = run([file], tmp);
      expect(r.stdout).toContain('error: suppression-unused:');
      expect(r.status).toBe(1);
      const j = run(['--format', 'json', file], tmp);
      expect(j.status).toBe(1);
      expect(JSON.parse(j.stdout).files[0].warnings).toEqual([
        expect.objectContaining({
          ruleId: 'suppression-unused',
          severity: 'error',
        }),
      ]);
    });

    it('--strict --quiet still prints the document warning that fails the run', () => {
      const { tmp, file } = writeTmp('stale.md', STALE);
      const r = run(['--strict', '--quiet', file], tmp);
      expect(r.stdout).toContain('warning: suppression-unused:');
      expect(r.status).toBe(1);
    });

    it('json mode puts document findings in files[].warnings', () => {
      const { tmp, file } = writeTmp('stale.md', STALE);
      const json = JSON.parse(run(['--format', 'json', file], tmp).stdout);
      expect(json.files[0].warnings).toEqual([
        expect.objectContaining({
          ruleId: 'suppression-unused',
          line: 1,
          severity: 'warning',
        }),
      ]);
      expect(json.files[0].diagrams[0].warnings).toEqual([]);
      expect(json.summary.warnings).toBe(1);
    });

    it('json mode lists a diagram-less file with a document finding', () => {
      const { tmp, file } = writeTmp(
        'typo.md',
        '# Doc\n\n<!-- mermaid-lint-disable-file duplicat-ids: typo -->\n',
      );
      const json = JSON.parse(run(['--format', 'json', file], tmp).stdout);
      expect(json.files).toHaveLength(1);
      expect(json.files[0].diagrams).toEqual([]);
      expect(json.files[0].warnings).toContainEqual(
        expect.objectContaining({ ruleId: 'suppression-unknown-rule' }),
      );
    });

    it('json mode always includes files[].warnings', () => {
      const { tmp, file } = writeTmp(
        'ok.md',
        '```mermaid\nflowchart LR\n  A --> B\n```\n',
      );
      const json = JSON.parse(run(['--format', 'json', file], tmp).stdout);
      expect(json.files[0].warnings).toEqual([]);
    });

    it('stdin input reports document findings', () => {
      const r = runWithStdin(['-'], tmpdir(), STALE);
      expect(r.stdout).toContain('<stdin>:1:1:');
      expect(r.stdout).toContain('suppression-unused');
    });

    it('.mmd output is unchanged', () => {
      const { tmp, file } = writeTmp('a.mmd', 'flowchart LR\n  A --> B\n');
      const json = JSON.parse(run(['--format', 'json', file], tmp).stdout);
      expect(json.files[0].warnings).toEqual([]);
      expect(json.files[0].diagrams).toHaveLength(1);
      expect(json.files[0].diagrams[0].ok).toBe(true);
    });
  });
});
