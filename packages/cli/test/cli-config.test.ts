import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DIAGRAM_TYPE_INFO } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import {
  makeMermaidProject,
  makeRealMermaidProject,
} from '../../core/test/helpers/mermaid-project.js';
import { UNSUFFIXED_DIAGRAMS, run, runWithStdin } from './cli-helpers.js';

// The CLI suite is split across cli*.test.ts files by topic so vitest can run
// them in parallel: each test spawns the CLI, and tests within one file run
// one after another.

describe('mermaid-lint CLI', () => {
  it('reads strict from .mermaidlintrc.json config file', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ strict: true }),
    );
    // graph LR → prefer-flowchart (warn); strict from config escalates to exit 1.
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
  });

  it.each([
    ['.mermaidlintrc.json', '{"strict":true,}\n'],
    ['package.json', '{"private":true,}\n'],
    ['mermaid-lint.config.js', 'export default { strict: true,\n'],
  ])('names a malformed %s in the error', (name, text) => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-')));
    writeFileSync(
      join(tmp, 'doc.md'),
      '```mermaid\nflowchart TD\n  A-->B\n```\n',
    );
    writeFileSync(join(tmp, name), text);
    const r = run(['doc.md'], tmp);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr.startsWith(`config error: ${join(tmp, name)}: `)).toBe(
      true,
    );
    expect(r.stderr).toMatch(/^[^\n]+\n$/);
  });

  it('config rules can disable a rule globally', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'prefer-flowchart': 'off' } }),
    );
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('prefer-flowchart');
  });

  it('config rules can promote a warn rule to error (exit 1)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'prefer-flowchart': 'error' } }),
    );
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('error:');
    expect(r.stdout).toContain('prefer-flowchart');
  });

  describe('a removed rule in rules', () => {
    // A repeated venn set: `venn-duplicate-set` reported it until 0.84.0,
    // and mermaid's own warning does now.
    const VENN = '```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n';
    const project = (rules: Record<string, string>) => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, '.mermaidlintrc.json'),
        JSON.stringify({ rules: { 'no-experimental': 'off', ...rules } }),
      );
      writeFileSync(join(tmp, 'a.md'), VENN);
      return run([join(tmp, 'a.md')], tmp);
    };

    it('loads, with a warning that says why it was removed and what reports it now', () => {
      const r = project({ 'venn-duplicate-set': 'error' });
      expect(r.stderr).toContain(
        'config warning: rules names "venn-duplicate-set": rule "venn-duplicate-set" was removed in 0.84.0 because mermaid warns about a set declared twice itself; `mermaid/VENN_DUPLICATE` reports it now; delete the entry\n',
      );
      expect(r.stderr).not.toContain('config error');
      // The entry does nothing: the result is the one with no entry.
      const plain = project({});
      expect(plain.stderr).not.toContain('config warning');
      expect(r.status).toBe(plain.status);
      expect(r.stdout).toContain('a.md:5:3: warning: mermaid/VENN_DUPLICATE:');
    });

    it('says so for a rule with nothing in its place', () => {
      const r = project({ 'frontmatter-must-be-first': 'error' });
      expect(r.stderr).toContain(
        'config warning: rules names "frontmatter-must-be-first": rule "frontmatter-must-be-first" was removed in 0.84.0 because mermaid reads frontmatter that only comments or blank lines precede; delete the entry\n',
      );
      expect(r.stderr).not.toContain('reports it now');
    });

    it('gives no such warning for an id that was never a rule', () => {
      const r = project({ 'venn-duplicate-sets': 'error' });
      expect(r.stderr).not.toContain('was removed in');
    });
  });

  it('exits 2 with a clear message on an invalid rule severity', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'prefer-flowchart': 'loud' } }),
    );
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('config error');
    expect(r.stderr).toContain('prefer-flowchart');
  });

  describe('a mermaid warning code in rules', () => {
    // mermaid 13 warns about the style; no rule of ours reports it.
    const STYLE =
      '```mermaid\nflowchart LR\n  accTitle: T\n  A --> B\n  style ghost fill:#cfc\n```\n';
    const project = (rules: Record<string, string>) => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, '.mermaidlintrc.json'),
        JSON.stringify({ rules }),
      );
      writeFileSync(join(tmp, 'a.md'), STYLE);
      return tmp;
    };

    it('reports the code under its own id, with no code after the message', () => {
      const tmp = project({});
      const text = run(['a.md'], tmp);
      expect(text.status).toBe(0);
      expect(text.stdout).toContain(
        'a.md:5:9: warning: mermaid/STYLE_UNKNOWN_NODE: Style applied to unknown node "ghost".',
      );
      expect(text.stdout).not.toContain('(STYLE_UNKNOWN_NODE)');
      const json = JSON.parse(run(['--format', 'json', 'a.md'], tmp).stdout);
      expect(json.files[0].diagrams[0].warnings).toEqual([
        expect.objectContaining({
          ruleId: 'mermaid/STYLE_UNKNOWN_NODE',
          line: 5,
          column: 9,
          severity: 'warning',
        }),
      ]);
    });

    it('sets that code apart from mermaid-warnings, either way', () => {
      const promoted = run(
        ['a.md'],
        project({ 'mermaid/STYLE_UNKNOWN_NODE': 'error' }),
      );
      expect(promoted.status).toBe(1);
      expect(promoted.stdout).toContain('error: mermaid/STYLE_UNKNOWN_NODE');
      const silenced = run(
        ['a.md'],
        project({ 'mermaid/STYLE_UNKNOWN_NODE': 'off' }),
      );
      expect(silenced.stdout).not.toContain('STYLE_UNKNOWN_NODE');
      const alone = run(
        ['a.md'],
        project({
          'mermaid-warnings': 'off',
          'mermaid/STYLE_UNKNOWN_NODE': 'warn',
        }),
      );
      expect(alone.stdout).toContain('warning: mermaid/STYLE_UNKNOWN_NODE');
    });

    it('exits 2 on a malformed code', () => {
      const r = run(['a.md'], project({ 'mermaid/style': 'off' }));
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(
        'rules has an unknown rule id "mermaid/style"',
      );
    });
  });

  it('CLI --no-semantic suppresses warnings so config strict:true does not trigger exit 1', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ strict: true }),
    );
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    // --no-semantic suppresses warnings so strict has nothing to fail on
    const r = run(['--no-semantic', join(tmp, 'dup.md')], tmp);
    expect(r.status).toBe(0);
  });

  it('reads format from mermaid-lint.config.js', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'mermaid-lint.config.js'),
      'export default { format: "json" };\n',
    );
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run([join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
    // format: json from config → stdout is valid JSON
    expect(() => JSON.parse(r.stdout)).not.toThrow();
  });

  it('CLI --format text overrides config format:json', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ format: 'json' }),
    );
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--format', 'text', join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
    // text mode: nothing on stdout for a valid diagram
    expect(r.stdout).toBe('');
  });

  it('uses config files globs when no positional args', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ files: [`${tmp}/*.md`] }),
    );
    writeFileSync(
      join(tmp, 'chart.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    // no positional args — config files glob should pick up chart.md
    const r = run([], tmp);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 1 diagram');
  });

  it('config ignore excludes files from validation', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ ignore: ['**/bad.md'] }),
    );
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    // bad.md is ignored, only ok.md validated → exit 0
    const r = run([join(tmp, 'bad.md'), join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
  });

  it('exits 2 with clear message when config files glob matches nothing', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ files: ['nonexistent/**/*.md'] }),
    );
    const r = run([], tmp);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('config file');
  });

  it('exits 2 with error when config format is invalid', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ format: 'xml' }),
    );
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run([join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('config error');
  });

  it('config ignore filters explicit path args', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ ignore: ['**/bad.md'] }),
    );
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    // bad.md passed explicitly but ignored by config → no files to validate → exit 2
    const r = run([join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(2);
  });

  it('--no-gitignore finds files in a non-git directory', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'valid.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    // Without --no-gitignore and no git repo: no tracked files → exit 2
    const withoutFlag = run([], tmp);
    expect(withoutFlag.status).toBe(2);
    expect(withoutFlag.stderr).toContain('no tracked files found');
    // With --no-gitignore: filesystem scan finds valid.md → exit 0
    const withFlag = run(['--no-gitignore'], tmp);
    expect(withFlag.status).toBe(0);
    expect(withFlag.stderr).toContain('checked 1 diagram');
  });

  it('--no-gitignore with --all still works (no conflict)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'valid.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--all', '--no-gitignore'], tmp);
    expect(r.status).toBe(0);
  });

  it('reads a valid diagram from stdin with -', () => {
    const r = runWithStdin(
      ['-'],
      '.',
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 1 diagram');
  });

  it('reads an invalid diagram from stdin with -', () => {
    const r = runWithStdin(
      ['-'],
      '.',
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('parse error');
    expect(r.stdout).toContain('<stdin>');
  });

  it('stdin with --format json outputs <stdin> as file path', () => {
    const r = runWithStdin(
      ['-', '--format', 'json'],
      '.',
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    expect(r.status).toBe(0);
    const json = JSON.parse(r.stdout);
    expect(json.files[0].path).toBe('<stdin>');
    expect(json.files[0].diagrams[0].ok).toBe(true);
  });

  describe('a bare diagram on stdin', () => {
    const BROKEN = 'flowchart TD\n  A-->B --\n';

    it('is linted as one diagram, with body line numbers', () => {
      const r = runWithStdin(['-'], '.', BROKEN);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('<stdin>:2:');
      expect(r.stderr).toContain('checked 1 diagram');
    });

    it('accepts a valid diagram, past leading comments and frontmatter', () => {
      const r = runWithStdin(
        ['-'],
        '.',
        '---\ntitle: t\n---\n%% note\nsequenceDiagram\n  A->>B: hi\n',
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 1 diagram');
    });

    it('handles CRLF input', () => {
      const r = runWithStdin(['-'], '.', BROKEN.replace(/\n/g, '\r\n'));
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('<stdin>:2:');
    });

    it('reports <stdin> as the path in JSON', () => {
      const r = runWithStdin(['--format', 'json', '-'], '.', BROKEN);
      expect(r.status).toBe(1);
      const json = JSON.parse(r.stdout);
      expect(json.files[0].path).toBe('<stdin>');
      expect(json.files[0].diagrams).toHaveLength(1);
      expect(json.files[0].diagrams[0].ok).toBe(false);
    });

    it('is fixed as a diagram with --fix', () => {
      const r = runWithStdin(['--fix', '-'], '.', 'flowchart TD\n  A -> B\n');
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('flowchart TD\n  A --> B\n');
    });

    it('stays Markdown when a Mermaid fence is present', () => {
      const r = runWithStdin(
        ['-'],
        '.',
        'flowchart TD\n\n```mermaid\nflowchart LR\n  A-->B\n```\n',
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 1 diagram');
    });

    it('lists a body for every keyword mermaid 13 takes without -beta', () => {
      const unsuffixed = DIAGRAM_TYPE_INFO.filter(
        (i) => !i.keyword.endsWith('-beta') && i.type.endsWith('-beta'),
      ).map((i) => i.keyword);
      expect(Object.keys(UNSUFFIXED_DIAGRAMS).sort()).toEqual(
        unsuffixed.sort(),
      );
    });

    it.each(Object.entries(UNSUFFIXED_DIAGRAMS))(
      'reads a bare `%s` diagram, its keyword without -beta',
      (_keyword, body) => {
        const r = runWithStdin(['-'], '.', body);
        expect(r.stderr).toContain('checked 1 diagram');
        expect(r.status).toBe(0);
      },
    );

    // A keyword that is a plain word can open a sentence or a heading: any
    // text after it but what mermaid 13 reads on that header (a direction, a
    // title, ...) makes the text Markdown.
    it.each([
      'packet loss was high\n\nThe router dropped them.\n',
      'info about the release\n\nIt ships today.\n',
      'pie charts are hard to read.\n',
      'timeline of events, in order\n',
      'treemap layouts: an overview\n',
      'venn diagrams - a primer\n',
      'kanban (a method)\n',
      'architecture decisions\n',
      'mindmap ideas\n',
      'railroad history\n',
      'gantt charts — explained\n',
      'venn & euler\n',
      'packet loss\n  0-15: "Src"\n',
    ])('reads %j as Markdown', (text) => {
      const r = runWithStdin(['-'], '.', text);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 0 diagrams');
    });

    it.each([
      ['a title', 'pie title Pets adopted by volunteers\n  "Dogs" : 386\n'],
      ['a direction', 'flowchart LR\n  A-->B\n'],
      ['statements after a `;`', 'graph TD; A-->B\n'],
      ['a comment', 'packet %% fields\n  0-15: "Src"\n'],
      ['showData', 'pie showData\n  "Dogs" : 386\n'],
      ['an orientation', 'xychart horizontal\n  x-axis [a, b]\n  bar [1, 2]\n'],
      ['nothing', 'venn\n  set A\n  set B\n'],
    ])('reads a header with %s after the keyword as a diagram', (_, text) => {
      const r = runWithStdin(['-'], '.', text);
      expect(r.stderr).toContain('checked 1 diagram');
    });

    it('notes when stdin yields no diagram, unless --quiet', () => {
      const typo = 'flowchar TD\n  A-->B\n';
      const r = runWithStdin(['-'], '.', typo);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('note: no Mermaid diagram on stdin');
      const quiet = runWithStdin(['--quiet', '-'], '.', typo);
      expect(quiet.stderr).not.toContain('note:');
    });
  });

  it('stdin can be combined with file paths', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'extra.md'),
      '```mermaid\nflowchart LR\n  C-->D\n```\n',
    );
    const r = runWithStdin(
      ['-', join(tmp, 'extra.md')],
      tmp,
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 2 diagrams');
  });

  it('--include picks up a glob pattern', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'a.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    writeFileSync(
      join(tmp, 'b.md'),
      '```mermaid\nflowchart LR\n  C-->D\n```\n',
    );
    const r = run(['--include', join(tmp, '*.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 2 diagrams');
  });

  it('--include can be repeated', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'a.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    writeFileSync(join(tmp, 'b.mmd'), 'flowchart LR\n  C-->D\n');
    const r = run(
      ['--include', join(tmp, '*.md'), '--include', join(tmp, '*.mmd')],
      tmp,
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 2 diagrams');
  });

  it('--exclude filters files from validation', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'good.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    // Pass both files explicitly; exclude bad.md → should exit 0
    const r = run(
      [join(tmp, 'good.md'), join(tmp, 'bad.md'), '--exclude', '**/bad.md'],
      tmp,
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 1 diagram');
  });

  it('--exclude stacks with config ignore', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ ignore: ['**/config-ignored.md'] }),
    );
    writeFileSync(
      join(tmp, 'config-ignored.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    writeFileSync(
      join(tmp, 'flag-excluded.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    // Pass all three; config ignores config-ignored.md, --exclude ignores flag-excluded.md
    const r = run(
      [
        join(tmp, 'config-ignored.md'),
        join(tmp, 'flag-excluded.md'),
        join(tmp, 'ok.md'),
        '--exclude',
        '**/flag-excluded.md',
      ],
      tmp,
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 1 diagram');
  });

  it('--include merges with positional paths', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'a.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    writeFileSync(
      join(tmp, 'b.md'),
      '```mermaid\nflowchart LR\n  C-->D\n```\n',
    );
    // One file positionally, one via --include
    const r = run([join(tmp, 'a.md'), '--include', join(tmp, 'b.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 2 diagrams');
  });

  it('exits 2 when --include requires an argument', () => {
    const r = run(['--include'], '.');
    expect(r.status).toBe(2);
  });

  it('exits 2 when --exclude requires an argument', () => {
    const r = run(['--exclude'], '.');
    expect(r.status).toBe(2);
  });
  describe('"mermaid": "project"', () => {
    const BROKEN = 'graph TD\n  A-->\n';
    const NOTE = 'note: using project mermaid 13.9.0 (tested with 13.0.0)';

    /** A stub-mermaid project holding a diagram the bundled parsers reject. */
    async function project(
      version: string,
      setting: string | null = 'project',
    ): Promise<string> {
      const dir = await makeMermaidProject({ version });
      writeFileSync(join(dir, 'a.mmd'), BROKEN);
      if (setting !== null) {
        writeFileSync(
          join(dir, '.mermaidlintrc.json'),
          JSON.stringify({ mermaid: setting }),
        );
      }
      return dir;
    }

    it("validates with the project's mermaid", async () => {
      const dir = await project('13.9.0');
      expect(run(['a.mmd'], dir).status).toBe(0);
    });

    it('the same project without the setting uses the bundled mermaid', async () => {
      const dir = await project('13.9.0', null);
      expect(run(['a.mmd'], dir).status).toBe(1);
    });

    it('reports the project version in --format json', async () => {
      const dir = await project('13.9.0');
      const r = run(['--format', 'json', 'a.mmd'], dir);
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout).versions.mermaid).toBe('13.9.0');
    });

    it('reports the bundled version in --format json when unset', async () => {
      const dir = await project('13.9.0', null);
      const r = run(['--format', 'json', 'a.mmd'], dir);
      expect(JSON.parse(r.stdout).versions.mermaid).toBe('13.0.0');
    });

    it('notes a different version once on stderr', async () => {
      const dir = await project('13.9.0');
      const r = run(['a.mmd'], dir);
      expect(r.stderr.split(NOTE)).toHaveLength(2);
    });

    it('refuses a project on mermaid 12, naming the last release that linted with it', async () => {
      const dir = await project('12.4.1');
      for (const args of [
        ['a.mmd'],
        ['check', 'a.mmd'],
        ['fix', '--check', 'a.mmd'],
      ]) {
        const r = run(args, dir);
        expect(r.status, args.join(' ')).toBe(2);
        expect(r.stderr, args.join(' ')).toContain(
          "config error: project mermaid 12.4.1 is not supported: mermaid-lint 0.83.0 is the last release that lints with mermaid 12. Upgrade the project's mermaid to 13, or pin mermaid-lint to 0.83.0",
        );
        expect(r.stderr).not.toContain('checked');
      }
    });

    it('does not note anything when the setting is unset', async () => {
      const dir = await project('13.9.0', null);
      expect(run(['a.mmd'], dir).stderr).not.toContain('note: using');
    });

    it('keeps stderr silent in --format json and sarif', async () => {
      const dir = await project('13.9.0');
      for (const format of ['json', 'sarif']) {
        const r = run(['--format', format, 'a.mmd'], dir);
        expect(r.stderr).toBe('');
      }
    });

    it('validates with a project mermaid 13, and notes nothing for the bundled version', async () => {
      const dir = await makeRealMermaidProject();
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ mermaid: 'project' }),
      );
      writeFileSync(join(dir, 'ok.mmd'), 'flowchart TD\n  A --> B\n');
      writeFileSync(
        join(dir, 'bad.md'),
        '# T\n\n```mermaid\nflowchart TD\n  A[open --> B\n```\n',
      );
      const ok = run(['ok.mmd'], dir);
      expect(ok.status).toBe(0);
      // The helper links the mermaid 13 core bundles: same version, no note.
      expect(ok.stderr).not.toContain('note: using');
      const bad = run(['bad.md', '--format', 'json'], dir);
      expect(bad.status).toBe(1);
      const json = JSON.parse(bad.stdout);
      expect(json.versions.mermaid).toMatch(/^13\./);
      expect(bad.stdout).toContain('Unclosed node label');
    });

    it('refuses another major with a config error, before linting', async () => {
      const dir = await project('11.4.0');
      const r = run(['a.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(
        'config error: project mermaid 11.4.0 is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)',
      );
      expect(r.stderr).not.toContain('checked');
    });

    it('refuses a project with no mermaid installed', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(join(dir, 'a.mmd'), BROKEN);
      writeFileSync(
        join(dir, '.mermaidlintrc.json'),
        JSON.stringify({ mermaid: 'project' }),
      );
      const r = run(['a.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/^config error: mermaid is set to "project"/);
    });

    it('rejects an unknown setting', async () => {
      const dir = await project('13.9.0', 'nearby');
      const r = run(['a.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('config error:');
    });

    it("looks up mermaid from the config file's directory", async () => {
      const root = await project('13.9.0');
      const sub = join(root, 'sub');
      mkdirSync(sub);
      const r = run(['../a.mmd'], sub);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('note: using project mermaid 13.9.0');
    });

    describe('the installed-mermaid hint, with no setting', () => {
      const hint = (version: string) =>
        `note: this project installs mermaid ${version}; linting with the bundled 13.0.0. Set "mermaid": "project" to lint with yours, or "bundled" to silence this note`;
      const unsupported = (version: string) =>
        `note: this project installs mermaid ${version}, which mermaid-lint cannot lint with; linting with the bundled 13.0.0. Set "mermaid": "bundled" to silence this note`;

      it('names a mermaid 13 other than the bundled one, once', async () => {
        const dir = await project('13.9.0', null);
        const r = run(['a.mmd'], dir);
        expect(r.stderr.split(hint('13.9.0'))).toHaveLength(2);
      });

      it('names a later mermaid 13', async () => {
        const dir = await project('13.2.1', null);
        expect(run(['a.mmd'], dir).stderr).toContain(hint('13.2.1'));
      });

      it('names a mermaid it cannot lint with, mermaid 12 included', async () => {
        for (const version of ['11.4.0', '12.4.1']) {
          const dir = await project(version, null);
          expect(run(['a.mmd'], dir).stderr).toContain(unsupported(version));
        }
      });

      it('names a mermaid 13 prerelease as one it cannot lint with', async () => {
        const dir = await project('13.0.0-beta.6', null);
        expect(run(['a.mmd'], dir).stderr).toContain(
          unsupported('13.0.0-beta.6'),
        );
      });

      it("looks from the config file's directory when there is one", async () => {
        const root = await project('13.9.0', null);
        writeFileSync(join(root, '.mermaidlintrc.json'), '{}');
        const sub = join(root, 'sub');
        mkdirSync(join(sub, 'node_modules', 'mermaid'), { recursive: true });
        writeFileSync(
          join(sub, 'node_modules', 'mermaid', 'package.json'),
          JSON.stringify({ name: 'mermaid', version: '11.4.0' }),
        );
        const r = run(['../a.mmd'], sub);
        expect(r.stderr).toContain(hint('13.9.0'));
        expect(r.stderr).not.toContain('11.4.0');
      });

      it('is silent under "bundled"', async () => {
        const dir = await project('13.9.0', 'bundled');
        expect(run(['a.mmd'], dir).stderr).not.toContain('note:');
      });

      it('is silent when no mermaid is installed', () => {
        const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
        writeFileSync(join(dir, 'a.mmd'), BROKEN);
        expect(run(['a.mmd'], dir).stderr).not.toContain('note:');
      });

      it('is silent when the installed version is the bundled one', async () => {
        const dir = await makeRealMermaidProject();
        writeFileSync(join(dir, 'a.mmd'), BROKEN);
        expect(run(['a.mmd'], dir).stderr).not.toContain('note:');
      });

      it('is silent in --format json and sarif', async () => {
        const dir = await project('13.9.0', null);
        for (const format of ['json', 'sarif']) {
          expect(run(['--format', format, 'a.mmd'], dir).stderr).toBe('');
        }
      });

      it('is not printed by fmt, which never validates', async () => {
        const dir = await project('13.9.0', null);
        expect(run(['fmt', 'a.mmd'], dir).stderr).not.toContain('note:');
      });
    });

    describe('check and fix', () => {
      it('check --format json validates with it and reports its version', async () => {
        const dir = await project('13.9.0');
        const r = run(['check', '--format', 'json', 'a.mmd'], dir);
        expect(r.stderr).toBe('');
        const json = JSON.parse(r.stdout);
        expect(json.versions.mermaid).toBe('13.9.0');
        expect(json.files[0].diagrams[0].ok).toBe(true);
      });

      it('check --format json reports the bundled version when unset', async () => {
        const dir = await project('13.9.0', null);
        const r = run(['check', '--format', 'json', 'a.mmd'], dir);
        const json = JSON.parse(r.stdout);
        expect(json.versions.mermaid).toBe('13.0.0');
        expect(json.files[0].diagrams[0].ok).toBe(false);
      });

      it('check --format sarif validates with it, stderr silent', async () => {
        const dir = await project('13.9.0');
        const r = run(['check', '--format', 'sarif', 'a.mmd'], dir);
        expect(r.stderr).toBe('');
        const results = JSON.parse(r.stdout).runs[0].results as Array<{
          ruleId: string;
        }>;
        expect(results.map((x) => x.ruleId)).not.toContain('mermaid-syntax');
      });

      it('check validates stdin with it', async () => {
        const dir = await project('13.9.0');
        const r = runWithStdin(['check', '--format', 'json', '-'], dir, BROKEN);
        const json = JSON.parse(r.stdout);
        expect(json.versions.mermaid).toBe('13.9.0');
        expect(json.files[0].diagrams[0].ok).toBe(true);
      });

      it('check notes a different version once, even if the config sets format json', async () => {
        const dir = await project('13.9.0');
        writeFileSync(
          join(dir, '.mermaidlintrc.json'),
          JSON.stringify({ mermaid: 'project', format: 'json' }),
        );
        const r = run(['check', 'a.mmd'], dir);
        expect(r.stderr.split(NOTE)).toHaveLength(2);
        expect(r.stderr).not.toContain('failure');
      });

      it('check refuses another major before linting', async () => {
        const dir = await project('11.4.0');
        const r = run(['check', '--format', 'json', 'a.mmd'], dir);
        expect(r.status).toBe(2);
        expect(r.stdout).toBe('');
        expect(r.stderr).toContain(
          'config error: project mermaid 11.4.0 is not supported;',
        );
      });

      it('fix --check and fix --diff validate what is left with it', async () => {
        const dir = await project('13.9.0');
        for (const flag of ['--check', '--diff']) {
          const r = run(['fix', flag, 'a.mmd'], dir);
          expect(r.stderr.split(NOTE)).toHaveLength(2);
          expect(r.stderr).not.toContain('failure');
        }
        const unset = await project('13.9.0', null);
        expect(run(['fix', '--check', 'a.mmd'], unset).stderr).toContain(
          'failure',
        );
      });

      it('fix validates stdin with it', async () => {
        const dir = await project('13.9.0');
        const r = runWithStdin(['fix', '-'], dir, BROKEN);
        expect(r.stderr).not.toContain('failure');
      });

      it('fix refuses another major before fixing', async () => {
        const dir = await project('11.4.0');
        const r = run(['fix', '--check', 'a.mmd'], dir);
        expect(r.status).toBe(2);
        expect(r.stderr).toContain(
          'config error: project mermaid 11.4.0 is not supported;',
        );
      });
    });

    it('fmt neither loads nor reports the project mermaid', async () => {
      const dir = await project('11.4.0');
      const r = run(['fmt', '--check', 'a.mmd'], dir);
      expect(r.stderr).not.toContain('config error');
    });
  });

  describe('malformed config files', () => {
    const VALID_DOC = '# doc\n\n```mermaid\nflowchart TD\n    A --> B\n```\n';

    function malformedFixture(configName: string, content: string): string {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(join(tmp, 'doc.md'), VALID_DOC);
      writeFileSync(join(tmp, configName), content);
      return tmp;
    }

    it.each([
      ['default lint', ['doc.md']],
      ['--format json', ['--format', 'json', 'doc.md']],
      ['check', ['check', 'doc.md']],
      ['fmt', ['fmt', 'doc.md']],
      ['fix', ['fix', 'doc.md']],
      ['doctor', ['doctor', 'doc.md']],
    ] as const)(
      'exits 2 with a concise config error on malformed .mermaidlintrc.json (%s)',
      (_label, argv) => {
        const tmp = malformedFixture(
          '.mermaidlintrc.json',
          '{"strict":true,}\n',
        );
        const r = run([...argv], tmp);
        expect(r.status).toBe(2);
        expect(r.stdout).toBe('');
        expect(r.stderr).toMatch(/^config error: .+\n$/);
      },
    );

    it.each([
      ['malformed package.json', 'package.json', '{"private":true,}\n'],
      [
        'syntax error in mermaid-lint.config.js',
        'mermaid-lint.config.js',
        'export default { strict: true,\n',
      ],
    ] as const)(
      'exits 2 with a concise config error on %s',
      (_label, configName, content) => {
        const tmp = malformedFixture(configName, content);
        const r = run(['doc.md'], tmp);
        expect(r.status).toBe(2);
        expect(r.stdout).toBe('');
        expect(r.stderr).toMatch(/^config error: .+\n$/);
      },
    );
  });
});
