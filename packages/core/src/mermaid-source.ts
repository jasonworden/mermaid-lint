import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { versionAbove } from './engine-versions.js';

/**
 * Which `mermaid` the parser fallback runs: the copy core bundles, or the one
 * the linted project installs.
 *
 * @public
 */
export type MermaidSetting = 'bundled' | 'project';

/**
 * Whether `value` is a {@link MermaidSetting}. For adapters whose option
 * arrives untyped from a linter's config, so they can reject a typo rather
 * than quietly validating with the bundled copy.
 *
 * @public
 */
export function isMermaidSetting(value: unknown): value is MermaidSetting {
  return value === 'bundled' || value === 'project';
}

/**
 * A {@link MermaidSetting} resolved against a directory: where a project's
 * `mermaid` is looked up from.
 *
 * @public
 */
export type MermaidSource =
  | { from: 'bundled' }
  | { from: 'project'; baseDir: string };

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

/**
 * Thrown when the requested `mermaid` cannot be used: it does not resolve, is
 * the wrong major, or does not behave like mermaid.
 *
 * @public
 */
export class MermaidSourceError extends Error {
  override name = 'MermaidSourceError';
}

/** The slice of mermaid's API the validator uses. @internal */
export type MermaidLike = {
  parse(text: string, opts: object): Promise<unknown>;
};

/** A loaded `mermaid` with the versions that decide whether it is trusted. @internal */
export interface LoadedMermaid {
  mermaid: MermaidLike;
  version: string;
  /** The file `mermaid` was imported from. */
  entry: string;
  bundledVersion: string;
  /** Whether this is the version core was tested against. */
  matchesBundled: boolean;
}

/** The copy core bundles. @internal */
export const BUNDLED: MermaidSource = { from: 'bundled' };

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

/** Resolve `source`, read its version, and enforce the same-major guard. */
function resolveSupported(source: MermaidSource): {
  entry: string;
  version: string;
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
  if (Number.parseInt(version, 10) !== Number.parseInt(bundled, 10)) {
    throw new MermaidSourceError(
      `project mermaid ${version} is not supported; mermaid-lint supports ${Number.parseInt(bundled, 10)}.x (tested with ${bundled})`,
    );
  }
  return { entry, version };
}

/**
 * The version of the `mermaid` `source` names, without importing it.
 *
 * @internal
 * @throws {MermaidSourceError} if it does not resolve or is the wrong major.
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

async function load(entry: string, version: string): Promise<LoadedMermaid> {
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
  return {
    mermaid,
    version,
    entry,
    bundledVersion: bundledVersion(),
    matchesBundled: version === bundledVersion(),
  };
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
  const { entry, version } = resolveSupported(source);
  let pending = _loaded.get(entry);
  if (!pending) {
    pending = load(entry, version);
    _loaded.set(entry, pending);
    pending.catch(() => _loaded.delete(entry));
  }
  return pending;
}
