import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLED,
  type MermaidSource,
  mermaidVersion,
} from './mermaid-source.js';
import type { MermaidMajor } from './rules.js';

/**
 * Versions of the code that decides what a diagram's diagnostics are: this
 * package and the mermaid it validates with.
 *
 * @public
 */
export interface EngineVersions {
  /** `@mermaid-lint/core`. */
  core: string;
  /** The `mermaid` that gives the verdict: the bundled copy, or the project's. */
  mermaid: string;
}

/**
 * Walk up from `start` to the `package.json` whose `name` is `name`, and return
 * its `version`.
 *
 * A package need not export its `package.json`, so this starts from an entry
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

/** One entry per source: `'bundled'`, or a project source's `baseDir`. */
const _versions = new Map<string, EngineVersions>();

/**
 * The installed versions of core and mermaid, resolved from where
 * core itself loads them — so a caller in another package sees the copies
 * core runs, not whatever its own `node_modules` holds. With a project
 * `source`, `mermaid` is that project's version instead; nothing is imported
 * to learn it.
 *
 * For keying caches of lint results: a diagnostic is only reproducible while
 * both stay the same.
 *
 * Each source's versions are read once and cached for the life of the
 * process, as `loadMermaid` caches the module it imports: a long-lived
 * process (the MCP server, the VS Code extension) keeps reporting the project
 * version it first read, even after that project's `mermaid` is upgraded,
 * until it restarts.
 *
 * @param source - Which `mermaid` to report. Defaults to the bundled copy.
 * @throws `MermaidSourceError` if a project `source` does not resolve or is
 *   the wrong major.
 * @public
 */
export function getEngineVersions(
  source: MermaidSource = BUNDLED,
): EngineVersions {
  const key = source.from === 'bundled' ? 'bundled' : source.baseDir;
  let versions = _versions.get(key);
  if (!versions) {
    versions = {
      core: versionAbove(fileURLToPath(import.meta.url), '@mermaid-lint/core'),
      mermaid: mermaidVersion(source),
    };
    _versions.set(key, versions);
  }
  return versions;
}

/**
 * The major of the `mermaid` `source` validates with, for the rule-backed
 * fixes (`fixText`'s `major`). Always 13: a project on any other major is
 * refused when it is loaded, and the lint reports that error itself.
 *
 * @param _source - Which `mermaid`. Defaults to the bundled copy.
 * @public
 */
export function mermaidMajorOf(_source: MermaidSource = BUNDLED): MermaidMajor {
  return 13;
}
