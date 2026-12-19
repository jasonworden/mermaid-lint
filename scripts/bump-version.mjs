#!/usr/bin/env node
// Bump the lockstep @mermaid-lint/* version everywhere it is written down.
//
// Usage: pnpm bump <patch|minor|major|x.y.z> [--dry-run]
//        node scripts/bump-version.mjs <patch|minor|major|x.y.z> [--dry-run] [--root <dir>]
//
// The lockstep packages are the `stable` list in release.yml's "Inspect release
// state" step, and the prerelease packages (the ESLint plugin) its
// `prereleases` list, so a package added there is bumped here too. A
// prerelease package gets `<new version>-<tag>.0`. packages/vscode (its own
// track) and docs-site (private) are on neither list and are never touched.
//
// Every other edit is an exact string this script expects to find a set
// number of times: the pins and examples that the docs-consistency tests hold
// to the CLI's version. If a count is off (a pin moved, a hook was added), the
// script stops before writing anything, so nothing goes stale silently; update
// EDITS below to match. It never rewrites "any string that looks like the old
// version": prose naming the release where something shipped stays as it is.
//
// It only edits files. It doesn't commit, tag or publish: release.yml
// publishes once the bump lands on main. In a stack of PRs, only the top PR
// bumps (see AGENTS.md).

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RELEASE_WORKFLOW = '.github/workflows/release.yml';

/**
 * The fixed edits, besides each manifest's own `version`. `from` and `to` get
 * the old and new lockstep versions (and the prerelease package versions);
 * `count` is how many times `from` must occur in the file.
 */
const EDITS = [
  {
    file: 'packages/cli/test/cli.test.ts',
    count: 2,
    text: (v) => `expect(json.version).toBe('${v}');`,
  },
  { file: '.pre-commit-hooks.yaml', count: 1, text: (v) => `rev: v${v}` },
  {
    file: '.pre-commit-hooks.yaml',
    count: 5,
    text: (v) => `'@mermaid-lint/cli@${v}'`,
  },
  { file: 'docs/ci-and-precommit.md', count: 2, text: (v) => `rev: v${v}` },
  {
    file: 'docs/ci-and-precommit.md',
    count: 1,
    text: (v) => `'@mermaid-lint/cli@${v}'`,
  },
  // The MCP registry listing: the server's version and its npm package's.
  {
    file: 'packages/mcp/server.json',
    count: 2,
    text: (v) => `"version": "${v}"`,
  },
  // CLI `--format json` examples: the lint report and the doctor report.
  { file: 'docs/json-output.md', count: 2, text: (v) => `"version": "${v}"` },
  { file: 'docs/json-output.md', count: 1, text: (v) => `"core": "${v}"` },
  // The SARIF tool.driver version (the log's own "2.1.0" is SARIF's).
  { file: 'docs/sarif-output.md', count: 1, text: (v) => `"version": "${v}"` },
  // validate_mermaid's example result.
  { file: 'packages/mcp/README.md', count: 1, text: (v) => `"core": "${v}"` },
  // The example in the plugin's `meta.version` doc comment.
  {
    file: 'packages/eslint/index.ts',
    count: 1,
    prerelease: 'packages/eslint/package.json',
    text: (v) => `\`${v}+mermaid.`,
  },
];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function fail(message) {
  console.error(`bump-version: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { dryRun: false, root: process.cwd(), target: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--root') {
      args.root = argv[++i];
      if (!args.root) fail('--root needs a directory');
    } else if (arg === '-h' || arg === '--help') {
      console.log(
        'Usage: pnpm bump <patch|minor|major|x.y.z> [--dry-run] [--root <dir>]',
      );
      process.exit(0);
    } else if (arg.startsWith('-')) fail(`unknown option ${arg}`);
    else if (args.target) fail(`unexpected argument ${arg}`);
    else args.target = arg;
  }
  if (!args.target) {
    fail('give patch, minor, major or a version (x.y.z); see --help');
  }
  args.root = resolve(args.root);
  return args;
}

/** release.yml's manifest lists, read the way docs-consistency.test.ts reads them. */
function releaseLists(root) {
  const release = readFileSync(join(root, RELEASE_WORKFLOW), 'utf8');
  const list = (name) => {
    const match = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]\\.map`).exec(
      release,
    );
    if (!match)
      fail(`no \`const ${name} = [...]\` list in ${RELEASE_WORKFLOW}`);
    return match[1];
  };
  const stable = [...list('stable').matchAll(/'([^']+package\.json)'/g)].map(
    (m) => m[1],
  );
  const prereleases = [
    ...list('prereleases').matchAll(/\['([^']+package\.json)',\s*'([^']+)'\]/g),
  ].map((m) => ({ path: m[1], tag: m[2] }));
  if (stable.length === 0) fail(`empty stable list in ${RELEASE_WORKFLOW}`);
  return { stable, prereleases };
}

function nextVersion(current, target) {
  const [, major, minor, patch] = SEMVER.exec(current).map(Number);
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (target === 'minor') return `${major}.${minor + 1}.0`;
  if (target === 'major') return `${major + 1}.0.0`;
  const explicit = SEMVER.exec(target);
  if (!explicit) {
    fail(`"${target}" is not patch, minor, major or a version like 1.2.3`);
  }
  const a = explicit.slice(1).map(Number);
  const b = [major, minor, patch];
  const cmp = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (cmp <= 0) fail(`${target} is not above the current version ${current}`);
  return target;
}

