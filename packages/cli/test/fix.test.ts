import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

function cli(args: string[], cwd: string) {
  const { NO_COLOR: _, FORCE_COLOR: __, ...inherited } = process.env;
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...inherited, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
}
const run = (args: string[], cwd: string) => cli(['fix', ...args], cwd);

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-fix-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
/** A `->` arrow --fix corrects, inside a subgraph fmt indents. */
const BOTH_MMD = 'flowchart TD\nsubgraph S\nA -> B\nend\n';
const BOTH_FIXED_MMD =
  'flowchart TD\n    subgraph S\n        A --> B\n    end\n';

describe('mermaid-lint fix', () => {
  it.each([
    ['.mmd', 'flow.mmd', BOTH_MMD, BOTH_FIXED_MMD],
    ['fenced Markdown', 'doc.md', md(BOTH_MMD), md(BOTH_FIXED_MMD)],
  ])(
    'applies --fix and fmt to %s, and check then passes',
    (_, name, src, out) => {
      const dir = project({ [name]: src });
      expect(cli(['check', name], dir).status).toBe(1);

      const r = run([name], dir);

      expect(r.status).toBe(0);
      expect(readFileSync(join(dir, name), 'utf8')).toBe(out);
      expect(r.stderr).toContain(`fixed: ${name}`);
      expect(r.stderr).toContain('fixed 1 file');
      expect(cli(['check', name], dir).status).toBe(0);
    },
  );

  it('writes what --fix then fmt write, run apart', () => {
    const src = md(`${BOTH_MMD}`);
    const together = project({ 'doc.md': src });
    const apart = project({ 'doc.md': src });

    run(['doc.md'], together);
    cli(['--fix', 'doc.md'], apart);
    cli(['fmt', 'doc.md'], apart);

    expect(readFileSync(join(together, 'doc.md'), 'utf8')).toBe(
      readFileSync(join(apart, 'doc.md'), 'utf8'),
    );
  });

  it('is idempotent: a second run changes nothing', () => {
    const src = `${md(BOTH_MMD)}\n${md('sequenceDiagram\nalt ok\nAlice->>Bob hello\nend\n')}`;
    const dir = project({ 'doc.md': src, 'flow.mmd': BOTH_MMD });
    expect(run(['doc.md', 'flow.mmd'], dir).status).toBe(0);
    const first = {
      md: readFileSync(join(dir, 'doc.md'), 'utf8'),
      mmd: readFileSync(join(dir, 'flow.mmd'), 'utf8'),
    };
    expect(first.md).not.toBe(src);

    const again = run(['doc.md', 'flow.mmd'], dir);

    expect(again.status).toBe(0);
    expect(again.stderr).not.toContain('fixed:');
    expect(again.stderr).toContain('fixed 0 files');
    expect(readFileSync(join(dir, 'doc.md'), 'utf8')).toBe(first.md);
    expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(first.mmd);
  });

  it('reports what is left at its line in the formatted file', () => {
    // fmt drops the blank-line run, so the self-loop moves up two lines,
    // and the subgraph indent moves its column.
    const src = 'flowchart TD\nA -> B\n\n\n\nsubgraph S\nC --> C\nend\n';
    const dir = project({ 'flow.mmd': src });

    const r = run(['flow.mmd'], dir);

    const written = readFileSync(join(dir, 'flow.mmd'), 'utf8');
    expect(written).toBe(
      'flowchart TD\n    A --> B\n\n    subgraph S\n        C --> C\n    end\n',
    );
    // A warning is not a failure.
    expect(r.status).toBe(0);
    const lint = cli(['flow.mmd'], dir);
    expect(r.stdout).toBe(lint.stdout);
    expect(r.stdout).toMatch(/^flow\.mmd:5:\d+: warning: no-self-loop/);
  });

  it('exits 1 when an error only a person can fix remains, after writing', () => {
    // fmt lays it out; nothing fixes a dangling arrow.
    const src = md('flowchart TD\nsubgraph S\nA -->\nend\n');
    const dir = project({ 'doc.md': src });

    const r = run(['doc.md'], dir);

    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^doc\.md:\d+:\d+: parse error:/);
    expect(r.stderr).toContain('1 failure left');
    expect(readFileSync(join(dir, 'doc.md'), 'utf8')).toBe(
      md('flowchart TD\n    subgraph S\n        A -->\n    end\n'),
    );
  });

  it('honors fmt.indent from the config, and --indent over it', () => {
    const dir = project({
      'flow.mmd': BOTH_MMD,
      '.mermaidlintrc.json': JSON.stringify({ fmt: { indent: 2 } }),
    });
    run(['flow.mmd'], dir);
    expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(
      'flowchart TD\n  subgraph S\n    A --> B\n  end\n',
    );
    run(['--indent', 'tab', 'flow.mmd'], dir);
    expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(
      'flowchart TD\n\tsubgraph S\n\t\tA --> B\n\tend\n',
    );
  });

  it.each([
    ['--fix'],
    ['--check'],
    ['--diff'],
    ['--format=json'],
    ['--cache'],
    ['-'],
  ])('rejects %s as a usage error', (flag) => {
    const dir = project({ 'flow.mmd': BOTH_MMD });
    const r = run([flag, 'flow.mmd'], dir);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('is not supported by fix');
    expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(BOTH_MMD);
  });

  it('exits 2 when no files are found', () => {
    const r = run(['nothing-*.md'], project({}));
    expect(r.status).toBe(2);
  });

  it('keeps --fix working, without formatting', () => {
    const dir = project({ 'flow.mmd': BOTH_MMD });
    cli(['--fix', 'flow.mmd'], dir);
    expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(
      'flowchart TD\nsubgraph S\nA --> B\nend\n',
    );
  });
});
