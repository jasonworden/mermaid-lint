import { resolve } from 'node:path';
import {
  type Mermaid13Handle,
  MermaidSourceError,
  mermaidSource,
  preloadMermaid13,
} from '@mermaid-lint/core';

// ESLint rules and languages are synchronous, and loading mermaid is not. So
// the user's config awaits `preload()` once, and every rule after it reads
// the ready instance from here.

/** What every not-preloaded message tells the user to do. */
export const ADD_PRELOAD =
  'add `await mermaidLint.preload()` to your ESLint config before the exported array';

/**
 * One load per resolved project directory, for the life of the process. A
 * failed load is dropped, so fixing the project and calling again retries.
 */
const loads = new Map<string, Promise<Mermaid13Handle>>();

// Process-wide: the last `preload()` to succeed is the mermaid every rule uses.
let handle: Mermaid13Handle | undefined;

async function load(baseDir: string): Promise<Mermaid13Handle> {
  try {
    return await preloadMermaid13(mermaidSource('project', baseDir));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new MermaidSourceError(
      `@mermaid-lint/eslint-plugin needs mermaid 13 installed in the project at ${baseDir}: ${msg}`,
      { cause: err },
    );
  }
}

/**
 * Load the project's mermaid 13, with every diagram type and theme ready, so
 * the plugin's rules can validate synchronously. Await it in the ESLint
 * config, before the exported array. A second call for the same directory
 * reuses the first load.
 *
 * @param options.cwd - Where to resolve `mermaid` from. Defaults to
 *   `process.cwd()`.
 * @throws {MermaidSourceError} if no mermaid resolves there, or it is not 13.
 */
export async function preload(options: { cwd?: string } = {}): Promise<void> {
  const baseDir = resolve(options.cwd ?? process.cwd());
  let pending = loads.get(baseDir);
  if (!pending) {
    pending = load(baseDir);
    loads.set(baseDir, pending);
    pending.catch(() => loads.delete(baseDir));
  }
  handle = await pending;
}

/** The mermaid `preload()` loaded, or `undefined` before it has resolved. */
export function getHandle(): Mermaid13Handle | undefined {
  return handle;
}
