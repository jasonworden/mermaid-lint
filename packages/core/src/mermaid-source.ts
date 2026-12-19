import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { versionAbove } from './engine-versions.js';

import {
  BUNDLED,
  LEGACY_TESTED_VERSION,
  type LoadedMermaid,
  type Mermaid13Handle,
  type MermaidSetting,
  type MermaidSource,
  MermaidSourceError,
} from './mermaid-types.js';

export {
  BUNDLED,
  isMermaidSetting,
  MermaidSourceError,
} from './mermaid-types.js';
export type {
  LoadedMermaid,
  Mermaid13Handle,
  MermaidLike,
  MermaidSetting,
  MermaidSource,
} from './mermaid-types.js';

/**
 * Resolve a {@link MermaidSetting} into a {@link MermaidSource}. `undefined`
 * and `'bundled'` mean the bundled copy; `baseDir` is made absolute.
 *
 * @public
 */
export function mermaidSource(
  setting: MermaidSetting | undefined,
  baseDir: string,
): MermaidSource {
  return setting === 'project'
    ? { from: 'project', baseDir: resolve(baseDir) }
    : { from: 'bundled' };
}

const _require = createRequire(import.meta.url);

let _bundledVersion: string | undefined;
function bundledVersion(): string {
  _bundledVersion ??= versionAbove(_require.resolve('mermaid'), 'mermaid');
  return _bundledVersion;
}

/** Walk up from `dir` looking for a Yarn Plug'n'Play runtime. */
function hasPnpFile(dir: string): boolean {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, '.pnp.cjs'))) return true;
    if (dirname(d) === d) return false;
  }
}

function noMermaid(baseDir: string): MermaidSourceError {
  const pnp =
    process.versions.pnp === undefined && hasPnpFile(baseDir)
      ? " Under Yarn Plug'n'Play, run mermaid-lint through yarn (for example `yarn mermaid-lint`)."
      : '';
  return new MermaidSourceError(
    `mermaid is set to "project", but no mermaid package resolves from ${baseDir}.${pnp}`,
  );
}

/**
 * The nearest ancestor of `dir` with its own `node_modules/mermaid`. Resolving
 * with `createRequire` alone would also search Node's global paths
 * (`NODE_PATH`, which pnpm points at its hoisted store), finding a mermaid the
 * project does not own.
 */
function ownerOfMermaid(dir: string): string | undefined {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, 'node_modules', 'mermaid', 'package.json'))) {
      return d;
    }
    if (dirname(d) === d) return undefined;
  }
}

function resolveEntry(source: MermaidSource): string {
  if (source.from === 'bundled') return _require.resolve('mermaid');
  const { baseDir } = source;
  // Under Plug'n'Play there is no node_modules; the runtime patches resolution.
  const from =
    process.versions.pnp === undefined ? ownerOfMermaid(baseDir) : baseDir;
  if (from === undefined) throw noMermaid(baseDir);
  try {
    return createRequire(join(from, '__mermaid_lint__.js')).resolve('mermaid');
  } catch {
    throw noMermaid(baseDir);
  }
}

/** The major core bundles and validates with by default (`validate13.ts`). */
const CURRENT_MAJOR = 13;

/**
 * The other major a project may install: mermaid 12, validated by the legacy
 * pipeline in `validate.ts` (merman, jsdom, `preprocess.ts`, `explain/`).
 * Kept so a repo whose renderer still runs 12 can lint with it; it goes when
 * mermaid 12 support does.
 */
const LEGACY_MAJOR = 12;

/**
 * The first mermaid 13 release a project may install. A 13 prerelease is
 * refused: `validate13.ts` relies on behavior only 13.0.0 and later have.
 */
const CURRENT_FLOOR = '13.0.0';

/**
 * Why a project mermaid of `version` cannot be used, or `undefined` when it
 * can: 13.x from {@link CURRENT_FLOOR}, or 12.x on the legacy pipeline.
 */
