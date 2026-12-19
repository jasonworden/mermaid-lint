// A finding's related locations (#439): the context mermaid 13 lists with a
// warning, printed as notes under the finding, in JSON as `related`, and in
// SARIF as `relatedLocations`. A note is never counted.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './cli-helpers.js';

const VENN = 'venn-beta\n  set A\n  set B\n  union A,B\n  union A,B\n  set A\n';
const RADAR =
  'radar-beta\n  axis A, B, C\n  curve one{1, 2, 3}\n  max 2\n  min 2\n';

/** A directory with `files` and a config turning the noisy rules off. */
function project(
  files: Record<string, string>,
  rules: Record<string, string> = {},
): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-related-'));
  writeFileSync(
    join(dir, '.mermaidlintrc.json'),
    JSON.stringify({
      rules: {
        'require-acc-title': 'off',
        'no-experimental': 'off',
        ...rules,
      },
    }),
  );
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe('text output', () => {
  it('prints each related location as a note under its finding', () => {
    const dir = project({ 'v.mmd': VENN });
    const r = run(['v.mmd'], dir, { NO_COLOR: '1' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(
      [
        'v.mmd:5:3: warning: mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once.',
        '    v.mmd:4:3: note: First declared here: `union A,B`.',
        'v.mmd:6:3: warning: mermaid/VENN_DUPLICATE: Also repeated: `set A`.',
        '    v.mmd:2:3: note: First declared here: `set A`.',
        '',
      ].join('\n'),
    );
    // Two findings, though four lines: a note is not counted.
    expect(r.stderr).toContain(
      'checked 1 diagram in 1 file — all valid, 2 warnings',
    );
  });

  it('maps a fenced block’s notes to document lines', () => {
    const dir = project({
      'v.md': `# Venn\n\nSome text.\n\n\`\`\`mermaid\n${VENN}\`\`\`\n`,
    });
    const r = run(['v.md'], dir, { NO_COLOR: '1' });
    expect(r.stdout).toContain(
      'v.md:10:3: warning: mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once.\n    v.md:9:3: note: First declared here: `union A,B`.\n',
    );
    expect(r.stdout).toContain(
      'v.md:11:3: warning: mermaid/VENN_DUPLICATE: Also repeated: `set A`.\n    v.md:7:3: note: First declared here: `set A`.\n',
    );
  });

  it('prints every note of a code that is not listed under its one finding', () => {
    const dir = project({ 'r.mmd': RADAR });
    const r = run(['r.mmd'], dir, { NO_COLOR: '1' });
    expect(r.stdout).toContain(
      'r.mmd:4:3: warning: mermaid/RADAR_EMPTY_RANGE: `max 2` and `min 2` are the same value: every curve is drawn at the centre.\n    r.mmd:5:3: note: The `min` option.\n    r.mmd:3:9: note: The curve `one`, drawn at the centre.\n',
    );
  });

  it('hides a warning’s notes with the warning under --quiet, and shows an error’s', () => {
    const quiet = run(['--quiet', 'v.mmd'], project({ 'v.mmd': VENN }), {
      NO_COLOR: '1',
    });
    expect(quiet.stdout).toBe('');

    const errors = run(
      ['--quiet', 'v.mmd'],
      project({ 'v.mmd': VENN }, { 'mermaid/VENN_DUPLICATE': 'error' }),
      { NO_COLOR: '1' },
    );
    expect(errors.status).toBe(1);
    expect(errors.stdout).toContain(
      'v.mmd:6:3: error: mermaid/VENN_DUPLICATE: Also repeated: `set A`.\n    v.mmd:2:3: note: First declared here: `set A`.\n',
    );
    expect(errors.stdout.match(/note:/g)).toHaveLength(2);
  });

  it('replays the notes from the cache', () => {
    const dir = project({ 'v.mmd': VENN });
    const first = run(['--cache', 'v.mmd'], dir, { NO_COLOR: '1' });
    const second = run(['--cache', 'v.mmd'], dir, { NO_COLOR: '1' });
    expect(first.stdout).toContain('note:');
    expect(second.stdout).toBe(first.stdout);
  });

  it('prints the notes in check too', () => {
    const r = run(['check', 'v.mmd'], project({ 'v.mmd': VENN }), {
      NO_COLOR: '1',
    });
    expect(r.stdout).toContain(
      'v.mmd:6:3: warning: mermaid/VENN_DUPLICATE: Also repeated: `set A`.\n    v.mmd:2:3: note: First declared here: `set A`.\n',
    );
  });
});

describe('--format json', () => {
  it('gives a finding its related locations, and counts none of them', () => {
    const dir = project({ 'v.mmd': VENN, 'r.mmd': RADAR });
    const r = run(['--format', 'json', 'v.mmd', 'r.mmd'], dir);
    const out = JSON.parse(r.stdout);
    expect(out.files[0].diagrams[0].warnings).toEqual([
      {
        ruleId: 'mermaid/VENN_DUPLICATE',
        message:
          'A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once.',
        line: 5,
        column: 3,
        severity: 'warning',
        related: [
          { line: 4, column: 3, message: 'First declared here: `union A,B`.' },
        ],
      },
      {
        ruleId: 'mermaid/VENN_DUPLICATE',
        message: 'Also repeated: `set A`.',
        line: 6,
        column: 3,
        severity: 'warning',
        related: [
          { line: 2, column: 3, message: 'First declared here: `set A`.' },
        ],
      },
    ]);
    expect(out.files[1].diagrams[0].warnings[0].related).toEqual([
      { line: 5, column: 3, message: 'The `min` option.' },
      { line: 3, column: 9, message: 'The curve `one`, drawn at the centre.' },
    ]);
    expect(out.summary.warnings).toBe(3);
  });

  it('leaves the field out of a finding with no related locations', () => {
    const dir = project({ 'g.md': '```mermaid\ngraph LR\n  A-->B\n```\n' });
    const out = JSON.parse(run(['--format', 'json', 'g.md'], dir).stdout);
    const [warning] = out.files[0].diagrams[0].warnings;
    expect(warning.ruleId).toBe('prefer-flowchart');
    expect(warning).not.toHaveProperty('related');
  });
});

describe('--format sarif', () => {
  it('gives a result relatedLocations in the same artifact', () => {
    const dir = project({ 'v.mmd': VENN });
    const r = run(['--format', 'sarif', 'v.mmd'], dir);
    const sarif = JSON.parse(r.stdout);
    const results = sarif.runs[0].results;
    expect(results).toHaveLength(2);
    expect(results[1].locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: 'v.mmd' },
      region: { startLine: 6, startColumn: 3 },
    });
    expect(results[1].relatedLocations).toEqual([
      {
        physicalLocation: {
          artifactLocation: { uri: 'v.mmd' },
          region: { startLine: 2, startColumn: 3 },
        },
        message: { text: 'First declared here: `set A`.' },
      },
    ]);
  });
});
