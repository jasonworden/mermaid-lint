import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { versionAbove } from './engine-versions.js';

import {
  BUNDLED,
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

/**
 * The other major a project may install: mermaid 13, validated by
 * `validate13.ts`. Experimental while 13 is in beta.
 */
const NEXT_MAJOR = 13;

/** Resolve `source`, read its version, and enforce the supported majors. */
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
  const bundled = bundledVersion();
  const major = Number.parseInt(version, 10);
  if (major !== Number.parseInt(bundled, 10) && major !== NEXT_MAJOR) {
    throw new MermaidSourceError(
      `project mermaid ${version} is not supported; mermaid-lint supports ${Number.parseInt(bundled, 10)}.x (tested with ${bundled}) and ${NEXT_MAJOR}.x (experimental)`,
    );
  }
  return { entry, version, major };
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

// mermaid calls DOMPurify.sanitize during parse for some diagram types.
// DOMPurify requires a DOM window at module-evaluation time, so we bootstrap
// jsdom lazily before the first mermaid import via a dynamic import chain.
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
  };
  if (major === NEXT_MAJOR) {
    // mermaid 13 needs no DOM. `createMermaid` gives an instance with its own
    // registry, so nothing here touches the project's default instance.
    const mod = await import(pathToFileURL(entry).href);
    const mermaid =
      typeof mod.createMermaid === 'function' ? mod.createMermaid() : undefined;
    if (typeof mermaid?.parse !== 'function') {
      throw new MermaidSourceError(
        `project mermaid ${version} at ${entry} does not export createMermaid`,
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
 * load is not cached, so a fixed `node_modules` works on the next call.
 *
 * @internal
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

/**
 * Load the project's mermaid 13 with every diagram type and theme preloaded,
 * so {@link validateWithMermaid13Sync} can run with no await. It makes an
 * instance of its own and never loads jsdom, merman or the bundled mermaid 12.
 *
 * @internal
 * @throws {MermaidSourceError} unless `source` is a project with mermaid 13.
 */
export async function preloadMermaid13(
  source: MermaidSource,
): Promise<Mermaid13Handle> {
  const { entry, version, major } = resolveSupported(source);
  if (source.from !== 'project' || major !== NEXT_MAJOR) {
    const found =
      source.from === 'project'
        ? `found ${version} at ${entry}`
        : `the bundled mermaid is ${Number.parseInt(version, 10)}`;
    throw new MermaidSourceError(
      `the synchronous validator needs mermaid ${NEXT_MAJOR} in the project; ${found}`,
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
      `project mermaid ${version} at ${entry} does not support synchronous validation`,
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
      `project mermaid ${version} at ${entry} failed to preload its diagram types: ${msg}`,
    );
  }
  await Promise.all(
    THEMES.map((theme) => mermaid.preload({ themes: [theme] }).catch(() => {})),
  );
  return { version, mermaid };
}