function unsupportedReason(version: string): string | undefined {
  const major = Number.parseInt(version, 10);
  const supports = `mermaid-lint supports ${CURRENT_MAJOR}.x from ${CURRENT_FLOOR} (tested with ${bundledVersion()}) and ${LEGACY_MAJOR}.x (legacy, tested with ${LEGACY_TESTED_VERSION})`;
  if (major === CURRENT_MAJOR && version.includes('-')) {
    return `project mermaid ${version} is a prerelease and is not supported; ${supports}`;
  }
  if (major !== CURRENT_MAJOR && major !== LEGACY_MAJOR) {
    return `project mermaid ${version} is not supported; ${supports}`;
  }
  return undefined;
}

/** Resolve `source`, read its version, and enforce the supported versions. */
function resolveSupported(source: MermaidSource): {
  entry: string;
  version: string;
  major: number;
} {
  const entry = resolveEntry(source);
  let version: string;
  try {
    version = versionAbove(entry, 'mermaid');
  } catch (err) {
    // A config error like the others, not a crash: the package that resolves
    // as `mermaid` has no package.json of mermaid's above its entry.
    const msg = err instanceof Error ? err.message : String(err);
    throw new MermaidSourceError(
      `cannot read the version of the project mermaid at ${entry}: ${msg}`,
    );
  }
  const reason = unsupportedReason(version);
  if (reason !== undefined) throw new MermaidSourceError(reason);
  return { entry, version, major: Number.parseInt(version, 10) };
}

/**
 * The version of the `mermaid` `source` names, without importing it.
 *
 * @internal
 * @throws {MermaidSourceError} if it does not resolve or is an unsupported major.
 */
export function mermaidVersion(source: MermaidSource): string {
  return resolveSupported(source).version;
}

/**
 * The `mermaid` a project installs, as `"mermaid": "project"` would resolve
 * it from `baseDir`, and whether mermaid-lint can lint with it. Reads only its
 * `package.json` version and never imports it. `undefined` when none resolves
 * or its version cannot be read.
 *
 * @public
 */
export function installedMermaid(
  baseDir: string,
): { version: string; supported: boolean } | undefined {
  let version: string;
  try {
    const entry = resolveEntry({ from: 'project', baseDir: resolve(baseDir) });
    version = versionAbove(entry, 'mermaid');
  } catch {
    return undefined;
  }
  return { version, supported: unsupportedReason(version) === undefined };
}

// mermaid 12 calls DOMPurify.sanitize during parse for some diagram types.
// DOMPurify requires a DOM window at module-evaluation time, so we bootstrap
// jsdom lazily before the first mermaid 12 import via a dynamic import chain.
// mermaid 13 needs no DOM, so the default pipeline never gets here.
// Memoised: concurrent first loads (two project copies, say) would otherwise
// each pass the `window` check before either awaits jsdom, and build two.
let _dom: Promise<void> | undefined;
function bootstrapDom(): Promise<void> {
  _dom ??= createDom().catch((err: unknown) => {
    _dom = undefined;
    throw err;
  });
  return _dom;
}

async function createDom(): Promise<void> {
  if (globalThis.window) return;
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('');
  Object.defineProperty(globalThis, 'window', {
    value: window,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: window.document,
    writable: true,
    configurable: true,
  });
  // sequenceDiagram `box` parser references bare `Option` (HTMLOptionElement),
  // which jsdom attaches to window but not globalThis.
  Object.defineProperty(globalThis, 'Option', {
    value: (window as unknown as Window & typeof globalThis).Option,
    writable: true,
    configurable: true,
  });
}

const _loaded = new Map<string, Promise<LoadedMermaid>>();

async function load(
  entry: string,
  version: string,
  major: number,
): Promise<LoadedMermaid> {
  const loaded = {
    version,
    entry,
    major,
    bundledVersion: bundledVersion(),
    matchesBundled: version === bundledVersion(),
    testedVersion:
      major === LEGACY_MAJOR ? LEGACY_TESTED_VERSION : bundledVersion(),
    fastPath: version === LEGACY_TESTED_VERSION,
  };
  if (major === CURRENT_MAJOR) {
    // mermaid 13 needs no DOM. `createMermaid` gives an instance with its own
    // registry, so nothing here touches the project's default instance.
    const mod = await import(pathToFileURL(entry).href);
    const mermaid =
      typeof mod.createMermaid === 'function' ? mod.createMermaid() : undefined;
    if (typeof mermaid?.parse !== 'function') {
      throw new MermaidSourceError(
        `mermaid ${version} at ${entry} does not export createMermaid`,
      );
    }
    return { mermaid, ...loaded };
  }
  await bootstrapDom();
  const mod = await import(pathToFileURL(entry).href);
  const mermaid = mod.default ?? mod;
  if (typeof mermaid?.parse !== 'function') {
    throw new MermaidSourceError(
      `project mermaid ${version} at ${entry} does not export parse`,
    );
  }
  try {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'loose' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new MermaidSourceError(
      `project mermaid ${version} at ${entry} failed to initialize: ${msg}`,
    );
  }
  return { mermaid, ...loaded };
}

