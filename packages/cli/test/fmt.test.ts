import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UNSUFFIXED_DIAGRAMS } from './cli-helpers.js';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

// Color off unless a test turns it on, whatever the environment running the
// suite says.
const NO_COLOR = { NO_COLOR: '1', FORCE_COLOR: '0' };
// Without NO_COLOR: Node 22 warns on stderr when both are set.
const COLOR = { FORCE_COLOR: '1' };

function run(
  args: string[],
  cwd: string,
  input?: string,
  env: Record<string, string> = NO_COLOR,
) {
  const { NO_COLOR: _, FORCE_COLOR: __, ...inherited } = process.env;
  return spawnSync(process.execPath, [BIN, 'fmt', ...args], {
    cwd,
    encoding: 'utf8',
    input,
    env: { ...inherited, ...env },
  });
}

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-fmt-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const MESSY_MD =
  '# Doc\n\n```mermaid\nflowchart TD\nsubgraph S\nA-->B\nend\n```\n';
const TIDY_MD =
  '# Doc\n\n```mermaid\nflowchart TD\n    subgraph S\n        A-->B\n    end\n```\n';
const TIDY_MMD = 'sequenceDiagram\n    A->>B: hi\n';

describe('mermaid-lint fmt', () => {
  it('rewrites files that need it and leaves the rest alone', () => {
    const dir = project({ 'a.md': MESSY_MD, 'b.mmd': TIDY_MMD });
    const r = run(['a.md', 'b.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe(
      'formatted: a.md\nformatted 1 of 2 diagrams in 1 file\n',
    );
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(TIDY_MD);
    expect(readFileSync(join(dir, 'b.mmd'), 'utf8')).toBe(TIDY_MMD);
  });

  it('--check lists files that would change, writes nothing, and exits 1', () => {
    const dir = project({ 'a.md': MESSY_MD, 'b.mmd': TIDY_MMD });
    const r = run(['--check', 'a.md', 'b.mmd'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('a.md\n');
    expect(r.stderr).toBe(
      '1 file would be reformatted; run mermaid-lint fmt\n',
    );
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(MESSY_MD);
  });

  it('--check exits 0 when everything is formatted', () => {
    const dir = project({ 'a.md': TIDY_MD });
    const r = run(['--check', 'a.md'], dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('1 diagram in 1 file — all formatted\n');
  });

  it('--indent sets the indentation', () => {
    const dir = project({ 'a.mmd': 'graph TD\nA-->B\n' });
    expect(run(['--indent', 'tab', 'a.mmd'], dir).status).toBe(0);
    expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(
      'graph TD\n\tA-->B\n',
    );
  });

  it('takes the indent from the config file, and --indent overrides it', () => {
    const dir = project({
      'a.mmd': 'graph TD\nA-->B\n',
      '.mermaidlintrc': JSON.stringify({ fmt: { indent: 2 } }),
    });
    expect(run(['a.mmd'], dir).status).toBe(0);
    expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(
      'graph TD\n  A-->B\n',
    );
    expect(run(['--indent', '3', 'a.mmd'], dir).status).toBe(0);
    expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(
      'graph TD\n   A-->B\n',
    );
  });

  it('rejects an invalid fmt.indent in the config file', () => {
    const dir = project({
      'a.mmd': 'graph TD\nA-->B\n',
      '.mermaidlintrc': JSON.stringify({ fmt: { indent: 9 } }),
    });
    const r = run(['a.mmd'], dir);
    expect(r.status).toBe(2);
    expect(r.stderr).toBe(
      'config error: fmt.indent must be a number of spaces from 1 to 8, or "tab", got: 9\n',
    );
  });

  it('formats stdin to stdout', () => {
    const dir = project({});
    const r = run(['-'], dir, MESSY_MD);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(TIDY_MD);
  });

  it('formats a bare diagram on stdin as one diagram', () => {
    const dir = project({});
    const r = run(['-'], dir, 'graph TD\nA-->B\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('graph TD\n    A-->B\n');
  });

  // The count on stderr is what tells a diagram from Markdown with none:
  // fmt leaves some types as written, so the output alone cannot.
  it.each(Object.entries(UNSUFFIXED_DIAGRAMS))(
    'formats a bare `%s` diagram on stdin, its keyword without -beta',
    (_keyword, body) => {
      const r = run(['-'], project({}), body);
      expect(r.status).toBe(0);
      expect(r.stderr).toMatch(
        /^(1 diagram in 1 file — all formatted|formatted 1 of 1 diagram in 1 file)\n$/,
      );
      const again = run(['-'], project({}), r.stdout);
      expect(again.stdout).toBe(r.stdout);
      expect(again.stderr).toBe('1 diagram in 1 file — all formatted\n');
    },
  );

  it('lays out a bare `sankey` diagram as `sankey-beta` is laid out', () => {
    const body = '\n\nA,B,10   \n\n\n\nB,C,5\n';
    const plain = run(['-'], project({}), `sankey${body}`);
    const beta = run(['-'], project({}), `sankey-beta${body}`);
    expect(plain.status).toBe(0);
    expect(plain.stderr).toBe(beta.stderr);
    expect(plain.stdout).toBe(beta.stdout.replace('sankey-beta', 'sankey'));
  });

  it('leaves Markdown that opens with a keyword in prose as it is', () => {
    const text = 'packet loss was high   \n\nThe router dropped them.\n';
    const r = run(['-'], project({}), text);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(text);
    expect(r.stderr).toBe('found no Mermaid diagrams in 1 file\n');
  });

  it('--check on stdin exits 1 without printing the document', () => {
    const dir = project({});
    const r = run(['--check', '-'], dir, MESSY_MD);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('<stdin> would be reformatted\n');
  });

  it('refuses stdin combined with paths', () => {
    const dir = project({ 'a.md': MESSY_MD });
    const r = run(['-', 'a.md'], dir, MESSY_MD);
    expect(r.status).toBe(2);
    expect(r.stderr).toBe('error: - cannot be combined with paths for fmt\n');
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(MESSY_MD);
  });

  it('honors the config file fences setting', () => {
    const tilde = '~~~mermaid\ngraph TD\nA-->B\n~~~\n';
    const dir = project({
      'a.md': tilde,
      '.mermaidlintrc': JSON.stringify({ fences: ['backtick'] }),
    });
    const r = run(['--check', 'a.md'], dir);
    expect(r.status).toBe(0);
  });

  it('exits 2 when no files match', () => {
    const dir = project({});
    const r = run(['nothing-*.md'], dir);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no files matched the given paths\n');
  });
});

describe('mermaid-lint fmt notes', () => {
  const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;

  it.each([
    [
      'unbalanced blocks',
      md('flowchart TD\nA --> B\nend\n'),
      'a.md:3: left unformatted: its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)',
    ],
    [
      'an open string',
      md('sequenceDiagram\nA->>B: say "hi\nB->>A: ok\n'),
      'a.md:3: left unformatted: an odd number of `"` leaves a string open',
    ],
    [
      "a line without the fence's indentation",
      '- item\n  ```mermaid\n  graph TD\nA-->B\n  ```\n',
      "a.md:2: left unformatted: a line lacks the fence's indentation",
    ],
    [
      'mixed line endings',
      '```mermaid\r\ngraph TD\nA-->B\r\n```\n',
      'a.md:1: left unformatted: it mixes CRLF and LF line endings',
    ],
    [
      'another line break',
      md('graph TD\nA-->B\u2028C\n'),
      'a.md:3: left unformatted: it holds a lone CR, VT, FF, NEL, U+2028 or U+2029 outside a string, which some mermaid lexers read as a line break',
    ],
    [
      'an unclosed fence',
      'text\n```mermaid\ngraph TD\nA-->B\n',
      'a.md:2: left unformatted: its fence is never closed',
    ],
    [
      'a mermaid-lint-fmt: off line',
      md('flowchart TD\n%% mermaid-lint-fmt: off\nsubgraph S\n      A\nend\n'),
      'a.md:3: left unformatted: formatting is turned off by a `%% mermaid-lint-fmt: off` line',
    ],
  ])('notes a diagram left unformatted for %s', (_, src, note) => {
    const dir = project({ 'a.md': src });
    const r = run(['a.md'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe(
      `note: ${note}\n1 diagram in 1 file — 0 formatted, 1 diagram left unformatted\n`,
    );
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(src);
  });

  it('notes under --check without failing it', () => {
    const dir = project({ 'a.md': md('graph TD\nend\n') });
    const r = run(['--check', 'a.md'], dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/^note: a\.md:3: left unformatted: /);
  });

  it('--quiet suppresses the notes but not the summary', () => {
    const dir = project({ 'a.md': md('graph TD\nend\n') });
    const r = run(['--quiet', 'a.md'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe(
      '1 diagram in 1 file — 0 formatted, 1 diagram left unformatted\n',
    );
  });

  it('notes a .mmd file at line 1, and stdin as <stdin>', () => {
    const dir = project({ 'a.mmd': 'graph TD\nend\n' });
    expect(run(['a.mmd'], dir).stderr).toMatch(
      /^note: a\.mmd:1: left unformatted: its blocks/,
    );
    const r = run(['-'], dir, 'graph TD\nend\n');
    expect(r.stdout).toBe('graph TD\nend\n');
    expect(r.stderr).toMatch(/^note: <stdin>:1: left unformatted: its blocks/);
  });

  it('leaves a .mmd file with mermaid-lint-fmt: off alone, quietly under --quiet', () => {
    const src =
      'sequenceDiagram\n%% mermaid-lint-fmt: off\nloop x\nA->>B: m\nend\n';
    const dir = project({ 'a.mmd': src });
    const r = run(['--check', '--quiet', 'a.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe(
      '1 diagram in 1 file — 0 formatted, 1 diagram left unformatted\n',
    );
    expect(run(['a.mmd'], dir).stderr).toMatch(
      /^note: a\.mmd:1: left unformatted: formatting is turned off/,
    );
    expect(readFileSync(join(dir, 'a.mmd'), 'utf8')).toBe(src);
  });

  it('does not note a type fmt leaves alone', () => {
    const dir = project({ 'a.md': md('mindmap\n  root\nend\n') });
    expect(run(['a.md'], dir).stderr).toBe(
      '1 diagram in 1 file — all formatted\n',
    );
  });
});

describe('mermaid-lint fmt summary', () => {
  const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
  const UNBALANCED = md('graph TD\nend\n');

  it('counts what it wrote, and what it left unformatted', () => {
    const dir = project({
      'a.md': MESSY_MD + MESSY_MD,
      'b.mmd': 'graph TD\nA-->B\n',
      'c.md': UNBALANCED,
      'd.mmd': TIDY_MMD,
    });
    const r = run(['--quiet', 'a.md', 'b.mmd', 'c.md', 'd.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe(
      'formatted: a.md\nformatted: b.mmd\nformatted 3 of 5 diagrams in 2 files, 1 diagram left unformatted\n',
    );
  });

  it('says all formatted when a write run has nothing to do', () => {
    const dir = project({ 'a.md': TIDY_MD, 'b.mmd': TIDY_MMD });
    const r = run(['a.md', 'b.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('2 diagrams in 2 files — all formatted\n');
  });

  it('--check, dirty, counts files and diagrams left unformatted', () => {
    const dir = project({
      'a.md': MESSY_MD,
      'b.md': MESSY_MD,
      'c.md': UNBALANCED,
    });
    const r = run(['--check', '--quiet', 'a.md', 'b.md', 'c.md'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('a.md\nb.md\n');
    expect(r.stderr).toBe(
      '2 files would be reformatted, 1 diagram left unformatted; run mermaid-lint fmt\n',
    );
  });

  it('says when it found no diagrams', () => {
    const dir = project({ 'a.md': '# Doc\n', 'b.md': '# Doc\n' });
    const r = run(['a.md', 'b.md'], dir);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('found no Mermaid diagrams in 2 files\n');
    expect(run(['--check', 'a.md'], dir).stderr).toBe(
      'found no Mermaid diagrams in 1 file\n',
    );
  });

  it('summarizes stdin as one file, after the document on stdout', () => {
    const dir = project({});
    const r = run(['-'], dir, MESSY_MD);
    expect(r.stdout).toBe(TIDY_MD);
    expect(r.stderr).toBe('formatted 1 of 1 diagram in 1 file\n');
    expect(run(['--check', '-'], dir, TIDY_MD).stderr).toBe(
      '1 diagram in 1 file — all formatted\n',
    );
  });

  it('colors the labels and the summary when color is on', () => {
    const color = COLOR;
    const dir = project({ 'a.md': MESSY_MD, 'c.md': UNBALANCED });
    const check = run(['--check', 'a.md', 'c.md'], dir, undefined, color);
    expect(check.stderr).toContain('\u001b[36mnote:\u001b[39m c.md:3:');
    expect(check.stderr).toContain(
      '\u001b[31m1 file would be reformatted\u001b[39m, \u001b[33m1 diagram left unformatted\u001b[39m; run mermaid-lint fmt\n',
    );
    // stdout is the file list scripts read: never colored.
    expect(check.stdout).toBe('a.md\n');
    const write = run(['a.md'], dir, undefined, color);
    expect(write.stderr).toContain('\u001b[32mformatted:\u001b[39m a.md\n');
    expect(write.stderr).toContain(
      '\u001b[32mformatted 1 of 1 diagram\u001b[39m in 1 file\n',
    );
    const clean = run(['--check', 'a.md'], dir, undefined, color);
    expect(clean.stderr).toBe(
      '1 diagram in 1 file — \u001b[32mall formatted\u001b[39m\n',
    );
  });

  it('prints no color codes with color off', () => {
    const dir = project({ 'a.md': MESSY_MD, 'c.md': UNBALANCED });
    const r = run(['--check', 'a.md', 'c.md'], dir);
    expect(r.stderr).not.toContain('\u001b[');
  });
});

describe('mermaid-lint fmt --diff', () => {
  const MESSY_MMD = 'graph TD\nsubgraph S\nA-->B\nend\n';
  const MD_DIFF = [
    '--- a.md',
    '+++ a.md',
    '@@ -2,7 +2,7 @@',
    ' ',
    ' ```mermaid',
    ' flowchart TD',
    '-subgraph S',
    '-A-->B',
    '-end',
    '+    subgraph S',
    '+        A-->B',
    '+    end',
    ' ```',
    '',
  ].join('\n');

  it('prints a unified diff of a Markdown file, writes nothing, and exits 1', () => {
    const dir = project({ 'a.md': MESSY_MD, 'b.md': TIDY_MD });
    const r = run(['--check', '--diff', 'a.md', 'b.md'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe(MD_DIFF);
    expect(r.stderr).toBe(
      '1 file would be reformatted; run mermaid-lint fmt\n',
    );
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(MESSY_MD);
  });

  it('implies --check on its own', () => {
    const dir = project({ 'a.md': MESSY_MD });
    const r = run(['--diff', 'a.md'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe(MD_DIFF);
    expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(MESSY_MD);
  });

  it('diffs a .mmd file under its path', () => {
    const dir = project({ 'a.mmd': MESSY_MMD });
    const r = run(['--diff', 'a.mmd'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe(
      [
        '--- a.mmd',
        '+++ a.mmd',
        '@@ -1,4 +1,4 @@',
        ' graph TD',
        '-subgraph S',
        '-A-->B',
        '-end',
        '+    subgraph S',
        '+        A-->B',
        '+    end',
        '',
      ].join('\n'),
    );
  });

  it('diffs stdin as <stdin>', () => {
    const dir = project({});
    const r = run(['--diff', '-'], dir, MESSY_MD);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe(MD_DIFF.replace(/a\.md/g, '<stdin>'));
    expect(r.stderr).toBe('<stdin> would be reformatted\n');
  });

  it('prints nothing and exits 0 when everything is formatted', () => {
    const dir = project({ 'a.md': TIDY_MD, 'b.mmd': TIDY_MMD });
    const r = run(['--diff', 'a.md', 'b.mmd'], dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('2 diagrams in 2 files — all formatted\n');
  });

  it('keeps notes for diagrams left unformatted on stderr', () => {
    const dir = project({
      'a.md': MESSY_MD,
      'c.mmd': 'graph TD\nend\n',
    });
    const r = run(['--diff', 'a.md', 'c.mmd'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe(MD_DIFF);
    expect(r.stderr).toMatch(/^note: c\.mmd:1: left unformatted: /);
  });

  it('colors the diff when color is on', () => {
    const dir = project({ 'a.mmd': 'graph TD\nA-->B\n' });
    const r = run(['--diff', 'a.mmd'], dir, undefined, COLOR);
    expect(r.stdout).toBe(
      [
        '\u001b[1m--- a.mmd\u001b[22m',
        '\u001b[1m+++ a.mmd\u001b[22m',
        '\u001b[36m@@ -1,2 +1,2 @@\u001b[39m',
        ' graph TD',
        '\u001b[31m-A-->B\u001b[39m',
        '\u001b[32m+    A-->B\u001b[39m',
        '',
      ].join('\n'),
    );
  });
});
