import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIAGRAM_FILE_EXTENSIONS } from '../src/fences.js';

const repoRoot = resolve(import.meta.dirname, '../../..');

type PackageJson = {
  name: string;
  version?: string;
  private?: boolean;
  homepage?: string;
  repository?: { type?: string; url?: string; directory?: string };
  packageManager?: string;
  scripts?: Record<string, string>;
  engines?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

type PackageInfo = {
  dir: string;
  manifestPath: string;
  manifest: PackageJson;
};

type MarkdownRow = Record<string, string>;

/**
 * Packages published as an npm prerelease of the lockstep version
 * (`<base>-<tag>.N`) under the dist-tag `<tag>`, never as `latest`. N is 0 on
 * every lockstep bump and may be raised for a fix to the package alone
 * between lockstep releases. The ESLint plugin stays a beta while its
 * synchronous path (mermaid 13's `renderSync`) is newer than the CLI's: it
 * still differs from `parse` on some gantt defects, and its embedded-diagram
 * finding turned up only on mermaid 13.0.0 (see packages/eslint/README.md).
 */
const PRERELEASE_PACKAGES: Record<string, string> = {
  '@mermaid-lint/eslint-plugin': 'beta',
};

function repoPath(path: string): string {
  return resolve(repoRoot, path);
}

function readRepoFile(path: string): string {
  return readFileSync(repoPath(path), 'utf8');
}

function readJson<T>(path: string): T {
  return JSON.parse(readRepoFile(path)) as T;
}

function discoverPackages(): PackageInfo[] {
  return readdirSync(repoPath('packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = `packages/${entry.name}`;
      const manifestPath = `${dir}/package.json`;
      return {
        dir,
        manifestPath,
        manifest: readJson<PackageJson>(manifestPath),
      };
    })
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

function extractSection(markdown: string, heading: string): string {
  const start = markdown.indexOf(heading);
  expect(start, `Expected to find heading "${heading}"`).toBeGreaterThanOrEqual(
    0,
  );

  const afterHeading = markdown.slice(start + heading.length);
  const nextHeading = afterHeading.search(/\n#{1,2} /);
  return nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading);
}

function parseFirstTable(markdown: string, label: string): MarkdownRow[] {
  const lines = firstTableLines(markdown);

  expect(
    lines.length,
    `Expected ${label} to contain a Markdown table`,
  ).toBeGreaterThanOrEqual(2);

  const headers = splitTableRow(lines[0]);
  const separator = splitTableRow(lines[1]);
  expect(
    separator.every((cell) => /^:?-{3,}:?$/.test(cell)),
    `Expected ${label} table to have a separator row`,
  ).toBe(true);

  return lines.slice(2).map((line) => {
    const cells = splitTableRow(line);
    expect(
      cells.length,
      `Expected ${label} row to have ${headers.length} cells: ${line}`,
    ).toBe(headers.length);
    return Object.fromEntries(
      headers.map((header, index) => [header, cells[index]]),
    );
  });
}

function firstTableLines(markdown: string): string[] {
  const lines = markdown.split('\n').map((line) => line.trim());
  const start = lines.findIndex((line, index) => {
    const next = lines[index + 1];
    return (
      line.startsWith('|') &&
      next !== undefined &&
      next.startsWith('|') &&
      splitTableRow(next).every((cell) => /^:?-{3,}:?$/.test(cell))
    );
  });

  if (start === -1) return [];

  const table: string[] = [];
  for (const line of lines.slice(start)) {
    if (!line.startsWith('|')) break;
    table.push(line);
  }
  return table;
}

function splitTableRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function markdownFilesToCheck(): string[] {
  const docs = readdirSync(repoPath('docs'))
    .filter((entry) => entry.endsWith('.md'))
    .map((entry) => `docs/${entry}`);
  const packageReadmes = discoverPackages().map(
    (pkg) => `${pkg.dir}/README.md`,
  );

  return ['README.md', 'AGENTS.md', ...docs, ...packageReadmes].sort();
}

function extractMarkdownLinks(markdown: string): string[] {
  const linkableMarkdown = stripFencedCodeBlocks(markdown);
  return [
    ...extractInlineMarkdownLinks(linkableMarkdown),
    ...extractReferenceMarkdownLinks(linkableMarkdown),
  ];
}

function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split('\n');
  const keptLines: string[] = [];
  let fence: { marker: string; length: number } | undefined;

  for (const line of lines) {
    if (fence === undefined) {
      const opener = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
      if (opener === null) {
        keptLines.push(line);
        continue;
      }

      fence = { marker: opener[1][0], length: opener[1].length };
      continue;
    }

    const closer = new RegExp(
      `^[ \\t]{0,3}${escapeRegExp(fence.marker)}{${fence.length},}[ \\t]*$`,
    );
    if (closer.test(line)) {
      fence = undefined;
    }
  }

  return keptLines.join('\n');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractInlineMarkdownLinks(markdown: string): string[] {
  const links: string[] = [];
  const inlineLinkPattern = /!?\[[^\]\n]*(?:\][^\[\]\n]*)*\]\(([^)\n]+)\)/g;

  for (const match of markdown.matchAll(inlineLinkPattern)) {
    const destination = match[1].trim();
    links.push(stripOptionalTitle(destination));
  }

  return links;
}

