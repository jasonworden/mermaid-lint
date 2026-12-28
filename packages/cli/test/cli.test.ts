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
import { explainRule } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import { run, runWithStdin } from './cli-helpers.js';

// The CLI suite is split across cli*.test.ts files by topic so vitest can run
// them in parallel: each test spawns the CLI, and tests within one file run
// one after another.

describe('mermaid-lint CLI', () => {
  it('exits 0 for a file with a valid diagram', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'valid.md'),
      '```mermaid\nflowchart LR\n  A --> B\n```\n',
    );
    const r = run([join(tmp, 'valid.md')], tmp);
    expect(r.status).toBe(0);
  });

  it('exits 1 for a file with an invalid diagram', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    const r = run([join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('parse error');
  });

  it('reads a .mermaid file as one diagram, as it reads a .mmd file', () => {
    // It used to be read as Markdown: no fence, so no diagram, so exit 0.
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    for (const name of ['bad.mermaid', 'bad.mmd']) {
      writeFileSync(join(tmp, name), 'flowchart LR\n  A -->|broken\n');
    }
    const mermaid = run([join(tmp, 'bad.mermaid')], tmp);
    const mmd = run([join(tmp, 'bad.mmd')], tmp);
    expect(mermaid.status).toBe(1);
    expect(mermaid.stdout).toContain('bad.mermaid:2:');
    expect(mermaid.stdout.replaceAll('bad.mermaid', 'bad.mmd')).toBe(
      mmd.stdout,
    );
  });

  it('text mode prints a suggestion line and the fixable marker for a fixable parse error', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nsequenceDiagram\n  Alice->>Bob hello there\n```\n',
    );
    const r = run([join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    const lines = r.stdout.split('\n');
    const msgLine = lines.find((l) => l.includes('parse error:'));
    expect(msgLine).toContain('Expected a message text such as `: Hello`');
    expect(msgLine).toContain('(fixable with --fix)');
    const msgIndex = lines.indexOf(msgLine ?? '');
    expect(lines[msgIndex + 1]).toBe(
      '  did you mean:   Alice->>Bob: hello there',
    );
  });

  it('exits 2 when no files matched', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const r = run(['/nonexistent/file.md'], tmp);
    expect(r.status).toBe(2);
  });

  it('prints --help without error', () => {
    const r = run(['--help'], '.');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Usage:');
  });

  describe('explain', () => {
    it('prints severity, scope, and description for a known rule id', () => {
      const r = run(['explain', 'duplicate-ids'], '.');
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('duplicate-ids');
      expect(r.stdout).toContain('error');
      expect(r.stdout).toContain('flowchart / graph');
      expect(r.stdout).toContain(
        'Same node id declared twice with conflicting labels; Mermaid silently drops one',
      );
    });

    it('prints one default, with no mermaid major', () => {
      const r = run(['explain', 'no-orphan-nodes'], '.', {
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/^no-orphan-nodes \(off, /);
      expect(r.stdout).not.toContain('off by default on');
    });

    it('says when and why a removed rule was removed, and exits 2', () => {
      const replaced = run(['explain', 'venn-no-sets'], '.');
      expect(replaced.status).toBe(2);
      expect(replaced.stdout).toBe('');
      expect(replaced.stderr).toBe(
        'error: rule "venn-no-sets" was removed in 0.84.0 because mermaid warns about a diagram with no sets itself; `mermaid/VENN_EMPTY` reports it now\n',
      );
      const gone = run(['explain', 'xychart-no-series'], '.');
      expect(gone.status).toBe(2);
      expect(gone.stderr).toBe(
        'error: rule "xychart-no-series" was removed in 0.84.0 because mermaid rejects a chart with no series itself\n',
      );
      // What replaced it can be explained.
      expect(run(['explain', 'mermaid/VENN_EMPTY'], '.').status).toBe(0);
    });

    it('explains a mermaid warning code by mermaid-warnings, naming the code', () => {
      const r = run(['explain', 'mermaid/SANKEY_INVALID_VALUE'], '.', {
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(
        /^mermaid\/SANKEY_INVALID_VALUE is the mermaid 13 warning code SANKEY_INVALID_VALUE, one of the codes the rule mermaid-warnings reports\.\n\nmermaid-warnings \(warn, all\)\n/,
      );
      expect(r.stdout).toContain(
        'Configure: rules: { "mermaid/SANKEY_INVALID_VALUE": "off" | "warn" | "error" } (this code), or { "mermaid-warnings": ... } (every code)\n',
      );
      expect(r.stdout).toContain(
        `Docs: ${explainRule('mermaid-warnings').docsUrl}\n`,
      );
      // Not a code: lower case.
      expect(run(['explain', 'mermaid/sankey'], '.').status).toBe(2);
    });

    it("prints the rule's examples and its docs page", () => {
      const r = run(['explain', 'pie-duplicate-label'], '.');
      const { examples, docsUrl } = explainRule('pie-duplicate-label');
      const indented = (source: string) => source.replace(/^(?=.)/gm, '    ');
      expect(r.status).toBe(0);
      expect(r.stdout).toContain(
        `Incorrect:\n\n${indented(examples.incorrect)}\n\nCorrect:\n\n${indented(examples.correct)}\n`,
      );
      expect(r.stdout).toContain(`Docs: ${docsUrl}\n`);
    });

    it('renders inline code spans as color, without the markdown backticks', () => {
      const r = run(['explain', 'no-self-loop'], '.', { FORCE_COLOR: '1' });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('\u001b[36mA --> A\u001b[39m');
      expect(r.stdout).not.toContain('`');
    });

    it('keeps the backticks when color is unavailable', () => {
      // Without color they are all that separates code from prose: "so `a/`
      // repeats `a`" is unreadable once they are gone.
      const r = run(['explain', 'treeview-duplicate-sibling'], '.', {
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('so `a/` repeats `a`');
      expect(r.stdout).not.toContain('\u001b[');
    });

    for (const helpFlag of ['--help', '-h']) {
      it(`prints explain usage on stdout and exits 0 for ${helpFlag}`, () => {
        const r = run(['explain', helpFlag], '.');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('Usage: mermaid-lint explain <rule-id>');
        expect(r.stderr).toBe('');
      });
    }

    it('exits 2 when trailing extra arguments are passed', () => {
      const r = run(['explain', 'no-self-loop', 'extra-junk'], '.');
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('error: unexpected argument "extra-junk"');
      expect(r.stderr).toContain('Usage: mermaid-lint explain <rule-id>');
      expect(r.stdout).toBe('');
    });

    for (const helpFlag of ['--help', '-h']) {
      it(`prints explain usage for ${helpFlag} after a rule id`, () => {
        // Same as the top-level parser, where a help flag wins wherever it sits.
        const r = run(['explain', 'no-self-loop', helpFlag], '.');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('Usage: mermaid-lint explain <rule-id>');
        expect(r.stderr).toBe('');
      });
    }

    it('exits 2 for an unknown rule id', () => {
      const r = run(['explain', 'not-a-real-rule'], '.');
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('unknown rule id');
    });

    it('rejects a rule id with mismatched case', () => {
      const r = run(['explain', 'Duplicate-Ids'], '.');
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('unknown rule id');
    });

    it('exits 2 when no rule id is given', () => {
      const r = run(['explain'], '.');
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('Usage: mermaid-lint explain');
    });
  });

  // The test's child process writes to a pipe, as a CI log does. What a
  // terminal gets is covered in progress.test.ts.
  it('prints no per-file progress when stderr is not a terminal', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    const body = '```mermaid\nflowchart LR\n    A-->B\n```\n';
    writeFileSync(join(tmp, 'ok.md'), body);
    writeFileSync(join(tmp, 'also.md'), body);
    const files = [join(tmp, 'ok.md'), join(tmp, 'also.md')];
    const plain = run(files, tmp);
    expect(plain.status).toBe(0);
    expect(plain.stderr).toBe('checked 2 diagrams in 2 files — all valid\n');
    expect(run(['--quiet', ...files], tmp).stderr).toBe(plain.stderr);
    const check = run(['check', ...files], tmp);
    expect(check.stderr).toBe(
      'checked 2 diagrams in 2 files — all valid and formatted\n',
    );
  });

  it('expands glob patterns', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'a.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    writeFileSync(
      join(tmp, 'b.md'),
      '```mermaid\nflowchart LR\n  C-->D\n```\n',
    );
    const r = run([join(tmp, '*.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('checked 2 diagrams');
  });

  it.runIf(process.platform === 'win32')(
    'expands glob patterns containing backslash path separators',
    () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const sub = join(tmp, 'sub');
      mkdirSync(sub);
      writeFileSync(
        join(sub, 'a.md'),
        '```mermaid\nflowchart LR\n  A-->B\n```\n',
      );
      // Explicitly use backslashes in pattern
      const pattern = `${tmp.replaceAll('/', '\\')}\\sub\\*.md`;
      const r = run([pattern], tmp);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('checked 1 diagram');
    },
  );

  it('--format json outputs valid JSON to stdout', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
    const json = JSON.parse(r.stdout);
    expect(json.version).toBe('0.86.3');
    expect(json.files).toHaveLength(1);
    expect(json.files[0].diagrams[0].ok).toBe(true);
    expect(json.files[0].diagrams[0].type).toBe('flowchart');
    expect(json.summary.diagrams).toBe(1);
    expect(json.summary.ok).toBe(1);
    expect(json.summary.errors).toBe(0);
  });

  it.each(['json', 'sarif'])(
    '--format %s writes the whole report to a pipe, however long',
    (format) => {
      // A pipe takes about 64 KB at once and the rest later: a process that
      // exits right after writing loses the rest, and the reader gets a
      // report cut off mid-string.
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      for (let i = 0; i < 400; i++) {
        writeFileSync(
          join(tmp, `a-file-with-a-long-enough-name-to-fill-a-report-${i}.md`),
          '```mermaid\nflowchart LR\n  A-->B\n  A-->B\n```\n',
        );
      }
      const r = run(['--format', format, '--strict', '**/*.md'], tmp);
      expect(r.stdout.length).toBeGreaterThan(200_000);
      expect(() => JSON.parse(r.stdout)).not.toThrow();
    },
  );

  it('--format json includes error details for invalid diagram', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    const json = JSON.parse(r.stdout);
    expect(json.summary.errors).toBe(1);
    expect(json.files[0].diagrams[0].ok).toBe(false);
    expect(json.files[0].diagrams[0].error.message).toBeTruthy();
    // `--fix` has nothing to write for this line, so there is no
    // suggestion/fixable — confirm they're genuinely absent, not null.
    const error = json.files[0].diagrams[0].error as Record<string, unknown>;
    expect('suggestion' in error).toBe(false);
    expect('fixable' in error).toBe(false);
  });

  it('--format json includes suggestion and fixable for a fixable parse error', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nsequenceDiagram\n  Alice->>Bob hello there\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    const json = JSON.parse(r.stdout);
    const error = json.files[0].diagrams[0].error;
    expect(error.message).toMatch(
      /^Expected a message text such as `: Hello`, got a line break/,
    );
    expect(error.suggestion).toBe('  Alice->>Bob: hello there');
    expect(error.fixable).toBe(true);
    // mermaid 13's message is its own text already, so there is no `raw`.
    expect('raw' in error).toBe(false);
  });

  it("--format json spells findings with core's Diagnostic field names", () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'mixed.md'),
      [
        '```mermaid',
        'sequenceDiagram',
        '  Alice->>Bob hello there',
        '```',
        '',
        '```mermaid',
        'graph LR',
        '  A-->B',
        '```',
        '',
      ].join('\n'),
    );
    const r = run(['--format', 'json', join(tmp, 'mixed.md')], tmp);
    const [broken, legacy] = JSON.parse(r.stdout).files[0].diagrams;

    expect(broken.column).toBe(1);
    expect(broken.error.line).toBe(3);
    expect(typeof broken.error.column).toBe('number');
    expect(legacy.warnings).toEqual([
      {
        ruleId: 'prefer-flowchart',
        message: expect.any(String),
        line: 7,
        column: expect.any(Number),
        severity: 'warning',
      },
    ]);
    // The names this report used before 0.62.
    expect(broken).not.toHaveProperty('col');
    expect(broken.error).not.toHaveProperty('col');
    expect(legacy.warnings[0]).not.toHaveProperty('rule');
    expect(r.stdout).not.toContain('"warn"');
  });

  it('--format json is silent on stderr', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'ok.md')], tmp);
    expect(r.stderr).toBe('');
  });

  it('exits 2 for unknown --format value', () => {
    const r = run(['--format', 'xml'], '.');
    expect(r.status).toBe(2);
  });

  it('validates .mmd files', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'diagram.mmd'), 'flowchart LR\n  A-->B\n');
    const r = run([join(tmp, 'diagram.mmd')], tmp);
    expect(r.status).toBe(0);
  });

  it('emits an error for duplicate node IDs in text mode (exit 1)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    // duplicate-ids defaults to error severity → fails the run without --strict.
    const r = run([join(tmp, 'dup.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('error:');
    expect(r.stdout).toContain('duplicate-ids');
  });

  it('--no-semantic suppresses all rule findings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    const r = run(['--no-semantic', join(tmp, 'dup.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('duplicate-ids');
  });

  it('emits a warning (not a failure) for a warn-severity rule', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    // Legacy `graph` keyword → prefer-flowchart, a warn-severity rule.
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('warning:');
    expect(r.stdout).toContain('prefer-flowchart');
  });

  it('--strict causes exit 1 when only warnings present', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--strict', join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
  });

  it('--quiet suppresses warning lines but not errors', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const withWarnings = run([join(tmp, 'warn.md')], tmp);
    const withQuiet = run(['--quiet', join(tmp, 'warn.md')], tmp);
    expect(withWarnings.stdout).toContain('warning:');
    expect(withQuiet.stdout).not.toContain('warning:');
  });

  it('summary line includes warning count when warnings exist', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run([join(tmp, 'warn.md')], tmp);
    expect(r.stderr).toContain('1 warning');
  });

  // Under --strict a warning IS a failure, so --quiet's "only failures" contract
  // must still surface it — otherwise CI goes red with no diagnostics at all.
  it('--quiet --strict still reports the warning that fails the run', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--quiet', '--strict', join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('warning:');
    expect(r.stdout).toContain('prefer-flowchart');
  });

  it('--quiet --strict still counts the warning in the summary', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--quiet', '--strict', join(tmp, 'warn.md')], tmp);
    expect(r.stderr).toContain('1 warning');
  });

  // strict also arrives via config, so the fix cannot key off the --strict flag.
  it('--quiet with strict from config still reports the warning', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ strict: true }),
    );
    const r = run(['--quiet', join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('prefer-flowchart');
  });

  it('--quiet --strict still suppresses per-file progress', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--quiet', '--strict', join(tmp, 'warn.md')], tmp);
    expect(r.stderr).not.toContain('scanning');
  });

  // "all valid" alongside exit 1 is a contradiction; strict warnings are failures.
  it('does not report "all valid" when strict warnings fail the run', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--strict', join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain('all valid');
    expect(r.stderr).toContain('1 warning');
  });

  it('still reports "all valid" under --strict when there are no warnings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--strict', join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('all valid');
  });

  it('--format json includes findings with severity for duplicate node IDs', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'dup.md')], tmp);
    // An error-severity finding fails the run even though the diagram parses.
    expect(r.status).toBe(1);
    const json = JSON.parse(r.stdout);
    expect(json.version).toBe('0.86.3');
    expect(json.files[0].diagrams[0].ok).toBe(true);
    expect(json.files[0].diagrams[0].warnings).toHaveLength(1);
    expect(json.files[0].diagrams[0].warnings[0].ruleId).toBe('duplicate-ids');
    expect(json.files[0].diagrams[0].warnings[0].severity).toBe('error');
    // docs/json-output.md promises every number in the report is a file line,
    // including the ones quoted inside `message`. The fence opens on line 1,
    // so the declarations are on file lines 3 and 4.
    expect(json.files[0].diagrams[0].warnings[0].line).toBe(4);
    expect(json.files[0].diagrams[0].warnings[0].message).toContain('(line 3)');
    expect(json.files[0].diagrams[0].warnings[0].message).toContain('(line 4)');
    expect(json.summary.warnings).toBe(1);
  });

  it('--format json with --no-semantic omits warnings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    const r = run(
      ['--format', 'json', '--no-semantic', join(tmp, 'dup.md')],
      tmp,
    );
    expect(r.status).toBe(0);
    const json = JSON.parse(r.stdout);
    expect(json.files[0].diagrams[0].warnings).toEqual([]);
    expect(json.summary.warnings).toBe(0);
  });

  it('reports correct line number for .mmd file findings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    // Body line 1 = file line 1 (no fence opener in .mmd files)
    // A[Start] is line 2, A[Begin] is line 3 → finding should report line 3
    writeFileSync(
      join(tmp, 'dup.mmd'),
      'flowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n',
    );
    // duplicate-ids is an error → exit 1.
    const r = run([join(tmp, 'dup.mmd')], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('error:');
    // Line 3 is where the conflicting A[Begin] declaration appears
    expect(r.stdout).toContain(':3:');
  });

  it('--format json with --strict exits 1 when only warnings present', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    // graph LR → prefer-flowchart, a warn-severity rule (no error findings).
    writeFileSync(join(tmp, 'warn.md'), '```mermaid\ngraph LR\n  A-->B\n```\n');
    const r = run(['--format', 'json', '--strict', join(tmp, 'warn.md')], tmp);
    expect(r.status).toBe(1);
  });
});
