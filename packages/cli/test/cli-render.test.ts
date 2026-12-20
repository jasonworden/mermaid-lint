// The render check: `--render` and the config's `render`.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './cli-helpers.js';

const GANTT = 'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n';
const STYLE = 'flowchart LR\n  A --> B\n  style A fill:#f9f,foo:bar\n';
const CACHE = '.mermaidlintcache';

function project(config?: object): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-render-'));
  writeFileSync(join(dir, 'gantt.mmd'), GANTT);
  writeFileSync(join(dir, 'style.mmd'), STYLE);
  writeFileSync(
    join(dir, 'doc.md'),
    `# Plan\n\n\`\`\`mermaid\n${GANTT}\`\`\`\n`,
  );
  if (config) {
    writeFileSync(join(dir, '.mermaidlintrc.json'), JSON.stringify(config));
  }
  return dir;
}

const FILES = ['gantt.mmd', 'style.mmd', 'doc.md'];

describe('mermaid-lint --render', () => {
  it('is off by default: the gantt task with no start passes', () => {
    const r = run(FILES, project());
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('has no start');
    expect(r.stdout).not.toContain('STYLE_PROPERTY_DROPPED');
  });

  it('reports what a render finds, in .mmd and in a fence', () => {
    const r = run(['--render', ...FILES], project());
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(
      'gantt.mmd:4:12: parse error: Task "Task A" has no start: the first task needs a start date or "after <id>".',
    );
    expect(r.stdout).toContain('doc.md:7:12: parse error: Task "Task A"');
    expect(r.stdout).toContain(
      'style.mmd:1:1: warning: mermaid/STYLE_PROPERTY_DROPPED: Style property "foo" is not supported and was dropped.',
    );
  });

  it('is turned on by the config\'s "render": true', () => {
    const r = run(FILES, project({ render: true }));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('gantt.mmd:4:12: parse error');
  });

  it('rejects a "render" that is not a boolean', () => {
    const r = run(FILES, project({ render: 'yes' }));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(
      'config error: render must be true or false, got: "yes"',
    );
  });

  it('reports the render error and warning in JSON', () => {
    const r = run(['--render', '--format', 'json', ...FILES], project());
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout);
    const gantt = out.files.find((f: { path: string }) =>
      f.path.endsWith('gantt.mmd'),
    );
    expect(gantt.diagrams[0]).toMatchObject({
      ok: false,
      error: {
        line: 4,
        column: 12,
        message:
          'Task "Task A" has no start: the first task needs a start date or "after <id>".',
      },
    });
    const style = out.files.find((f: { path: string }) =>
      f.path.endsWith('style.mmd'),
    );
    expect(style.diagrams[0].warnings).toEqual([
      expect.objectContaining({
        ruleId: 'mermaid/STYLE_PROPERTY_DROPPED',
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('runs in check, fix and doctor too', () => {
    // GANTT is laid out at two spaces, so `check` passes its fmt step.
    const dir = project({ fmt: { indent: 2 } });
    expect(run(['check', '--render', 'gantt.mmd'], dir).stdout).toContain(
      'gantt.mmd:4:12: parse error',
    );
    expect(run(['check', 'gantt.mmd'], dir).status).toBe(0);
    expect(
      run(['fix', '--check', '--render', 'gantt.mmd'], dir).stderr +
        run(['fix', '--check', '--render', 'gantt.mmd'], dir).stdout,
    ).toContain('has no start');
    const doctor = JSON.parse(
      run(['doctor', '--render', '--format', 'json', 'gantt.mmd'], dir).stdout,
    );
    expect(doctor.errors.total).toBe(1);
  });

  it('is not a flag of fmt', () => {
    const r = run(['fmt', '--render', 'gantt.mmd'], project());
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--render is not supported by fmt');
  });

  it('is part of the cache key', () => {
    const dir = project();
    const off = run(['--cache', ...FILES], dir);
    expect(off.status).toBe(0);
    const key = JSON.parse(readFileSync(join(dir, CACHE), 'utf8')).key;
    const on = run(['--cache', '--render', ...FILES], dir);
    expect(on.status).toBe(1);
    expect(on.stdout).toContain('has no start');
    expect(JSON.parse(readFileSync(join(dir, CACHE), 'utf8')).key).not.toBe(
      key,
    );
    // And back: the stored result with the check on is not replayed.
    expect(run(['--cache', ...FILES], dir).status).toBe(0);
  });

  it('is documented in --help', () => {
    expect(run(['--help'], project()).stdout).toContain('--render');
    expect(run(['check', '--help'], project()).stdout).toContain('--render');
  });
});
