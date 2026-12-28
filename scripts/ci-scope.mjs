#!/usr/bin/env node
// Which CI jobs a pull request needs, from the files it changes.
//
// ci.yml's `changes` job pipes the changed paths in, one per line (a moved
// file under both its old path and its new one), and reads the answer as
// `name=value` lines for $GITHUB_OUTPUT:
//
//   nodes       JSON list of Node versions for the test matrix: all of them,
//               or only the one in .nvmrc.
//   windows     'true' to run the Windows test job.
//   e2e         'true' to run the VS Code extension-host job.
//   pm          'true' to run the package-manager integration job.
//   playground  'true' to run the docs site's Playwright tests.
//
// It only ever takes jobs away for a change it recognises. A path no list
// here names, a root config, a workflow, the lockfile, or no path at all,
// runs everything. So a new directory costs CI time until it is listed; it
// never costs coverage. A push to main does not ask: ci.yml runs it all.
//
// `quality` and one test leg always run: the docs feed the docs site, the
// repo's own diagrams and the docs-consistency tests, so no change is free.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every Node line the test matrix proves. Keep in step with engines.node. */
export const NODE_VERSIONS = ['22', '24', '26'];

/** Packages whose code the VS Code extension does not load. */
const NOT_IN_EXTENSION = [
  'cli',
  'eslint',
  'jest',
  'markdownlint',
  'mcp',
  'mermaid-lint',
  'prettier',
  'remark',
  'textlint',
  'vitest',
];

/** Packages the package-manager job neither packs nor runs. */
const NOT_PACKED = [
  'eslint',
  'jest',
  'markdownlint',
  'mcp',
  'prettier',
  'remark',
  'textlint',
  'vitest',
  'vscode',
];

/**
 * Test inputs. A Markdown file or an image here is a fixture, so it is code:
 * the tests on every Node and on Windows read it.
 */
const FIXTURES =
  /^(packages\/[^/]+\/(test|e2e)\/|packages\/vscode\/demo\/|scripts\/)/;

const DOCS_DIRS = /^(docs|docs-site|docs-mcp|brand)\//;
const DOCS_FILES = /\.(md|png|svg|gif|jpe?g|webp)$/;
const DOCS_NAMED = new Set(['LICENSE', '.github/FUNDING.yml']);

/**
 * Prose, pictures, the docs site and its MCP server: what `quality` (the site
 * build, the repo's own diagrams, spelling) and the docs tests on one Node check in
 * full. No other Node line, and no other OS, reads them differently.
 * @param {string} path
 */
export function isDocs(path) {
  if (FIXTURES.test(path)) return false;
  return DOCS_DIRS.test(path) || DOCS_FILES.test(path) || DOCS_NAMED.has(path);
}

/**
 * @param {string} path
 * @param {string[]} packages
 */
function inPackages(path, packages) {
  return packages.some((name) => path.startsWith(`packages/${name}/`));
}

/**
 * The jobs a change to `paths` needs.
 * @param {string[]} paths Changed files, repo-relative, forward slashes.
 * @param {string} lts The Node line in .nvmrc.
 */
export function scope(paths, lts) {
  const files = paths.map((path) => path.trim()).filter(Boolean);
  const every = (/** @type {(path: string) => boolean} */ test) =>
    files.length > 0 && files.every(test);

  const docsOnly = every(isDocs);
  return {
    nodes: docsOnly ? [lts] : NODE_VERSIONS,
    windows: !docsOnly,
    // The extension bundles its own source and loads core.
    e2e: !every((path) => isDocs(path) || inPackages(path, NOT_IN_EXTENSION)),
    // The job packs core, the CLI and mermaid-lint, and runs the CLI.
    pm: !every((path) => isDocs(path) || inPackages(path, NOT_PACKED)),
    // The playground is the docs site plus core's browser entry. A package's
    // README is a page of the site, so it counts as the site.
    playground: !every(
      (path) =>
        inPackages(path, [...NOT_IN_EXTENSION, 'vscode']) &&
        !path.endsWith('.md'),
    ),
  };
}

/** Everything: what a push to main, or an unreadable diff, gets. */
export function everything() {
  return scope(['package.json'], '');
}

/** @param {ReturnType<typeof scope>} result */
export function outputs(result) {
  return Object.entries(result)
    .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
    .join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const lts = readFileSync('.nvmrc', 'utf8').trim().replace(/^v/, '');
  if (!NODE_VERSIONS.includes(lts)) {
    console.error(
      `.nvmrc names Node ${lts}, which is not in NODE_VERSIONS (${NODE_VERSIONS.join(', ')}). Add it to scripts/ci-scope.mjs and to ci.yml's notes.`,
    );
    process.exit(1);
  }
  const result =
    process.argv[2] === '--all'
      ? everything()
      : scope(readFileSync(0, 'utf8').split('\n'), lts);
  console.log(outputs(result));
}
