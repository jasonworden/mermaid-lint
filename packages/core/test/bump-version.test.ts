import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// scripts/bump-version.mjs, the lockstep version bump. These tests never write
// to the repo: the dry run reads it, and every bump runs on a copy of the
// files the dry run lists.

const repoRoot = resolve(import.meta.dirname, '../../..');
const script = join(repoRoot, 'scripts/bump-version.mjs');
const RELEASE_WORKFLOW = '.github/workflows/release.yml';

function run(args: string[], cwd = repoRoot) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function readJson(root: string, path: string): { version: string } {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

const current = readJson(repoRoot, 'packages/core/package.json').version;
const [major, minor, patch] = current.split('.').map(Number);
const nextPatch = `${major}.${minor}.${patch + 1}`;

/** The `file:line` entries a dry run lists, before any "Left as is" notes. */
function listedLines(stdout: string): string[] {
  const [edits] = stdout.split('\nLeft as is:');
  return [...edits.matchAll(/^ {2}([^\s:]+):(\d+): /gm)].map(
    (m) => `${m[1]}:${m[2]}`,
  );
}

const dryRun = run(['patch', '--dry-run']);
const editedFiles = [
  ...new Set(listedLines(dryRun.stdout).map((entry) => entry.split(':')[0])),
];

const copies: string[] = [];
afterEach(() => {
  for (const dir of copies.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A scratch root holding release.yml and every file a bump edits. */
function copyOfRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'bump-version-'));
  copies.push(root);
  for (const file of [RELEASE_WORKFLOW, ...editedFiles]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repoRoot, file), join(root, file));
  }
  return root;
}

function snapshot(root: string): Map<string, string> {
  return new Map(
    editedFiles.map((file) => [file, readFileSync(join(root, file), 'utf8')]),
  );
}

describe('scripts/bump-version.mjs', () => {
  it('dry-runs a patch bump against the repo, listing every pin and writing nothing', () => {
    // The dry run at the top of the file lists the files to copy; check its
    // result here, then dry-run again to see that the repo stays as it was.
    expect(dryRun.stderr).toBe('');
    expect(dryRun.status).toBe(0);
    expect(dryRun.stdout).toContain(`Would bump ${current} -> ${nextPatch}`);
    expect(dryRun.stdout).toContain('Dry run: no files written.');
    for (const file of [
      'packages/cli/package.json',
      'packages/core/package.json',
      'packages/eslint/package.json',
      'packages/mermaid-lint/package.json',
      'packages/cli/test/cli.test.ts',
      '.pre-commit-hooks.yaml',
      'docs/ci-and-precommit.md',
      'packages/mcp/server.json',
      'docs/json-output.md',
      'docs/sarif-output.md',
    ]) {
      expect(editedFiles).toContain(file);
    }
    expect(editedFiles).not.toContain('packages/vscode/package.json');

    const before = snapshot(repoRoot);
    expect(run(['minor', '--dry-run']).status).toBe(0);
    expect(snapshot(repoRoot)).toEqual(before);
  });

  it('bumps every listed file in a copy, leaving none of the old pins behind', () => {
    const root = copyOfRepo();
    const result = run(['patch', '--root', root]);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);

    for (const file of editedFiles) {
      const text = readFileSync(join(root, file), 'utf8');
      expect(text, file).not.toContain(`"version": "${current}"`);
      expect(text, file).not.toContain(`@mermaid-lint/cli@${current}'`);
      expect(text, file).not.toContain(`rev: v${current}`);
    }
    expect(readJson(root, 'packages/cli/package.json').version).toBe(nextPatch);
    expect(readJson(root, 'packages/eslint/package.json').version).toBe(
      nextPatch,
    );
    const server = JSON.parse(
      readFileSync(join(root, 'packages/mcp/server.json'), 'utf8'),
    );
    expect(server.version).toBe(nextPatch);
    expect(server.packages[0].version).toBe(nextPatch);
  });

  it("bumps a package on release.yml's prereleases list to <next>-<tag>.0", () => {
    // No package is a prerelease today, so put the ESLint plugin back on the
    // list in a copy, as it was before 0.86.0.
    const root = copyOfRepo();
    const workflow = join(root, RELEASE_WORKFLOW);
    const release = readFileSync(workflow, 'utf8');
    const stableLine = "            'packages/eslint/package.json',\n";
    expect(release).toContain(stableLine);
    writeFileSync(
      workflow,
      release
        .replace(stableLine, '')
        .replace(
          /const prereleases = \[\n/,
          "$&            ['packages/eslint/package.json', 'beta'],\n",
        ),
    );
    const manifest = join(root, 'packages/eslint/package.json');
    writeFileSync(
      manifest,
      readFileSync(manifest, 'utf8').replace(
        `"version": "${current}"`,
        `"version": "${current}-beta.3"`,
      ),
    );

    const result = run(['patch', '--root', root]);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`${nextPatch}-beta.0`);
    expect(readJson(root, 'packages/eslint/package.json').version).toBe(
      `${nextPatch}-beta.0`,
    );
    expect(readJson(root, 'packages/cli/package.json').version).toBe(nextPatch);
  });

  it('takes an explicit version, and refuses one that is not above the current one', () => {
    const root = copyOfRepo();
    expect(run([current, '--dry-run', '--root', root]).status).toBe(1);
    expect(run(['1.2', '--dry-run', '--root', root]).status).toBe(1);
    const result = run([`${major + 1}.0.0`, '--dry-run', '--root', root]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`-> ${major + 1}.0.0`);
  });

  it('refuses to bump when the lockstep packages disagree on a version', () => {
    const root = copyOfRepo();
    const path = join(root, 'packages/jest/package.json');
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        `"version": "${current}"`,
        '"version": "0.0.1"',
      ),
    );
    const before = snapshot(root);

    const result = run(['patch', '--root', root]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('disagree');
    expect(result.stderr).toContain('@mermaid-lint/jest@0.0.1');
    expect(snapshot(root)).toEqual(before);
  });

  it('changes nothing when an expected pin has moved', () => {
    const root = copyOfRepo();
    const path = join(root, '.pre-commit-hooks.yaml');
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        `'@mermaid-lint/cli@${current}'`,
        "'@mermaid-lint/cli'",
      ),
    );
    const before = snapshot(root);

    const result = run(['patch', '--root', root]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.pre-commit-hooks.yaml: expected 5');
    expect(result.stderr).toContain('found 4');
    expect(snapshot(root)).toEqual(before);
  });
});
