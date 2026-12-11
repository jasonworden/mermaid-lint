import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

function cli(args: string[], cwd: string, input?: string) {
  const { NO_COLOR: _, FORCE_COLOR: __, ...inherited } = process.env;
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...inherited, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
}
const run = (args: string[], cwd: string, input?: string) =>
  cli(['fix', ...args], cwd, input);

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

  it.each([['--fix'], ['--format=json'], ['--cache']])(
    'rejects %s as a usage error',
    (flag) => {
      const dir = project({ 'flow.mmd': BOTH_MMD });
      const r = run([flag, 'flow.mmd'], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('is not supported by fix');
      expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(BOTH_MMD);
    },
  );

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

  describe('stdin (-)', () => {
    it.each([
      ['a bare diagram', BOTH_MMD, BOTH_FIXED_MMD],
      ['Markdown', md(BOTH_MMD), md(BOTH_FIXED_MMD)],
    ])('writes %s, fixed and formatted, to stdout', (_, src, out) => {
      const dir = project({});
      const r = run(['-'], dir, src);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe(out);
      expect(r.stderr).toContain('fixed <stdin>');
    });

    it('writes an already clean document back unchanged', () => {
      const r = run(['-'], project({}), BOTH_FIXED_MMD);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe(BOTH_FIXED_MMD);
      expect(r.stderr).toContain('fixed nothing');
    });

    it('reports what is left on stderr, keeping stdout the document', () => {
      const src = 'flowchart TD\nsubgraph S\nA -> B\nend\nC -->\n';
      const r = run(['-'], project({}), src);
      expect(r.status).toBe(1);
      expect(r.stdout).toBe(
        'flowchart TD\n    subgraph S\n        A --> B\n    end\n    C -->\n',
      );
      expect(r.stderr).toMatch(/<stdin>:5:\d+: parse error/);
    });

    it('cannot be combined with paths', () => {
      const dir = project({ 'flow.mmd': BOTH_MMD });
      const r = run(['-', 'flow.mmd'], dir, BOTH_MMD);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('- cannot be combined with paths for fix');
      expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(BOTH_MMD);
    });

    it('with --check, prints nothing on stdout and exits 1', () => {
      const r = run(['--check', '-'], project({}), BOTH_MMD);
      expect(r.status).toBe(1);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('<stdin> would be fixed');
    });

    it('with --diff, prints the diff on stdout', () => {
      const r = run(['--diff', '-'], project({}), BOTH_MMD);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('--- <stdin>\n+++ <stdin>\n');
      expect(r.stdout).toContain('-A -> B\n');
      expect(r.stdout).toContain('+        A --> B\n');
    });
  });

  describe('--check and --diff (dry run)', () => {
    it.each([
      ['.mmd', 'flow.mmd', BOTH_MMD],
      ['fenced Markdown', 'doc.md', md(BOTH_MMD)],
    ])(
      '--check lists a %s file fix would change, writing nothing',
      (_, name, src) => {
        const dir = project({ [name]: src });
        const r = run(['--check', name], dir);
        expect(r.status).toBe(1);
        expect(r.stdout).toBe(`${name}\n`);
        expect(r.stderr).toContain(
          '1 file would be fixed; run mermaid-lint fix',
        );
        expect(readFileSync(join(dir, name), 'utf8')).toBe(src);
      },
    );

    it('--diff prints what fix would write, and only that, on stdout', () => {
      const dir = project({ 'flow.mmd': BOTH_MMD });
      const r = run(['--diff', 'flow.mmd'], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toBe(
        [
          '--- flow.mmd',
          '+++ flow.mmd',
          '@@ -1,4 +1,4 @@',
          ' flowchart TD',
          '-subgraph S',
          '-A -> B',
          '-end',
          '+    subgraph S',
          '+        A --> B',
          '+    end',
          '',
        ].join('\n'),
      );
      expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(BOTH_MMD);
    });

    it('--check exits 0 and prints nothing when nothing would change', () => {
      const dir = project({ 'flow.mmd': BOTH_FIXED_MMD });
      const r = run(['--check', 'flow.mmd'], dir);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('nothing to fix');
    });

    it('reports what would be left at its line in the text fix would write', () => {
      const src = 'flowchart TD\nsubgraph S\nA -> B\nend\nC -->\n';
      const dir = project({ 'flow.mmd': src });
      const check = run(['--check', 'flow.mmd'], dir);
      const diff = run(['--diff', 'flow.mmd'], dir);
      expect(check.stdout).toMatch(/flow\.mmd:5:\d+: parse error/);
      // --diff keeps stdout for the diff, so findings move to stderr.
      expect(diff.stderr).toMatch(/flow\.mmd:5:\d+: parse error/);
      expect(diff.stdout).not.toContain('parse error');
      expect(readFileSync(join(dir, 'flow.mmd'), 'utf8')).toBe(src);
    });
  });
});
