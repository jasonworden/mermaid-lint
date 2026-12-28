#!/usr/bin/env node
// Installs the built CLI into a throwaway project with a real package manager
// and checks that `"mermaid": "project"` finds the project's own mermaid the
// way that manager lays it out.
//
// The fixture pins a mermaid 13, the only major a project may lint with. It
// may be the very release core bundles, so the version alone does not prove
// which copy ran: `mermaid-lint doctor` must also say the mermaid came from
// the project. Every leg also checks
// that each installed @mermaid-lint/core is the packed build of this checkout,
// not the registry release with the same version number.
//
// Each leg then swaps @mermaid-lint/cli for the `mermaid-lint` package, the
// CLI's short name, and checks the same again: only that package's own bin
// can be running.
//
//   npm       flat node_modules: the CLI runs and reports the project's
//             mermaid.
//   pnpm      isolated node_modules: as npm; then, with mermaid dropped from
//             the project's dependencies (so it is only core's transitive
//             copy), the CLI must exit 2 rather than fall back to it.
//   yarn-pnp  Yarn Berry Plug'n'Play: `yarn mermaid-lint` runs and reports
//             the project's mermaid; a CLI run outside the PnP runtime must
//             exit 2 and say to run it through yarn.
//
// Run `pnpm -r build` first: core, cli and mermaid-lint are packed with
// `pnpm pack`, which rewrites `workspace:*` to real versions. Installing needs
// the network. Every file it writes goes under os.tmpdir().
//
// Usage: node scripts/pm-integration/run.mjs <npm|pnpm|yarn-pnp>
// Prints `ok <manager>` and exits 0, or prints what failed and exits 1.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE = join(ROOT, 'scripts/pm-integration/fixture');
// The project's mermaid: a 13, the only major `"mermaid": "project"` takes.
const MERMAID = '13.0.0';
// Yarn Berry comes from npm rather than corepack: Node 25 and later no longer
// ship corepack, and CI runs Node 26. Pinned so a Yarn release can't move it.
const YARN = '4.19.0';
const MANAGERS = ['npm', 'pnpm', 'yarn-pnp'];

const manager = process.argv[2];
if (!MANAGERS.includes(manager)) {
  console.error(
    `usage: node scripts/pm-integration/run.mjs <${MANAGERS.join('|')}>`,
  );
  process.exit(2);
}
for (const pkg of ['core', 'cli']) {
  if (!existsSync(join(ROOT, 'packages', pkg, 'dist'))) {
    console.error(`packages/${pkg}/dist not found; run \`pnpm -r build\`.`);
    process.exit(2);
  }
}

// The real path: macOS's tmpdir is behind a symlink, and Yarn's PnP map
// compares package paths as written.
const work = realpathSync(
  mkdtempSync(join(tmpdir(), `mermaid-lint-pm-${manager}-`)),
);
const project = join(work, 'project');
const tarballs = join(work, 'tarballs');

class Failure extends Error {}

/** Run a command; return its result, never throwing on a non-zero exit. */
function run(cmd, args, { cwd = project, env = process.env } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    // A hung install should fail the job, not ride out its timeout.
    timeout: 10 * 60 * 1000,
    shell: process.platform === 'win32',
  });
  if (res.error) throw new Failure(`${cmd} ${args.join(' ')}: ${res.error}`);
  return res;
}

function describe(cmd, args, res) {
  return [
    `$ ${cmd} ${args.join(' ')}  (exit ${res.status})`,
    `--- stdout\n${res.stdout}`,
    `--- stderr\n${res.stderr}`,
  ].join('\n');
}

/** Run a command that must succeed. */
function must(cmd, args, opts) {
  const res = run(cmd, args, opts);
  if (res.status !== 0) {
    throw new Failure(`command failed\n${describe(cmd, args, res)}`);
  }
  return res;
}

/** Installs reach the registry; retry a transient failure twice. */
function install(cmd, args, opts) {
  let res;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = run(cmd, args, opts);
    if (res.status === 0) return res;
    console.error(`install attempt ${attempt} failed (exit ${res.status})`);
  }
  throw new Failure(`install failed\n${describe(cmd, args, res)}`);
}