/**
 * Load the `mermaid` `source` names, once per resolved entry file. A rejected
 * load is not cached, so a fixed `node_modules` works on the next call. The
 * CLI (`doctor`, the setup that checks a project's mermaid) and the MCP
 * server call it to report which mermaid a project would use.
 *
 * @public
 * @throws {MermaidSourceError} if it cannot be used.
 */
export async function loadMermaid(
  source: MermaidSource,
): Promise<LoadedMermaid> {
  const { entry, version, major } = resolveSupported(source);
  let pending = _loaded.get(entry);
  if (!pending) {
    pending = load(entry, version, major);
    _loaded.set(entry, pending);
    pending.catch(() => _loaded.delete(entry));
  }
  return pending;
}

// Pseudo-ids in mermaid 13's registry that reject on preload.
const PSEUDO_DIAGRAMS = new Set(['error', '---']);

// Every theme mermaid 13 knows. Each is preloaded on its own and a rejection
// is ignored, so a name a later 13 drops does not break preload.
const THEMES = [
  'default',
  'dark',
  'forest',
  'neutral',
  'base',
  'classic',
  'classic-dark',
  'redux',
  'redux-dark',
  'neo',
  'neo-dark',
];

/** The smallest text with an embedded diagram, to load mermaid's block pass. */
const EMBEDDED_DIAGRAM =
  'flowchart LR\n  mermaid a {\n    flowchart LR\n      b\n  }\n';

/**
 * Load a mermaid 13 (the bundled copy, or a project's) with every diagram
 * type and theme preloaded, and the pass embedded diagrams need, so
 * {@link validateWithMermaid13Sync} can run with no await. It makes an instance of its own and never loads jsdom or merman.
 *
 * @public
 * @throws {MermaidSourceError} if `source` is a project on mermaid 12.
 */
export async function preloadMermaid13(
  source: MermaidSource,
): Promise<Mermaid13Handle> {
  const { entry, version, major } = resolveSupported(source);
  if (major !== CURRENT_MAJOR) {
    throw new MermaidSourceError(
      `the synchronous validator needs mermaid ${CURRENT_MAJOR}; found ${version} at ${entry}`,
    );
  }
  const mod = await import(pathToFileURL(entry).href);
  const mermaid =
    typeof mod.createMermaid === 'function' ? mod.createMermaid() : undefined;
  if (
    typeof mermaid?.renderSync !== 'function' ||
    typeof mermaid.preload !== 'function' ||
    typeof mermaid.getRegisteredDiagramsMetadata !== 'function'
  ) {
    throw new MermaidSourceError(
      `mermaid ${version} at ${entry} does not support synchronous validation`,
    );
  }
  const types = (mermaid.getRegisteredDiagramsMetadata() as { id: string }[])
    .map((d) => d.id)
    .filter((id) => !PSEUDO_DIAGRAMS.has(id));
  try {
    await mermaid.preload({ types });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new MermaidSourceError(
      `mermaid ${version} at ${entry} failed to preload its diagram types: ${msg}`,
    );
  }
  await Promise.all(
    THEMES.map((theme) => mermaid.preload({ themes: [theme] }).catch(() => {})),
  );
  // Embedded diagrams (`mermaid id { ... }` blocks) need a pass that
  // `preload` does not load: mermaid fetches it on the first parse of a text
  // with a block. One such parse loads it for every `renderSync` after.
  // A rejection is ignored; a diagram with a block then reports mermaid's
  // NOT_LOADED error rather than passing.
  await Promise.resolve()
    .then(() => mermaid.parse(EMBEDDED_DIAGRAM))
    .catch(() => {});
  return { version, mermaid };
}
