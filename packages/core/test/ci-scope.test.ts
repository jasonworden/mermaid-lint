import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain .mjs script, with JSDoc types only
import * as ciScope from '../../../scripts/ci-scope.mjs';

// scripts/ci-scope.mjs decides which CI jobs a pull request runs. A wrong
// "skip" here is a change that merges unchecked, so every list is pinned, and
// the default for a path nothing names is everything.

const { GUIDE_TESTS, GUIDES, isDocs, NODE_VERSIONS, pushScope, scope } =
  ciScope;
const repoRoot = resolve(import.meta.dirname, '../../..');
const ALL = {
  nodes: NODE_VERSIONS,
  windows: true,
  e2e: true,
  pm: true,
  playground: true,
  full: true,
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
      full: true,
    });
  });

  describe('contributor guides', () => {
    const GUIDES_ONLY = {
      nodes: ['26'],
      windows: false,
      e2e: false,
      pm: false,
      playground: false,
      full: false,
    };

    it('skip the test matrix and the site build when nothing else changed', () => {
      expect(run('AGENTS.md')).toEqual(GUIDES_ONLY);
      expect(run(...GUIDES)).toEqual(GUIDES_ONLY);
    });

    it('take nothing away from a change that has anything else in it', () => {
      expect(run('AGENTS.md', 'docs/cli.md')).toEqual(run('docs/cli.md'));
      expect(run('AGENTS.md', 'packages/core/src/fix.ts')).toEqual(ALL);
      // Pages of the site, and an AGENTS.md nobody has listed.
      for (const path of ['README.md', 'packages/cli/README.md', 'x/AGENTS.md'])
        expect(run(path).full, path).toBe(true);
    });

    it('are the only change that shortens a push to main', () => {
      expect(pushScope(['AGENTS.md'], '26')).toEqual(GUIDES_ONLY);
      for (const paths of [['docs/cli.md'], ['AGENTS.md', 'README.md'], []])
        expect(pushScope(paths, '26'), paths.join()).toEqual(ALL);
    });

    it('exist, and are on no page of the docs site', () => {
      const manifest = readFileSync(
        join(repoRoot, 'docs-site/src/content-sync/manifest.ts'),
        'utf8',
      );
      const pages = manifest.slice(0, manifest.indexOf('EXCLUDED_SOURCES'));
      for (const path of GUIDES) {
        expect(existsSync(join(repoRoot, path)), path).toBe(true);
        expect(pages, path).not.toContain(`'${path}'`);
      }
    });

    // A test that reads a guide and is not run for a change to it would let
    // that change break main. This sees a guide's path written in quotes.
    it('are read by no test the short run leaves out', () => {
      const notReaders = [
        'packages/core/test/ci-scope.test.ts',
        // The built site's own /AGENTS.md, from docs-site/src/site-agents.md.
        'docs-site/test/built-site.test.ts',
      ];
      const { stdout } = spawnSync(
        'git',
        ['ls-files', '*.test.ts', '*.test.mjs'],
        { cwd: repoRoot, encoding: 'utf8' },
      );
      const tests = stdout.trim().split('\n');
      expect(tests).toEqual(expect.arrayContaining(GUIDE_TESTS));
      const readers = tests.filter((file) => {
        const source = readFileSync(join(repoRoot, file), 'utf8');
        return GUIDES.some((path: string) => source.includes(`'${path}'`));
      });
      for (const file of readers)
        expect([...GUIDE_TESTS, ...notReaders]).toContain(file);
    });

    it('run the same tests in the workflow as the script lists', () => {
      const workflow = readFileSync(
        join(repoRoot, '.github/workflows/ci.yml'),
        'utf8',
      );
      const step = workflow
        .split('- name: Tests that read the contributor guides')[1]
        .split('\n\n')[0];
      expect(step.match(/\S+\.test\.ts/g)).toEqual(GUIDE_TESTS);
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
      'full=true',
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
