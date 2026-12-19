import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUNDLED,
  type MermaidSource,
  mermaidVersion,
} from './mermaid-source.js';
import type { MermaidMajor } from './rules.js';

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
  /** The `mermaid` that gives the verdict: the bundled copy, or the project's. */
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

/** One entry per source: `'bundled'`, or a project source's `baseDir`. */
const _versions = new Map<string, EngineVersions>();

/**
 * The installed versions of core, mermaid, and merman, resolved from where
 * core itself loads them — so a caller in another package sees the copies
 * core runs, not whatever its own `node_modules` holds. With a project
 * `source`, `mermaid` is that project's version instead; nothing is imported
 * to learn it.
 *
 * For keying caches of lint results: a diagnostic is only reproducible while
 * all three stay the same.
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
      merman: versionAbove(
        _require.resolve('@mermanjs/web-analysis/wasm'),
        '@mermanjs/web-analysis',
      ),
    };
    _versions.set(key, versions);
  }
  return versions;
}

/**
 * The major of the `mermaid` `source` validates with: 12 for a project's
 * mermaid 12, else 13. For the rule-backed fixes (`fixText`'s `major`), which
 * follow the rules of the major that lints the diagram. A project source that
 * does not resolve gives 13: the lint reports that error itself, and a fix
 * then applies only what mermaid 13's rules report.
 *
 * @param source - Which `mermaid`. Defaults to the bundled copy.
 * @public
 */
export function mermaidMajorOf(source: MermaidSource = BUNDLED): MermaidMajor {
  try {
    return mermaidVersion(source).startsWith('12.') ? 12 : 13;
  } catch {
    return 13;
  }
}
