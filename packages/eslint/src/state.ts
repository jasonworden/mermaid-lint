import {
  type Mermaid13Handle,
  type MermaidSetting,
  type MermaidSource,
  MermaidSourceError,
  isMermaidSetting,
  mermaidSource,
  preloadMermaid13,
} from '@mermaid-lint/core';

// ESLint rules and languages are synchronous, and loading mermaid is not. So
// the user's config awaits `preload()` once, and every rule after it reads
// the ready instance from here.

/** What every not-preloaded message tells the user to do. */
export const ADD_PRELOAD =
  'add `await mermaidLint.preload()` to your ESLint config before the exported array';

/** The options `preload()` takes. */
export interface PreloadOptions {
  /**
   * Which mermaid 13 validates: `"bundled"` (the default), the copy
   * `@mermaid-lint/core` ships, or `"project"`, the one the project installs.
   */
  mermaid?: MermaidSetting;
  /**
   * Where `"project"` resolves `mermaid` from. Defaults to `process.cwd()`.
   * The bundled copy ignores it.
   */
  cwd?: string;
}

/**
 * One load per source (the bundled copy, or a resolved project directory),
 * for the life of the process. A failed load is dropped, so fixing the
 * project and calling again retries.
 */
const loads = new Map<string, Promise<Mermaid13Handle>>();

// Process-wide: the last `preload()` to succeed is the mermaid every rule uses.
let handle: Mermaid13Handle | undefined;

async function load(source: MermaidSource): Promise<Mermaid13Handle> {
  if (source.from === 'bundled') return preloadMermaid13(source);
  try {
    return await preloadMermaid13(source);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new MermaidSourceError(
      `@mermaid-lint/eslint-plugin needs mermaid 13 installed in the project at ${source.baseDir}: ${msg}`,
      { cause: err },
    );
  }
}

/**
 * Load mermaid 13, with every diagram type and theme ready, so the plugin's
 * rules can validate synchronously: the copy `@mermaid-lint/core` bundles by
 * default, or the project's with `mermaid: "project"`. Await it in the ESLint
 * config, before the exported array. A second call for the same source
 * reuses the first load.
 *
 * @param options.mermaid - `"bundled"` (the default) or `"project"`.
 * @param options.cwd - Where `"project"` resolves `mermaid` from. Defaults to
 *   `process.cwd()`.
 * @throws {Error} if `mermaid` is any other value.
 * @throws {MermaidSourceError} under `"project"`, if no mermaid resolves
 *   there, or it is not 13.0.0 or later.
 */
export async function preload(options: PreloadOptions = {}): Promise<void> {
  const { mermaid } = options;
  // Checked up front, as the other adapters do: an unknown value would
  // otherwise lint with the bundled copy while the user believes their
  // project's mermaid decided.
  if (mermaid !== undefined && !isMermaidSetting(mermaid)) {
    throw new Error(
      `@mermaid-lint/eslint-plugin: mermaid must be "bundled" or "project", got: ${JSON.stringify(mermaid)}`,
    );
  }
  const source = mermaidSource(mermaid, options.cwd ?? process.cwd());
  const key =
    source.from === 'project' ? `project:${source.baseDir}` : 'bundled';
  let pending = loads.get(key);
  if (!pending) {
    pending = load(source);
    loads.set(key, pending);
    pending.catch(() => loads.delete(key));
  }
  handle = await pending;
}

/** The mermaid `preload()` loaded, or `undefined` before it has resolved. */
export function getHandle(): Mermaid13Handle | undefined {
  return handle;
}
