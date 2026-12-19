import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');

/** Every TypeScript source file under `dir`, tests and builds left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (['node_modules', 'dist', 'test'].includes(name)) return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.m?ts$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Each name another package imports from core, with the packages that do. */
function importedFromCore(): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  for (const pkg of readdirSync(join(repoRoot, 'packages'))) {
    if (pkg === 'core') continue;
    for (const file of sources(join(repoRoot, 'packages', pkg))) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(
        /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@mermaid-lint\/core(?:\/browser)?'/g,
      )) {
        for (const spec of m[1].split(',')) {
          const name = spec
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)[0];
          if (name) used.set(name, (used.get(name) ?? new Set()).add(pkg));
        }
      }
    }
  }
  return used;
}

describe("core's public API", () => {
  it('tags nothing another package imports from core @internal', () => {
    // The docs site's API reference leaves out `@internal` symbols
    // (`excludeInternal`), so one an integration needs would be missing there.
    const coreFiles = sources(join(repoRoot, 'packages/core/src')).map(
      (file) => [file, readFileSync(file, 'utf8')] as const,
    );
    const internal: string[] = [];
    for (const [name, pkgs] of importedFromCore()) {
      const declaration = new RegExp(
        `(/\\*\\*(?:(?!\\*/)[\\s\\S])*\\*/)\\s*export (?:declare )?(?:async )?(?:function|const|class|interface|type|enum) ${name}\\b`,
      );
      for (const [file, text] of coreFiles) {
        const doc = declaration.exec(text)?.[1];
        if (doc?.includes('@internal')) {
          internal.push(
            `${name} (${relative(repoRoot, file)}; used by ${[...pkgs].sort().join(', ')})`,
          );
        }
      }
    }
    expect(internal).toEqual([]);
  });
});
