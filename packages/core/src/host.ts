// The platform's pieces of the validator: how to load mermaid, and whether
// there is a filesystem. This module imports nothing from Node, so everything
// on the lint path can call it; each entry point registers
// its own implementation (`host-node.ts` from `index.ts`, `host-browser.ts`
// from `browser.ts`).
import type { LoadedMermaid, MermaidSource } from './mermaid-types.js';

/** The slice of a filesystem `click-target-not-found` needs. @internal */
export interface HostFiles {
  exists(path: string): boolean;
  dirname(path: string): string;
  resolve(dir: string, relative: string): string;
}

/** @internal */
export interface Host {
  loadMermaid(
    source: MermaidSource,
  ): Promise<Pick<LoadedMermaid, 'mermaid' | 'major'>>;
  /** Absent where there is no filesystem (the browser). */
  files?: HostFiles;
}

let _host: Host | undefined;

/** Register the platform implementation. The last call wins. @internal */
export function setHost(host: Host): void {
  _host = host;
}

/**
 * The registered platform implementation.
 *
 * @internal
 * @throws if no entry point registered one. There is no fallback: a missing
 *   host must never read as a diagram being valid.
 */
export function host(): Host {
  if (!_host) {
    throw new Error(
      'mermaid-lint: no host registered. Import @mermaid-lint/core (Node) or @mermaid-lint/core/browser before validating.',
    );
  }
  return _host;
}