function extractReferenceMarkdownLinks(markdown: string): string[] {
  const links: string[] = [];
  const referenceDefinitionPattern = /^\[[^\]\n]+]:\s*(\S+)/gm;

  for (const match of markdown.matchAll(referenceDefinitionPattern)) {
    links.push(match[1]);
  }

  return links;
}

function stripOptionalTitle(destination: string): string {
  const unwrapped = unwrapDestination(destination);
  const split = unwrapped.match(/^(\S+)\s+["'(]/);
  return split?.[1] ?? unwrapped;
}

function unwrapDestination(destination: string): string {
  if (destination.startsWith('<') && destination.includes('>')) {
    return destination.slice(1, destination.indexOf('>'));
  }

  return destination;
}

function normalizeLocalLink(destination: string): string | undefined {
  const trimmed = destination.trim();
  if (
    trimmed === '' ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('//') ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
  ) {
    return undefined;
  }

  const withoutAnchor = trimmed.replace(/[?#].*$/, '');
  if (withoutAnchor === '') {
    return undefined;
  }

  return decodeURI(withoutAnchor);
}

function packageTableLinks(): string[] {
  const readme = readRepoFile('README.md');
  const rows = parseFirstTable(
    extractSection(readme, '## Packages'),
    'README.md Packages',
  );

  return rows.flatMap((row) =>
    extractMarkdownLinks(row.Package)
      .map(normalizeLocalLink)
      .filter((link): link is string => link !== undefined),
  );
}

describe('docs consistency', () => {
  const packages = discoverPackages();
  const rootPackageJson = readJson<PackageJson>('package.json');

  it('has a README for every package', () => {
    for (const pkg of packages) {
      expect(
        existsSync(repoPath(`${pkg.dir}/README.md`)),
        `${pkg.dir} should have a README.md`,
      ).toBe(true);
    }
  });

  it('keeps the root README package table in sync with package directories', () => {
    const expected = packages.map((pkg) => pkg.dir).sort();
    const actual = packageTableLinks().sort();

    expect(actual).toEqual(expected);
  });

  it('keeps public @mermaid-lint package versions in lockstep', () => {
    const publicPackages = packages.filter(
      (pkg) =>
        pkg.manifest.name.startsWith('@mermaid-lint/') &&
        pkg.manifest.private !== true,
    );
    const stable = publicPackages.filter(
      (pkg) => !(pkg.manifest.name in PRERELEASE_PACKAGES),
    );
    const versions = new Set(stable.map((pkg) => pkg.manifest.version));

    expect(
      versions.size,
      stable
        .map((pkg) => `${pkg.manifest.name}@${pkg.manifest.version}`)
        .join(', '),
    ).toBe(1);
    const [base] = versions;
    expect(base).toMatch(/^\d+\.\d+\.\d+$/);

    // A prerelease package carries the same base, plus `-<tag>.N`.
    for (const [name, tag] of Object.entries(PRERELEASE_PACKAGES)) {
      const pkg = publicPackages.find((p) => p.manifest.name === name);
      expect(pkg, name).toBeDefined();
      expect(pkg?.manifest.version, name).toMatch(
        new RegExp(`^${escapeRegExp(base)}-${tag}\\.\\d+$`),
      );
    }
  });

  /** One of the two manifest lists release.yml's "Inspect release state" reads. */
  function releaseList(release: string, list: 'stable' | 'prereleases') {
    const match = new RegExp(`const ${list} = \\[([\\s\\S]*?)\\]\\.map`).exec(
      release,
    );
    expect(match, list).not.toBeNull();
    return match?.[1] ?? '';
  }

  // release.yml lists the packages it publishes twice: the `paths` trigger
  // and the manifests its "Inspect release state" step reads (which also
  // give the names and versions it checks npm for). A package missing from
  // either is never released, or is published without being checked.
  it('lists every public @mermaid-lint package in release.yml', () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const lists = `${releaseList(release, 'stable')}${releaseList(release, 'prereleases')}`;
    const publicPackages = packages.filter(
      (pkg) =>
        pkg.manifest.name.startsWith('@mermaid-lint/') &&
        pkg.manifest.private !== true,
    );

    for (const pkg of publicPackages) {
      expect(release, pkg.manifestPath).toContain(`- '${pkg.manifestPath}'`);
      expect(lists, pkg.manifestPath).toContain(`'${pkg.manifestPath}'`);
    }
  });

  // release.yml counts the stable set and the prereleases apart, so a
  // prerelease that failed to publish never reads as a partial stable
  // release. Each package must be in its own list, with its own dist-tag.
  it("puts each package in release.yml's stable or prerelease list", () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const stable = releaseList(release, 'stable');
    const prereleases = releaseList(release, 'prereleases');
    const publicPackages = packages.filter(
      (pkg) =>
        pkg.manifest.name.startsWith('@mermaid-lint/') &&
        pkg.manifest.private !== true,
    );

    for (const pkg of publicPackages) {
      const tag = PRERELEASE_PACKAGES[pkg.manifest.name];
      if (tag) {
        expect(prereleases, pkg.manifestPath).toContain(
          `['${pkg.manifestPath}', '${tag}']`,
        );
        expect(stable, pkg.manifestPath).not.toContain(pkg.manifestPath);
      } else {
        expect(stable, pkg.manifestPath).toContain(`'${pkg.manifestPath}',`);
        expect(prereleases, pkg.manifestPath).not.toContain(pkg.manifestPath);
      }
    }
  });

  /** release.yml's jobs, by id, each as its own slice of the file. */
  function releaseJobs(release: string): Record<string, string> {
    const jobs = release.slice(release.indexOf('\njobs:\n'));
    const starts = [...jobs.matchAll(/^ {2}([\w-]+):\n/gm)];
    return Object.fromEntries(
      starts.map((match, i) => [
        match[1],
        jobs.slice(match.index, starts[i + 1]?.index ?? jobs.length),
      ]),
    );
  }

  // npm 11 refuses to publish a prerelease without `--tag`, and a prerelease
  // must never become `latest`. So the build job records each package's
  // dist-tag beside its tarball, and the prereleases publish from a job of
  // their own after the stable set; a failure there cannot hold back the
  // stable packages, tag, GitHub Release or MCP registry.
  it('publishes each prerelease package from its own job, under its own dist-tag', () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const jobs = releaseJobs(release);
    for (const tag of Object.values(PRERELEASE_PACKAGES)) {
      expect(releaseList(release, 'prereleases')).toContain(`'${tag}']`);
    }
    expect(jobs.build).toContain('${manifest.version} latest');
    expect(jobs.build).toContain('${manifest.version} ${tag}');
    expect(jobs.publish).toContain('KIND: stable');
    expect(jobs['publish-prerelease']).toContain('KIND: prerelease');
    for (const job of ['publish', 'publish-prerelease']) {
      expect(jobs[job], job).toContain('--tag "${dist_tag}"');
    }
    expect(jobs['publish-prerelease']).toContain('needs: [build, publish]');
    for (const job of ['github-release', 'mcp-registry']) {
      expect(jobs[job], job).toContain('needs: [build, publish]');
      expect(jobs[job], job).not.toContain('publish-prerelease');
    }
  });

  // A job that can mint an OIDC token can trade it for a publish credential
  // for every package whose trusted publisher names release.yml. So the npm
  // publishing jobs run nothing from the repository or its dependencies:
  // the build job installs, builds, tests and packs with a read-only token,
  // and they only publish its tarballs, with lifecycle scripts off.
  it('installs and builds nothing in a release job that can mint an OIDC token', () => {
    const jobs = releaseJobs(readRepoFile('.github/workflows/release.yml'));
    const withOidc = Object.keys(jobs).filter((job) =>
      /^\s+id-token: write/m.test(jobs[job]),
    );
    expect(withOidc.sort()).toEqual([
      'mcp-registry',
      'publish',
      'publish-prerelease',
    ]);
    for (const job of withOidc) {
      const body = jobs[job];
      expect(body, job).not.toMatch(/\bpnpm\b/);
      expect(body, job).not.toMatch(/\bnpm (?:ci|install|i|run)\b/);
      expect(body, job).not.toContain('.github/actions/setup');
      expect(body, job).not.toMatch(/^\s+cache:/m);
    }
    for (const job of ['publish', 'publish-prerelease']) {
      const body = jobs[job];
      expect(body, job).not.toContain('actions/checkout');
      expect(body, job).toContain('package-manager-cache: false');
      expect(body, job).toContain('actions/download-artifact');
      expect(body, job).toContain(
        'npm publish "${packages_dir}/${tarball}" --access public --ignore-scripts',
      );
    }
    // Each npm trusted publisher names the `npm` environment, which only
    // `main` can deploy to. No other job may use it: mcp-registry mints an
    // OIDC token too, and without the environment npm won't accept it.
    for (const job of Object.keys(jobs)) {
      const inEnvironment = /^\s+environment: npm$/m.test(jobs[job]);
      expect(inEnvironment, job).toBe(
        job === 'publish' || job === 'publish-prerelease',
      );
    }
    expect(jobs.build).toMatch(/^\s+contents: read/m);
    expect(jobs.build).not.toMatch(/^\s+id-token:/m);
    expect(jobs.build).toContain('actions/upload-artifact');
    expect(jobs['github-release']).not.toMatch(/^\s+id-token:/m);
  });

  // mermaid 13 parses and renders with no DOM, and it is the only parser.
  // The mermaid 12 pipeline needed these three; none should come back.
  it('keeps jsdom, dompurify and merman out of every package', () => {
    const dropped = /^(?:jsdom|dompurify|@mermanjs\/.+)$/;
    for (const pkg of packages) {
      const names = Object.keys({
        ...pkg.manifest.dependencies,
        ...pkg.manifest.devDependencies,
        ...pkg.manifest.peerDependencies,
      });
      expect(
        names.filter((name) => dropped.test(name)),
        pkg.manifestPath,
      ).toEqual([]);
    }
  });

  // npm trusted publishing checks the published manifest's `repository.url`
  // against the repository in the workflow's OIDC token, and provenance does
  // the same. A package without it cannot be published from release.yml.
  it('points every public @mermaid-lint package at this repository', () => {
    const publicPackages = packages.filter(
      (pkg) =>
        pkg.manifest.name.startsWith('@mermaid-lint/') &&
        pkg.manifest.private !== true,
    );

    expect(publicPackages.length).toBeGreaterThan(0);
    for (const pkg of publicPackages) {
      expect(pkg.manifest.repository, pkg.manifestPath).toEqual({
        type: 'git',
        url: 'git+https://github.com/jasonworden/mermaid-lint.git',
        directory: pkg.dir,
      });
    }
  });

  // npm shows `homepage` as the package's Homepage link, and falls back to
  // the repository's README without one.
  it('points every public @mermaid-lint package at mermaidlint.com', () => {
    const publicPackages = packages.filter(
      (pkg) =>
        pkg.manifest.name.startsWith('@mermaid-lint/') &&
        pkg.manifest.private !== true,
    );

    expect(publicPackages.length).toBeGreaterThan(0);
    for (const pkg of publicPackages) {
      expect(pkg.manifest.homepage, pkg.manifestPath).toBe(
        'https://mermaidlint.com/',
      );
    }
  });

  // The MCP registry verifies npm ownership by reading `mcpName` from the
  // published manifest, and refuses to publish a server.json version twice.
  // release.yml's mcp-registry job fails on a mismatch; this catches it first.
  it('keeps packages/mcp/server.json in sync with the MCP package', () => {
    const mcpPackage = readJson<PackageJson & { mcpName?: string }>(
      'packages/mcp/package.json',
    );
    const server = readJson<{
      name: string;
      version: string;
      packages: { registryType: string; identifier: string; version: string }[];
    }>('packages/mcp/server.json');

    expect(server.name).toBe(mcpPackage.mcpName);
    expect(server.name).toMatch(/^io\.github\.jasonworden\//);
    expect(server.version).toBe(mcpPackage.version);
    expect(server.packages).toEqual([
      expect.objectContaining({
        registryType: 'npm',
        identifier: mcpPackage.name,
        version: mcpPackage.version,
      }),
    ]);
    const release = readRepoFile('.github/workflows/release.yml');
    expect(release).toContain('mcp-publisher login github-oidc');
    expect(release).toContain('mcp-publisher publish packages/mcp/server.json');
    expect(release).not.toContain('MCP_GITHUB_TOKEN');
  });

  it('uses workspace:* for internal @mermaid-lint dependencies', () => {
    const dependencyFields = [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ] as const;

    for (const pkg of packages) {
      for (const field of dependencyFields) {
        const dependencies = pkg.manifest[field] ?? {};
        for (const [name, version] of Object.entries(dependencies)) {
          if (name.startsWith('@mermaid-lint/')) {
            expect(version, `${pkg.manifestPath} ${field}.${name}`).toBe(
              'workspace:*',
            );
          }
        }
      }
    }
  });

  it('keeps CLI JSON version assertions in sync with the CLI package version', () => {
    const cliPackage = readJson<PackageJson>('packages/cli/package.json');
    const cliTest = readRepoFile('packages/cli/test/cli.test.ts');
    const versions = [
      ...cliTest.matchAll(/expect\(json\.version\)\.toBe\('([^']+)'\)/g),
    ].map((match) => match[1]);

    expect(
      versions.length,
      'Expected CLI tests to assert JSON output version at least once',
    ).toBeGreaterThan(0);
    expect(versions).toEqual(versions.map(() => cliPackage.version));
  });

  it('keeps docs/json-output.md example version in sync with the CLI package version', () => {
    const cliPackage = readJson<PackageJson>('packages/cli/package.json');
    const docs = readRepoFile('docs/json-output.md');
    const versions = [...docs.matchAll(/"version":\s*"([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(
      versions.length,
      'Expected docs/json-output.md to include a JSON version example',
    ).toBeGreaterThan(0);
    expect(versions).toEqual(versions.map(() => cliPackage.version));
  });

  // pre-commit installs the repo root, which has no bin, so each hook pulls
  // the published CLI in through additional_dependencies. That pin, and the
  // versions shown in docs/ci-and-precommit.md, move with the lockstep version.
  it('keeps the pre-commit hook pins in sync with the CLI package version', () => {
    const cliPackage = readJson<PackageJson>('packages/cli/package.json');
    const hooks = readRepoFile('.pre-commit-hooks.yaml');
    const docs = readRepoFile('docs/ci-and-precommit.md');

    const hookIds = [...hooks.matchAll(/^- id:\s*(\S+)/gm)].map((m) => m[1]);
    expect(hookIds).toEqual([
      'mermaid-lint-check',
      'mermaid-lint',
      'mermaid-lint-strict',
      'mermaid-lint-fmt',
      'mermaid-lint-fmt-write',
    ]);
    // Every hook id is documented in the hook table.
    for (const id of hookIds) {
      expect(docs, `docs/ci-and-precommit.md lists ${id}`).toContain(
        `| \`${id}\` |`,
      );
    }

    const pins = [
      ...`${hooks}\n${docs}`.matchAll(/'@mermaid-lint\/cli@([^']+)'/g),
    ].map((match) => match[1]);
    // One per hook, plus the local-hook fallback in the docs.
    expect(pins.length).toBe(hookIds.length + 1);
    expect(pins).toEqual(pins.map(() => cliPackage.version));

    const revs = [...`${hooks}\n${docs}`.matchAll(/rev:\s*v(\S+)/g)].map(
      (match) => match[1],
    );
    expect(revs.length).toBeGreaterThan(0);
    expect(revs).toEqual(revs.map(() => cliPackage.version));
  });

  // pre-commit hands a hook only the files its `files:` pattern matches, so an
  // extension missing there is never linted, whatever the CLI reads.
  it('has every pre-commit hook match every file the CLI discovers', () => {
    const hooks = readRepoFile('.pre-commit-hooks.yaml');
    const docs = readRepoFile('docs/ci-and-precommit.md');
    const patterns = [...`${hooks}\n${docs}`.matchAll(/^\s*files: (\S+)$/gm)]
      .map((match) => match[1])
      .filter((pattern) => pattern.startsWith('\\.'));
    // One per hook, plus the local-hook fallback in the docs.
    expect(patterns).toHaveLength(6);
    for (const pattern of patterns) {
      for (const ext of [
        '.md',
        '.mdx',
        '.markdown',
        ...DIAGRAM_FILE_EXTENSIONS,
      ]) {
        expect(
          new RegExp(pattern).test(`docs/a${ext}`),
          `${pattern} ${ext}`,
        ).toBe(true);
      }
    }
  });

  // pre-commit 4.7+ installs the hook repo as an npm git dependency, which runs
  // the root `prepare` script without the root's dev dependencies installed.
  it('keeps the root prepare script tolerant of a missing husky', () => {
    expect(rootPackageJson.scripts?.prepare).toBe('husky || true');
  });

  it('keeps docs/sarif-output.md example driver version in sync with the CLI package version', () => {
    const cliPackage = readJson<PackageJson>('packages/cli/package.json');
    const docs = readRepoFile('docs/sarif-output.md');
    // Only the tool's version: the log's own `"version": "2.1.0"` is SARIF's.
    const versions = [
      ...docs.matchAll(/"name":\s*"mermaid-lint",\s*"version":\s*"([^"]+)"/g),
    ].map((match) => match[1]);

    expect(
      versions.length,
      'Expected docs/sarif-output.md to include a tool.driver version example',
    ).toBeGreaterThan(0);
    expect(versions).toEqual(versions.map(() => cliPackage.version));
  });

  it('documents the current JSON warning fields', () => {
    const docs = readRepoFile('docs/json-output.md');

    expect(docs).toContain('"severity":');
    expect(docs).toContain('{ ruleId, message, line, column, severity }');
  });

  it('documents the root packageManager and Node engine pins', () => {
    const docs = readRepoFile('docs/package-manager.md');
    const [packageManagerName, packageManagerVersion] =
      rootPackageJson.packageManager?.split('@') ?? [];
    const nodeEngine = rootPackageJson.engines?.node;

    expect(rootPackageJson.packageManager).toBeTruthy();
    expect(nodeEngine).toBeTruthy();
    expect(docs).toContain('packageManager');
    expect(docs).toContain(packageManagerName);
    expect(docs).toContain(packageManagerVersion);
    expect(docs).toContain('engines.node');
    expect(docs).toContain(nodeEngine);
  });

  it('keeps the notable release history documented and linked from the README', () => {
    const docPath = 'docs/release-history.md';
    const readme = readRepoFile('README.md');
    const docs = readRepoFile(docPath);

    expect(readme).toContain(`[Release history](${docPath})`);
    expect(docs).toContain('# Release history');
    expect(docs).toMatch(/## Maintenance/i);
    expect(docs).toMatch(/not every release needs an entry/i);
    expect(docs).toMatch(/notable release/i);
    expect(docs).toContain('`vx.y.z`');
    expect(docs).toContain(
      'can act as a rollup of everything notable since the last',
    );
  });

  it('keeps npm release automation documented and wired through a dedicated workflow', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');
    const release = readRepoFile('.github/workflows/release.yml');
    const runbook = readRepoFile('packages/vscode/PUBLISHING.md');
    const vscodeAgents = readRepoFile('packages/vscode/AGENTS.md');

    expect(ci).toContain('branches: [main]');
    expect(ci).not.toContain("tags: ['v*']");
    expect(ci).not.toContain('pnpm -r publish');

    expect(release).toContain('name: release');
    expect(release).toContain('branches: [main]');
    expect(release).toContain('workflow_dispatch:');
    expect(release).toContain('id-token: write');
    expect(release).toContain('pnpm pack --pack-destination');
    expect(release).toContain('npm publish "${packages_dir}/${tarball}"');
    // Trusted publishing (OIDC) only: a long-lived npm token must not come back.
    expect(release).not.toContain('NPM_TOKEN');
    expect(release).not.toContain('NODE_AUTH_TOKEN');
    expect(release).toContain('gh release create');
    expect(release).toContain('--generate-notes');

    expect(runbook).toContain('version bump');
    expect(runbook).toContain('GitHub Release');
    expect(runbook).toContain('generated notes');
    expect(runbook).toContain('release.yml');
    expect(runbook).toContain('trusted publisher');

    expect(vscodeAgents).toContain('version bump');
    expect(vscodeAgents).toContain('release workflow');
  });

  // Both publishing jobs can mint an OIDC token that a registry trusts, so an
  // action in them runs with publish rights, and every other workflow runs
  // with the repository's token. Pin every action, GitHub's own included, to
  // a commit SHA (version in a trailing comment, which Dependabot updates) so
  // a moved tag can't run as us. The local setup action is checked as a file
  // of its own, since the publishing workflows run its steps too.
  it.each([
    '.github/workflows/ci.yml',
    '.github/workflows/docs.yml',
    '.github/workflows/pr-title.yml',
    '.github/workflows/release.yml',
    '.github/workflows/publish-vscode.yml',
    '.github/actions/setup/action.yml',
  ])('pins every action to a commit SHA in %s', (path) => {
    const workflow = readRepoFile(path);
    const uses = [...workflow.matchAll(/^\s*-?\s*uses:\s*(.+)$/gm)].map(
      (match) => match[1].trim(),
    );
    const remote = uses.filter((action) => !action.startsWith('./'));
    expect(remote.length).toBeGreaterThan(0);
    for (const action of remote) {
      expect(action).toMatch(/^\S+@[0-9a-f]{40} # v\d+(\.\d+)*$/);
    }
  });

  it('publishes the VS Code extension through trusted publishing on both registries', () => {
    const workflow = readRepoFile('.github/workflows/publish-vscode.yml');
    const runbook = readRepoFile('packages/vscode/PUBLISHING.md');
    const vscodeAgents = readRepoFile('packages/vscode/AGENTS.md');

    expect(workflow).toContain('branches: [main]');
    expect(workflow).toContain("- 'packages/vscode/package.json'");
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('id-token: write');
    expect(workflow).toContain('vsce publish --oidc');
    expect(workflow).toContain('ovsx publish --trusted-publishing');
    // The Marketplace policy names no environment; one here breaks the match.
    expect(workflow).not.toMatch(/^\s+environment:/m);
    // Trusted publishing only: a stored token must not come back for either
    // registry. ovsx also prefers OVSX_PAT over trusted publishing if it is set.
    expect(workflow).not.toContain('VSCE_PAT');
    expect(workflow).not.toContain('OVSX_PAT');
    expect(workflow).not.toContain('--pat');
    expect(workflow).not.toContain('secrets.');

    expect(runbook).toContain('publish-vscode.yml');
    expect(runbook).toContain('trusted publishing policy');
    expect(runbook).toContain('user-settings/trusted-publishers');
    // Manual fallbacks stay documented for every registry, in case a
    // workflow or trusted publisher breaks.
    expect(runbook).toContain('## 5. Manual fallbacks');
    expect(runbook).toContain('### npm, by hand');
    expect(runbook).toContain('### VS Code Marketplace, by hand');
    expect(runbook).toContain('### Open VSX, by hand');
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(runbook).not.toContain('VSCE_PAT');
    expect(vscodeAgents).toContain('publish-vscode.yml');
  });

  it('keeps local Markdown links resolvable', () => {
    for (const file of markdownFilesToCheck()) {
      const markdown = readRepoFile(file);
      const baseDir = dirname(file);

      for (const destination of extractMarkdownLinks(markdown)) {
        const localLink = normalizeLocalLink(destination);
        if (localLink === undefined) continue;

        const target = localLink.startsWith('/')
          ? repoPath(localLink.slice(1))
          : repoPath(posix.normalize(posix.join(baseDir, localLink)));
        const displayTarget = relative(repoRoot, target);

        expect(
          existsSync(target) &&
            (statSync(target).isFile() || statSync(target).isDirectory()),
          `${file} links to missing local path "${destination}" (${displayTarget})`,
        ).toBe(true);
      }
    }
  });
});
