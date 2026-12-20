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
    describe('mermaid', () => {
      async function project(setting?: string): Promise<string> {
        const dir = await makeMermaidProject({ version: '13.9.0' });
        writeFileSync(join(dir, 'a.mmd'), 'flowchart LR\n  A --> B\n');
        if (setting !== undefined) {
          writeFileSync(
            join(dir, '.mermaidlintrc.json'),
            JSON.stringify({ mermaid: setting }),
          );
        }
        return dir;
      }

      it('reports a project mermaid, where it is from, and the tested version', async () => {
        const dir = await project('project');
        const r = run(['doctor', '--format', 'json', 'a.mmd'], dir);
        expect(r.status).toBe(0);
        expect(JSON.parse(r.stdout).mermaid).toEqual({
          version: '13.9.0',
          source: 'project',
          from: join(dir, 'node_modules', 'mermaid'),
          tested: '13.0.0',
        });
      });

      it('reports the bundled mermaid', async () => {
        const dir = await project('bundled');
        const r = run(['doctor', '--format', 'json', 'a.mmd'], dir);
        expect(JSON.parse(r.stdout).mermaid).toEqual({
          version: '13.0.0',
          source: 'bundled',
          tested: '13.0.0',
        });
      });

      it('reports the mermaid a project installs when the setting is absent', async () => {
        const dir = await project();
        const r = run(['doctor', '--format', 'json', 'a.mmd'], dir);
        expect(r.stderr).toBe('');
        expect(JSON.parse(r.stdout).mermaid).toEqual({
          version: '13.0.0',
          source: 'bundled',
          tested: '13.0.0',
          installed: { version: '13.9.0', supported: true },
        });
      });

      it('names the installed mermaid in the text report', async () => {
        const dir = await project();
        const r = run(['doctor', 'a.mmd'], dir);
        expect(r.stdout).toContain('this project installs mermaid 13.9.0');
      });

      it('says when the installed mermaid cannot be linted with', async () => {
        const dir = await makeMermaidProject({ version: '13.0.0-beta.6' });
        writeFileSync(join(dir, 'a.mmd'), 'flowchart LR\n  A --> B\n');
        const json = run(['doctor', '--format', 'json', 'a.mmd'], dir);
        expect(JSON.parse(json.stdout).mermaid.installed).toEqual({
          version: '13.0.0-beta.6',
          supported: false,
        });
        const text = run(['doctor', 'a.mmd'], dir);
        expect(text.stdout).toContain(
          'this project installs mermaid 13.0.0-beta.6, which mermaid-lint cannot lint with',
        );
      });

      it('names it in the text report', async () => {
        const dir = await project('project');
        const r = run(['doctor', 'a.mmd'], dir);
        expect(r.stdout).toContain(
          'mermaid 13.9.0 (project, tested with 13.0.0)',
        );
      });
    });
  });
});
