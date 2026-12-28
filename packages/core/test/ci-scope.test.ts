import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain .mjs script, with JSDoc types only
import { NODE_VERSIONS, isDocs, scope } from '../../../scripts/ci-scope.mjs';

// scripts/ci-scope.mjs decides which CI jobs a pull request runs. A wrong
// "skip" here is a change that merges unchecked, so every list is pinned, and
// the default for a path nothing names is everything.

const repoRoot = resolve(import.meta.dirname, '../../..');
const ALL = {
  nodes: NODE_VERSIONS,
  windows: true,
  e2e: true,
  pm: true,
  playground: true,
};
const run = (...paths: string[]) => scope(paths, '26');

describe('ci-scope', () => {
  it.each([
    ['package.json'],
    ['pnpm-lock.yaml'],
    ['pnpm-workspace.yaml'],
    ['.nvmrc'],
    ['vitest.config.ts'],
    ['biome.json'],
    ['.github/workflows/ci.yml'],
    ['.github/actions/setup/action.yml'],
    ['.pre-commit-hooks.yaml'],
    ['packages/core/src/fix.ts'],
    ['packages/core/package.json'],
    ['some/new/directory/file.ts'],
  ])('runs everything for %s', (path) => {
    expect(run(path)).toEqual(ALL);
    // One such file among docs is enough.
    expect(run('README.md', path, 'docs/cli.md')).toEqual(ALL);
  });

  it('runs everything when no path is given', () => {
    expect(run()).toEqual(ALL);
    expect(run('', '  ')).toEqual(ALL);
  });

  it('keeps one test leg and the site checks for a docs-only change', () => {
    const docs = [
      'README.md',
      'AGENTS.md',
      'docs/cli.md',
      'docs/integrations/astro.md',
      'packages/cli/README.md',
      'packages/vscode/CHANGELOG.md',
      'packages/vscode/media/demo-mmd.png',
      'docs-site/src/components/Playground.astro',
      'docs-mcp/src/worker.ts',
      'brand/mark-512.png',
      'LICENSE',
      '.github/FUNDING.yml',
    ];
    for (const path of docs) expect(isDocs(path), path).toBe(true);
    expect(run(...docs)).toEqual({
      nodes: ['26'],
      windows: false,
      e2e: false,
      pm: false,
      playground: true,
    });
  });

  it('treats Markdown and images among the tests as code', () => {
    for (const path of [
      'packages/core/test/fixtures/parity/valid/a.md',
      'packages/cli/test/fixtures/doc.md',
      'packages/vscode/e2e/fixtures/doc.md',
      'packages/vscode/demo/bad.md',
      'scripts/pm-integration/fixture/README.md',
    ]) {
      expect(isDocs(path), path).toBe(false);
      expect(run(path).windows, path).toBe(true);
      expect(run(path).nodes, path).toEqual(NODE_VERSIONS);
    }
    expect(run('packages/core/test/fixtures/parity/valid/a.md')).toEqual(ALL);
    expect(run('scripts/bump-version.mjs')).toEqual(ALL);
  });

  it('skips the extension host for a package the extension never loads', () => {
    expect(run('packages/prettier/src/index.ts')).toEqual({
      ...ALL,
      e2e: false,
      pm: false,
      playground: false,
    });
    // The CLI is what the package-manager job runs.
    expect(run('packages/cli/src/cli.ts', 'packages/cli/README.md')).toEqual({
      ...ALL,
      e2e: false,
    });
    expect(run('packages/mermaid-lint/bin/mermaid-lint.js')).toEqual({
      ...ALL,
      e2e: false,
      playground: false,
    });
    // The extension is not packed by it, and is not the site.
    expect(run('packages/vscode/src/extension.ts')).toEqual({
      ...ALL,
      pm: false,
      playground: false,
    });
  });

  // A package nobody listed runs everything, which is safe. This keeps the
  // lists honest the other way: each name in them is a real package, and
  // core is in none.
  it('names only packages that exist, and never core', () => {
    const packages = readdirSync(join(repoRoot, 'packages'));
    const source = readFileSync(join(repoRoot, 'scripts/ci-scope.mjs'), 'utf8');
    const listed = [
      ...source.matchAll(/const NOT_\w+ = \[([^\]]*)\]/g),
    ].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((n) => n[1]));
    expect(listed.length).toBeGreaterThan(0);
    for (const name of listed) expect(packages, name).toContain(name);
    expect(listed).not.toContain('core');
  });

  it('proves every Node line the workflow and engines name', () => {
    const nvmrc = readFileSync(join(repoRoot, '.nvmrc'), 'utf8').trim();
    expect(NODE_VERSIONS).toContain(nvmrc);
    const { engines } = JSON.parse(
      readFileSync(join(repoRoot, 'packages/core/package.json'), 'utf8'),
    );
    expect(engines.node).toBe(`>=${NODE_VERSIONS[0]}.12.0`);
  });

  it('prints one name=value line per output, as $GITHUB_OUTPUT reads them', () => {
    const script = join(repoRoot, 'scripts/ci-scope.mjs');
    const piped = spawnSync(process.execPath, [script], {
      cwd: repoRoot,
      input: 'docs/cli.md\n',
      encoding: 'utf8',
    });
    expect(piped.status).toBe(0);
    expect(piped.stdout.trim().split('\n')).toEqual([
      `nodes=["${readFileSync(join(repoRoot, '.nvmrc'), 'utf8').trim()}"]`,
      'windows=false',
      'e2e=false',
      'pm=false',
      'playground=true',
    ]);
    const all = spawnSync(process.execPath, [script, '--all'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(all.stdout.trim().split('\n')[0]).toBe(
      `nodes=${JSON.stringify(NODE_VERSIONS)}`,
    );
    expect(all.stdout).not.toContain('false');
  });

  // The workflow reads these outputs by name.
  it('gives the workflow every output it reads', () => {
    const workflow = readFileSync(
      join(repoRoot, '.github/workflows/ci.yml'),
      'utf8',
    );
    const read = new Set(
      [...workflow.matchAll(/needs\.changes\.outputs\.(\w+)/g)].map(
        (m) => m[1],
      ),
    );
    expect([...read].sort()).toEqual(Object.keys(ALL).sort());
  });

  // git lists a moved file under its new path alone unless told otherwise,
  // and the path it left is the one that says which tests read it.
  it('is given both paths of a moved file', () => {
    const workflow = readFileSync(
      join(repoRoot, '.github/workflows/ci.yml'),
      'utf8',
    );
    const diffs = workflow.match(/git diff --name-only[^\n]*/g) ?? [];
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toContain('--no-renames');
    // The move itself: out of the fixtures, into the docs.
    const moved = scope(
      ['docs/doc.md', 'packages/cli/test/fixtures/doc.md'],
      '26',
    );
    expect(moved.nodes).toEqual(NODE_VERSIONS);
    expect(moved.windows).toBe(true);
  });
});