function pack(pkg) {
  must('pnpm', ['pack', '--pack-destination', tarballs], {
    cwd: join(ROOT, 'packages', pkg),
  });
  // @mermaid-lint/cli packs as mermaid-lint-cli-1.2.3.tgz, mermaid-lint as
  // mermaid-lint-1.2.3.tgz.
  const prefix = pkg === 'mermaid-lint' ? pkg : `mermaid-lint-${pkg}`;
  const file = readdirSync(tarballs).find((f) =>
    new RegExp(`^${prefix}-\\d`).test(f),
  );
  if (!file) throw new Failure(`pnpm pack wrote no tarball for ${pkg}`);
  return `file:../tarballs/${file}`;
}

/**
 * @param {object} options
 * @param {boolean} options.withMermaid Whether the project depends on mermaid.
 * @param {boolean} [options.shortName] Depend on `mermaid-lint` alone, not on
 *   @mermaid-lint/cli and core.
 */
function writeManifest({ withMermaid, shortName = false }) {
  const manifest = JSON.parse(
    readFileSync(join(FIXTURE, 'package.json'), 'utf8'),
  );
  if (manifest.dependencies.mermaid !== MERMAID) {
    throw new Failure(`fixture must pin mermaid ${MERMAID}`);
  }
  // JSON.stringify drops an undefined entry.
  if (!withMermaid) manifest.dependencies.mermaid = undefined;
  if (shortName) {
    manifest.dependencies['mermaid-lint'] = specs.short;
  } else {
    manifest.dependencies['@mermaid-lint/cli'] = specs.cli;
    manifest.dependencies['@mermaid-lint/core'] = specs.core;
  }
  // The packed packages depend on each other by version; point those at the
  // tarballs too, never at whatever the registry holds under the same number.
  const pin = {
    '@mermaid-lint/cli': specs.cli,
    '@mermaid-lint/core': specs.core,
  };
  if (manager === 'npm') manifest.overrides = pin;
  if (manager === 'yarn-pnp') manifest.resolutions = pin;
  writeFileSync(
    join(project, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

/** Run the installed CLI through the manager on the fixture diagram. */
function lint(exec) {
  const args = [
    ...exec.args,
    'mermaid-lint',
    'diagram.mmd',
    '--format',
    'json',
  ];
  return { args, res: run(exec.cmd, args) };
}

function expectProjectMermaid(exec) {
  const { args, res } = lint(exec);
  if (res.status !== 0) {
    throw new Failure(`expected exit 0\n${describe(exec.cmd, args, res)}`);
  }
  let report;
  try {
    report = JSON.parse(res.stdout);
  } catch {
    throw new Failure(`stdout is not JSON\n${describe(exec.cmd, args, res)}`);
  }
  if (report.versions?.mermaid !== MERMAID) {
    throw new Failure(
      `expected versions.mermaid ${MERMAID}, got ${report.versions?.mermaid}\n${describe(exec.cmd, args, res)}`,
    );
  }
  // The version can equal the bundled one, so ask where the mermaid is from.
  const doctorArgs = [
    ...exec.args,
    'mermaid-lint',
    'doctor',
    'diagram.mmd',
    '--format',
    'json',
  ];
  const doctor = run(exec.cmd, doctorArgs);
  let source;
  try {
    source = JSON.parse(doctor.stdout).mermaid?.source;
  } catch {
    source = undefined;
  }
  if (doctor.status !== 0 || source !== 'project') {
    throw new Failure(
      `expected doctor to report mermaid.source "project"\n${describe(exec.cmd, doctorArgs, doctor)}`,
    );
  }
}

function expectConfigError(cmd, args, res, needle) {
  if (res.status !== 2 || !res.stderr.includes(needle)) {
    throw new Failure(
      `expected exit 2 with stderr containing ${JSON.stringify(needle)}\n${describe(cmd, args, res)}`,
    );
  }
}

/**
 * A hash of every file under a package's `dist`. Self-contained, so the yarn
 * leg can inline its source into a script run under the PnP runtime, where
 * `fs` reads straight out of Yarn's zip cache.
 */
function hashDist(pkgDir) {
  const { createHash } = require('node:crypto');
  const fs = require('node:fs');
  const path = require('node:path');
  const hash = createHash('sha256');
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const abs = path.join(dir, name);
      if (fs.statSync(abs).isDirectory()) walk(abs, `${rel}${name}/`);
      else hash.update(`${rel}${name}\0`).update(fs.readFileSync(abs));
    }
  };
  walk(path.join(pkgDir, 'dist'), '');
  return hash.digest('hex');
}
const require = createRequire(import.meta.url);

/**
 * Every real @mermaid-lint/core directory in a node_modules tree, nested
 * copies and pnpm's .pnpm store included. Symlinks (pnpm's top level) are
 * skipped: what they point at is found in the store.
 */
function installedCores(nodeModules, out = []) {
  const dirs = (dir) =>
    readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  const visit = (dir, name) => {
    if (name === '@mermaid-lint/core') out.push(dir);
    const nested = join(dir, 'node_modules');
    if (existsSync(nested)) installedCores(nested, out);
  };
  for (const name of dirs(nodeModules)) {
    const dir = join(nodeModules, name);
    if (name === '.pnpm') {
      for (const entry of dirs(dir)) {
        const nested = join(dir, entry, 'node_modules');
        if (existsSync(nested)) installedCores(nested, out);
      }
    } else if (name.startsWith('@')) {
      for (const pkg of dirs(dir)) visit(join(dir, pkg), `${name}/${pkg}`);
    } else {
      visit(dir, name);
    }
  }
  return out;
}

/**
 * Fail unless every installed @mermaid-lint/core has this checkout's dist.
 * Core and cli carry the published version number, so a silently ignored
 * override would install the registry's core and still pass otherwise.
 */
function expectPackedCore() {
  const want = hashDist(join(ROOT, 'packages/core'));
  let found;
  if (manager === 'yarn-pnp') {
    const probe = join(project, 'core-probe.cjs');
    writeFileSync(
      probe,
      `${hashDist}
const pnp = require('pnpapi');
const out = [];
for (const loc of pnp.getAllLocators()) {
  if (loc.name !== '@mermaid-lint/core') continue;
  const dir = pnp.getPackageInformation(loc).packageLocation;
  out.push({ dir, hash: hashDist(dir) });
}
console.log(JSON.stringify(out));
`,
    );
    const res = must(process.execPath, [yarnBin, 'node', probe]);
    found = JSON.parse(res.stdout);
    rmSync(probe);
  } else {
    found = installedCores(join(project, 'node_modules')).map((dir) => ({
      dir,
      hash: hashDist(dir),
    }));
  }
  if (found.length === 0) {
    throw new Failure('found no installed @mermaid-lint/core');
  }
  const stale = found.filter((c) => c.hash !== want);
  if (stale.length > 0) {
    throw new Failure(
      `installed @mermaid-lint/core is not the packed build of this checkout (its dist differs):\n${stale.map((c) => `  ${c.dir}`).join('\n')}`,
    );
  }
}

let specs;
let yarnBin;

function main() {
  mkdirSync(tarballs);
  specs = {
    core: pack('core'),
    cli: pack('cli'),
    short: pack('mermaid-lint'),
  };
  cpSync(FIXTURE, project, { recursive: true });
  writeManifest({ withMermaid: true });

  if (manager === 'npm') {
    const npmInstall = ['install', '--no-audit', '--no-fund'];
    const exec = { cmd: 'npm', args: ['exec', '--no', '--'] };
    install('npm', npmInstall);
    expectPackedCore();
    expectProjectMermaid(exec);

    // From nothing: npm would keep the first install's bin link otherwise.
    rmSync(join(project, 'node_modules'), { recursive: true });
    rmSync(join(project, 'package-lock.json'));
    writeManifest({ withMermaid: true, shortName: true });
    install('npm', npmInstall);
    expectPackedCore();
    expectProjectMermaid(exec);
    return;
  }

  if (manager === 'pnpm') {
    // pnpm-workspace.yaml is where both pnpm 10 and 11 read settings (11
    // ignores package.json's "pnpm" field). The isolated layout
    // is pnpm's default, stated so a global setting can't hoist the transitive
    // copy into node_modules/mermaid. CI makes pnpm default to a frozen
    // lockfile, and this project has none.
    writeFileSync(
      join(project, 'pnpm-workspace.yaml'),
      [
        'nodeLinker: isolated',
        'shamefullyHoist: false',
        'overrides:',
        `  '@mermaid-lint/cli': '${specs.cli}'`,
        `  '@mermaid-lint/core': '${specs.core}'`,
        '',
      ].join('\n'),
    );
    const pnpmInstall = ['install', '--no-frozen-lockfile'];
    const exec = { cmd: 'pnpm', args: ['exec'] };
    install('pnpm', pnpmInstall);
    expectPackedCore();
    expectProjectMermaid(exec);

    writeManifest({ withMermaid: true, shortName: true });
    install('pnpm', pnpmInstall);
    if (existsSync(join(project, 'node_modules/@mermaid-lint/cli'))) {
      throw new Failure('pnpm left @mermaid-lint/cli after it was dropped');
    }
    expectPackedCore();
    expectProjectMermaid(exec);

    writeManifest({ withMermaid: false });
    install('pnpm', pnpmInstall);
    if (existsSync(join(project, 'node_modules/mermaid'))) {
      throw new Failure('pnpm left node_modules/mermaid after it was dropped');
    }
    const { args, res } = lint(exec);
    expectConfigError(
      'pnpm',
      args,
      res,
      'mermaid is set to "project", but no mermaid package resolves from',
    );
    return;
  }

  // yarn-pnp
  const tool = join(work, 'yarn');
  install('npm', [
    'install',
    '--prefix',
    tool,
    '--no-audit',
    '--no-fund',
    `@yarnpkg/cli-dist@${YARN}`,
  ]);
  yarnBin = join(tool, 'node_modules/@yarnpkg/cli-dist/bin/yarn.js');
  const yarn = yarnBin;
  // An empty lockfile makes this directory its own Yarn project. Yarn turns
  // immutable installs on under CI, which would refuse to write the lockfile.
  writeFileSync(join(project, 'yarn.lock'), '');
  writeFileSync(
    join(project, '.yarnrc.yml'),
    'nodeLinker: pnp\nenableImmutableInstalls: false\nenableTelemetry: false\n',
  );
  const env = { ...process.env, YARN_ENABLE_IMMUTABLE_INSTALLS: 'false' };
  install(process.execPath, [yarn, 'install'], { env });
  if (!existsSync(join(project, '.pnp.cjs'))) {
    throw new Failure('yarn install wrote no .pnp.cjs');
  }
  expectPackedCore();
  expectProjectMermaid({ cmd: process.execPath, args: [yarn] });

  writeManifest({ withMermaid: true, shortName: true });
  install(process.execPath, [yarn, 'install'], { env });
  expectPackedCore();
  expectProjectMermaid({ cmd: process.execPath, args: [yarn] });

  // Outside the PnP runtime there is no node_modules to find mermaid in. The
  // installed CLI lives in Yarn's zip cache, which plain node can't run, so
  // this runs this checkout's build: a mermaid-lint installed elsewhere (a
  // global install, say) linting a PnP project.
  const cli = join(ROOT, 'packages/cli/dist/cli.js');
  const args = [cli, 'diagram.mmd', '--format', 'json'];
  // spawn skips undefined entries: no inherited `--require .pnp.cjs`.
  const plainEnv = { ...process.env, NODE_OPTIONS: undefined };
  const res = run(process.execPath, args, { env: plainEnv });
  expectConfigError(process.execPath, args, res, "Under Yarn Plug'n'Play");
}

// Remove the work dir unless a check failed, which leaves it to inspect.
let keep = false;
try {
  main();
  console.log(`ok ${manager}`);
} catch (err) {
  if (!(err instanceof Failure)) throw err;
  keep = true;
  console.error(`FAIL ${manager}: ${err.message}`);
  console.error(`(left ${work} for inspection)`);
  process.exitCode = 1;
} finally {
  if (!keep) rmSync(work, { recursive: true, force: true });
}
