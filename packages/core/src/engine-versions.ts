import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const _require = createRequire(import.meta.url);

/**
 * Versions of the code that decides what a diagram's diagnostics are: this
 * package and the two parsers it runs.
 *
 * @public
 */
export interface EngineVersions {
  /** `@mermaid-lint/core`. */
  core: string;
  /** The installed `mermaid`. */
  mermaid: string;
  /** The installed `@mermanjs/web-analysis` (the WASM fast path). */
  merman: string;
}

/**
 * Walk up from `start` to the `package.json` whose `name` is `name`, and return
 * its `version`.
 *
 * Neither parser exports its `package.json` in a way that survives every
 * version (`@mermanjs/web-analysis` exports none), so this starts from an entry
 * the package does export and climbs. Matching on `name` stops a nested
 * `package.json` (some packages ship one per `dist/` subdirectory) from being
 * mistaken for the package's own.
 *
 * @internal
 */
export function versionAbove(start: string, name: string): string {
  let dir = dirname(start);
  for (;;) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (pkg?.name === name && typeof pkg.version === 'string') {
        return pkg.version;
      }
    } catch {
      // No package.json here, or not one we can read: keep climbing.
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`cannot find the package.json of ${name}`);
    }
    dir = parent;
  }
}

let _versions: EngineVersions | undefined;

/**
 * The installed versions of core, mermaid, and merman, resolved from where
 * core itself loads them — so a caller in another package sees the copies
 * core runs, not whatever its own `node_modules` holds.
 *
 * For keying caches of lint results: a diagnostic is only reproducible while
 * all three stay the same.
 *
 * @public
 */
export function getEngineVersions(): EngineVersions {
  _versions ??= {
    core: versionAbove(fileURLToPath(import.meta.url), '@mermaid-lint/core'),
    mermaid: versionAbove(_require.resolve('mermaid'), 'mermaid'),
    merman: versionAbove(
      _require.resolve('@mermanjs/web-analysis/wasm'),
      '@mermanjs/web-analysis',
    ),
  };
  return _versions;
}
