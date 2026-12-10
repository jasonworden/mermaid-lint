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

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

function run(args: string[], cwd: string, env?: Record<string, string>) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
  });
}

function runWithStdin(args: string[], cwd: string, stdinContent: string) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    input: stdinContent,
  });
}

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
    expect(msgLine).toContain('sequence message is missing a colon');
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

  it('--quiet suppresses per-file progress', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const noisy = run([join(tmp, 'ok.md')], tmp);
    const quiet = run(['--quiet', join(tmp, 'ok.md')], tmp);
    expect(quiet.stderr.length).toBeLessThan(noisy.stderr.length);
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
    expect(json.version).toBe('0.62.0');
    expect(json.files).toHaveLength(1);
    expect(json.files[0].diagrams[0].ok).toBe(true);
    expect(json.files[0].diagrams[0].type).toBe('flowchart');
    expect(json.summary.diagrams).toBe(1);
    expect(json.summary.ok).toBe(1);
    expect(json.summary.errors).toBe(0);
  });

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
    // No Tier 1 rule claims this failure, so the declutter fallback carries
    // no suggestion/fixable — confirm they're genuinely absent, not null.
    const error = json.files[0].diagrams[0].error as Record<string, unknown>;
    expect('suggestion' in error).toBe(false);
    expect('fixable' in error).toBe(false);
  });

  it('--format json includes raw, suggestion, and fixable for a fixable parse error', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
    writeFileSync(
      join(tmp, 'bad.md'),
      '```mermaid\nsequenceDiagram\n  Alice->>Bob hello there\n```\n',
    );
    const r = run(['--format', 'json', join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    const json = JSON.parse(r.stdout);
    const error = json.files[0].diagrams[0].error;
    expect(error.message).toBe('sequence message is missing a colon');
    expect(error.suggestion).toBe('  Alice->>Bob: hello there');
    expect(error.fixable).toBe(true);
    expect(typeof error.raw).toBe('string');
    expect(error.raw.length).toBeGreaterThan(0);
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
    expect(json.version).toBe('0.62.0');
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
  describe('rollup and doctor hint', () => {
    const twoRules =
      '```mermaid\nflowchart LR\n  A --> A\n  B --> B\n  A[x]\n  A[y]\n```\n';
    const oneRule = '```mermaid\nflowchart LR\n  A --> A\n  B --> B\n```\n';
    const fixture = (content: string) => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(join(tmp, 'doc.md'), content);
      return tmp;
    };

    it('rollup line appears on stderr with two rules', () => {
      const tmp = fixture(twoRules);
      const r = run(['doc.md'], tmp);
      expect(r.stderr).toContain(
        '  most common: no-self-loop ×2, duplicate-ids ×1',
      );
      expect(r.stdout).not.toContain('most common:');
    });

    it('rollup absent with one rule', () => {
      const r = run(['doc.md'], fixture(oneRule));
      expect(r.stderr).not.toContain('most common:');
    });

    it('rollup shown under --quiet', () => {
      const r = run(['--quiet', 'doc.md'], fixture(twoRules));
      expect(r.stderr).toContain('most common:');
    });

    for (const format of ['json', 'sarif']) {
      it(`no rollup or hint with --format ${format}: stderr stays silent`, () => {
        const r = run(['--format', format, 'doc.md'], fixture(twoRules));
        expect(r.stderr).toBe('');
      });
    }

    it('no doctor hint when not a TTY', () => {
      const r = run(['doc.md'], fixture(twoRules));
      expect(r.stderr).not.toContain('mermaid-lint doctor');
    });

    // A mode-000 file passes discovery but fails to read. chmod is a no-op on
    // Windows and root ignores it, so neither can produce the failure.
    it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)(
      '--format json counts an unreadable path as unknown in summary.types',
      () => {
        const tmp = fixture(oneRule);
        writeFileSync(join(tmp, 'adir.md'), oneRule);
        chmodSync(join(tmp, 'adir.md'), 0o000);
        const r = run(['--format', 'json', 'doc.md', 'adir.md'], tmp);
        const { files, summary } = JSON.parse(r.stdout);
        expect(summary.types.unknown).toBe(1);
        expect(files[1].diagrams[0]).toMatchObject({ line: 0, column: 0 });
        expect(summary.diagrams).toBe(
          Object.values<number>(summary.types).reduce((a, b) => a + b, 0),
        );
      },
    );

    it('--format json is unchanged by the rollup', () => {
      const r = run(['--format', 'json', 'doc.md'], fixture(twoRules));
      expect(r.stderr).toBe('');
      const out = JSON.parse(r.stdout);
      expect(out.summary.types).toEqual({ flowchart: 1 });
    });
  });

  describe('doctor', () => {
    const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;

    function doctorFixture(): string {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      writeFileSync(
        join(tmp, 'flows.md'),
        `${fence('flowchart LR\n  A --> A')}\n${fence('flowchart LR\n  A --> B')}`,
      );
      writeFileSync(
        join(tmp, 'broken.md'),
        fence('sequenceDiagram\n  Alice->>Bob hello there'),
      );
      writeFileSync(
        join(tmp, 'prose.md'),
        '<!-- mermaid-lint-disable-file duplicate-ids: legacy -->\n\nNo diagrams here.\n',
      );
      return tmp;
    }

    it('--format json reports counts, errors and suppressions', () => {
      const r = run(['doctor', '--all', '--format', 'json'], doctorFixture());
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      const out = JSON.parse(r.stdout);
      expect(out.version).toMatch(/^\d+\.\d+\.\d+/);
      expect(out.diagrams).toBe(3);
      expect(out.files).toEqual({ scanned: 3, withDiagrams: 2, unreadable: 0 });
      expect(out.types).toEqual({ flowchart: 2, sequenceDiagram: 1 });
      expect(out.errors.byRule.mermaid).toBe(1);
      expect(out.warnings.byRule).toEqual({
        'no-self-loop': 1,
        'suppression-unused': 1,
      });
      expect(out.suppressions).toEqual({ total: 1, stale: 1 });
      expect(out.facts).toContain('2 diagram types in use');
    });

    it('text exits 0 despite a parse error', () => {
      const r = run(['doctor', '--all'], doctorFixture());
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('🩺 3 diagrams in 2 files');
      // Progress lines are for a TTY only.
      expect(r.stderr).toBe('');
    });

    it('ignores the config file format', () => {
      const tmp = doctorFixture();
      writeFileSync(join(tmp, '.mermaidlintrc'), '{ "format": "json" }\n');
      const r = run(['doctor', '--all'], tmp);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('🩺 3 diagrams in 2 files');
    });

    it('--no-semantic makes stale unknown', () => {
      const r = run(
        ['doctor', '--all', '--no-semantic', '--format', 'json'],
        doctorFixture(),
      );
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout).suppressions).toEqual({
        total: 1,
        stale: null,
      });
    });

    it('a config that turns suppression-unused off makes stale unknown', () => {
      const tmp = doctorFixture();
      writeFileSync(
        join(tmp, '.mermaidlintrc'),
        '{ "rules": { "suppression-unused": "off" } }\n',
      );
      const r = run(['doctor', '--all', '--format=json'], tmp);
      expect(JSON.parse(r.stdout).suppressions.stale).toBeNull();
    });

    for (const flag of ['--fix', '--strict', '--quiet', '-']) {
      it(`rejects ${flag} as a usage error`, () => {
        const r = run(['doctor', flag], doctorFixture());
        expect(r.status).toBe(2);
        expect(r.stderr).toContain(`${flag} is not supported by doctor`);
        expect(r.stdout).toBe('');
      });
    }

    for (const [flag, argv] of [
      ['--changed', ['--changed']],
      ['--since', ['--since', 'HEAD']],
      ['--since', ['--since=HEAD']],
      ['--cache', ['--cache']],
      ['--cache-location', ['--cache-location', 'c.json']],
      ['--cache-location', ['--cache-location=c.json']],
    ] as const) {
      it(`rejects ${argv.join(' ')} as a usage error`, () => {
        const dir = doctorFixture();
        const r = run(['doctor', '--all', ...argv], dir);
        expect(r.status).toBe(2);
        expect(r.stderr).toContain(`${flag} is not supported by doctor`);
        expect(r.stdout).toBe('');
        expect(existsSync(join(dir, '.mermaidlintcache'))).toBe(false);
        expect(existsSync(join(dir, 'c.json'))).toBe(false);
      });
    }

    it('lists the rejected lint-run flags in --help', () => {
      const r = run(['doctor', '--help'], '.');
      expect(r.status).toBe(0);
      for (const flag of ['--changed', '--since', '--cache-location']) {
        expect(r.stdout).toContain(flag);
      }
    });

    it('rejects --format sarif', () => {
      const r = run(['doctor', '--format', 'sarif'], doctorFixture());
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(
        '--format must be text, json, mermaid, badge or markdown, got: sarif',
      );
    });

    it('never reads or writes the lint cache', () => {
      const dir = doctorFixture();
      const pristine = doctorFixture();
      const cachePath = join(dir, '.mermaidlintcache');

      // Build a real cache with the lint CLI, then tamper the stored entries
      // (keeping each file's hash and the cache key valid) so a replay would
      // change what doctor reports.
      run(['--all', '--cache'], dir);
      const cache = JSON.parse(readFileSync(cachePath, 'utf8'));
      for (const file of Object.values<{
        blocks: { type: string; diagnostics: { ruleId: string }[] }[];
      }>(cache.files)) {
        for (const block of file.blocks) {
          block.type = 'tamperedType';
          for (const d of block.diagnostics) d.ruleId = 'tampered-rule';
        }
      }
      writeFileSync(cachePath, JSON.stringify(cache));

      // Precondition: the lint run does replay the tampered cache.
      const replay = run(['--all', '--cache'], dir);
      expect(replay.stdout).toContain('tampered-rule');

      const tamperedBytes = readFileSync(cachePath);
      const r = run(['doctor', '--all', '--format', 'json'], dir);
      const expected = run(['doctor', '--all', '--format', 'json'], pristine);
      expect(r.stdout).toBe(expected.stdout);
      expect(r.stdout).not.toContain('tampered');
      expect(readFileSync(cachePath).equals(tamperedBytes)).toBe(true);
    });

    it('--format badge prints a shields endpoint', () => {
      const r = run(['doctor', '--all', '--format', 'badge'], doctorFixture());
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      expect(JSON.parse(r.stdout)).toEqual({
        schemaVersion: 1,
        label: 'mermaid',
        message: '3 diagrams · 1 error',
        color: 'red',
      });
    });

    it('--format mermaid prints an unfenced pie chart', () => {
      const r = run(
        ['doctor', '--all', '--format', 'mermaid'],
        doctorFixture(),
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      expect(r.stdout.startsWith('pie')).toBe(true);
    });

    it('--format markdown prints a report with a mermaid fence', () => {
      const r = run(
        ['doctor', '--all', '--format', 'markdown'],
        doctorFixture(),
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toBe('');
      expect(r.stdout.startsWith('## 🩺')).toBe(true);
      expect(r.stdout).toContain('```mermaid\npie showData');
    });

    it('rejects an unknown --format', () => {
      const r = run(['doctor', '--format', 'xml'], doctorFixture());
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(
        '--format must be text, json, mermaid, badge or markdown, got: xml',
      );
    });

    it('the lint run still rejects doctor-only formats', () => {
      const r = run(['--format', 'badge'], doctorFixture());
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(
        '--format must be text, json, or sarif, got: badge',
      );
    });

    it('exits 2 with the lint run message when no files are found', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-'));
      const r = run(['doctor', '--all'], tmp);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('no supported files found on disk');
    });

    it('never writes files', () => {
      const tmp = doctorFixture();
      const before = readFileSync(join(tmp, 'broken.md'), 'utf8');
      run(['doctor', '--all'], tmp);
      expect(readFileSync(join(tmp, 'broken.md'), 'utf8')).toBe(before);
    });

    // A mode-000 file passes discovery but fails to read. chmod is a no-op on
    // Windows and root ignores it, so neither can produce the failure.
    it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)(
      'warns on stderr about an unreadable file and still reports',
      () => {
        const tmp = doctorFixture();
        writeFileSync(join(tmp, 'locked.md'), fence('flowchart LR\n  A --> B'));
        chmodSync(join(tmp, 'locked.md'), 0o000);
        const r = run(['doctor', '--all', '--format', 'json'], tmp);
        expect(r.status).toBe(0);
        expect(r.stderr).toMatch(/^warning: cannot read locked\.md: /);
        const out = JSON.parse(r.stdout);
        expect(out.files).toEqual({
          scanned: 3,
          withDiagrams: 2,
          unreadable: 1,
        });
        expect(out.diagrams).toBe(3);
      },
    );

    for (const helpFlag of ['--help', '-h']) {
      it(`prints doctor usage for ${helpFlag}`, () => {
        const r = run(['doctor', helpFlag], '.');
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('Usage: mermaid-lint doctor');
        expect(r.stderr).toBe('');
      });
    }

    it('mermaid-lint --help lists doctor', () => {
      const r = run(['--help'], '.');
      expect(r.stdout).toContain('mermaid-lint doctor');
    });
  });
});