function occurrences(text, needle) {
  let count = 0;
  for (
    let i = text.indexOf(needle);
    i !== -1;
    i = text.indexOf(needle, i + 1)
  ) {
    count++;
  }
  return count;
}

/** 1-based numbers of the lines holding `needle`. */
function linesWith(text, needle) {
  return text
    .split('\n')
    .flatMap((line, i) => (line.includes(needle) ? [i + 1] : []));
}

/**
 * Tracked lines still holding `version` that no edit covers, from `git grep`
 * (none when `root` is not a git checkout). Reported, never rewritten: such a
 * line is either history ("added in 0.68.0") or a new pin EDITS should list.
 */
function untouchedMentions(root, version, covered) {
  const grep = spawnSync('git', ['grep', '-n', '-F', '--', version], {
    cwd: root,
    encoding: 'utf8',
  });
  if (grep.status !== 0) return [];
  return grep.stdout
    .split('\n')
    .filter((line) => line && !covered.has(line.split(':', 2).join(':')));
}

function main() {
  const { dryRun, root, target } = parseArgs(process.argv.slice(2));
  const { stable, prereleases } = releaseLists(root);

  // Every manifest is read before anything is planned.
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const manifest = (path) => {
    const text = read(path);
    return { path, text, json: JSON.parse(text) };
  };
  const stableManifests = stable.map(manifest);
  const versions = [...new Set(stableManifests.map((m) => m.json.version))];
  if (versions.length !== 1) {
    fail(
      `the lockstep packages disagree on their version, so there is no one version to bump from:\n${stableManifests
        .map((m) => `  ${m.path}: ${m.json.name}@${m.json.version}`)
        .join('\n')}`,
    );
  }
  const [current] = versions;
  if (!SEMVER.test(current)) {
    fail(`the lockstep version ${current} is not a plain x.y.z version`);
  }
  const next = nextVersion(current, target);

  const prereleaseManifests = prereleases.map(({ path, tag }) => {
    const m = manifest(path);
    const pattern = new RegExp(
      `^${current.replaceAll('.', '\\.')}-${tag}\\.\\d+$`,
    );
    if (!pattern.test(m.json.version)) {
      fail(
        `${path} is ${m.json.version}, expected ${current}-${tag}.N (the lockstep version as a ${tag})`,
      );
    }
    return { ...m, from: m.json.version, to: `${next}-${tag}.0` };
  });

  // Plan every edit as (file, from, to, count), then check them all against
  // the files before writing any.
  const plan = [
    ...stableManifests.map((m) => ({
      file: m.path,
      from: `"version": "${current}"`,
      to: `"version": "${next}"`,
      count: 1,
    })),
    ...prereleaseManifests.map((m) => ({
      file: m.path,
      from: `"version": "${m.from}"`,
      to: `"version": "${m.to}"`,
      count: 1,
    })),
    ...EDITS.map((edit) => {
      const pre = edit.prerelease
        ? prereleaseManifests.find((m) => m.path === edit.prerelease)
        : undefined;
      if (edit.prerelease && !pre) {
        fail(
          `${edit.file}'s edit names ${edit.prerelease}, which is not in ${RELEASE_WORKFLOW}'s prereleases list`,
        );
      }
      return {
        file: edit.file,
        from: edit.text(pre ? pre.from : current),
        to: edit.text(pre ? pre.to : next),
        count: edit.count,
      };
    }),
  ];

  const contents = new Map();
  const problems = [];
  for (const step of plan) {
    if (!contents.has(step.file)) contents.set(step.file, read(step.file));
    const found = occurrences(contents.get(step.file), step.from);
    if (found !== step.count) {
      problems.push(
        `  ${step.file}: expected ${step.count} × ${step.from}, found ${found}`,
      );
    }
  }
  if (problems.length > 0) {
    fail(
      `nothing was changed, because these files no longer hold what the script expects:\n${problems.join('\n')}\nUpdate EDITS in scripts/bump-version.mjs to match where the version is now written.`,
    );
  }

  const covered = new Set();
  for (const step of plan) {
    for (const line of linesWith(contents.get(step.file), step.from)) {
      covered.add(`${step.file}:${line}`);
    }
  }
  const leftover = untouchedMentions(root, current, covered);

  console.log(
    `${dryRun ? 'Would bump' : 'Bumping'} ${current} -> ${next}${prereleaseManifests
      .map((m) => ` (${m.json.name} ${m.from} -> ${m.to})`)
      .join('')}`,
  );
  for (const step of plan) {
    const before = contents.get(step.file);
    for (const line of linesWith(before, step.from)) {
      const text = before.split('\n')[line - 1].trim();
      console.log(`  ${step.file}:${line}: ${text}`);
      console.log(
        `  ${' '.repeat(`${step.file}:${line}`.length)}  -> ${text.replaceAll(step.from, step.to)}`,
      );
    }
    contents.set(step.file, before.replaceAll(step.from, step.to));
  }

  if (leftover.length > 0) {
    console.log(
      `Left as is: lines that name ${current} outside the edits above. Check each is history, not a pin to add to EDITS:\n${leftover
        .map((line) => `  ${line}`)
        .join('\n')}`,
    );
  }
  if (dryRun) {
    console.log('Dry run: no files written.');
    return;
  }
  for (const [file, text] of contents) writeFileSync(join(root, file), text);
  console.log(
    `Wrote ${contents.size} files. Next: pnpm install (new workspace versions; the lockfile stays as it is), pnpm test, then commit the release PR.`,
  );
}

main();
