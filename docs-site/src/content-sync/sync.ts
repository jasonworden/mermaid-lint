import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { StarlightUserConfig } from '@astrojs/starlight/types';
import { GROUPS, PAGES, type PageEntry } from './manifest.js';
import { renderPage } from './transform.js';

const EDIT_BASE = 'https://github.com/jasonworden/mermaid-lint/edit/main';

export interface SyncOptions {
  /** Absolute path of the repo root. */
  repoRoot: string;
  /** Where generated pages go (the docs content collection). */
  outDir: string;
  /** Where referenced images are copied, as `<assetsDir>/<repoPath>`. */
  assetsDir: string;
  /** The pages to generate; defaults to the manifest. */
  pages?: PageEntry[];
}

/** A YAML scalar: plain when safe, otherwise a JSON (double-quoted) string. */
function yamlScalar(value: string): string {
  return /[:#]|^[\s\-?!&*>|%@`'"[\]{},]|\s$/.test(value)
    ? JSON.stringify(value)
    : value;
}

function frontmatter(page: PageEntry): string {
  return `---\ntitle: ${yamlScalar(page.title)}\neditUrl: ${EDIT_BASE}/${page.source}\n---\n`;
}

/** Every generated `.md` under `dir`, as absolute paths. */
function listMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listMarkdown(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}

/** Removes `dir`'s empty subdirectories (never `dir` itself). */
function pruneEmptyDirs(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    pruneEmptyDirs(path);
    if (readdirSync(path).length === 0) rmSync(path, { recursive: true });
  }
}

/**
 * Writes one `<outDir>/<slug>.md` per page and copies assets to
 * `<assetsDir>/<repoPath>`. Removes stale generated pages first; never touches
 * `index.mdx` (only `.md` files are generated). A page whose text did not
 * change is left alone, so the dev server does not reload for nothing.
 */
export function syncContent(opts: SyncOptions): {
  pages: number;
  assets: number;
} {
  const repoRoot = /[\\/]$/.test(opts.repoRoot)
    ? opts.repoRoot
    : `${opts.repoRoot}/`;
  const files = new Map<string, string>();
  const assets = new Set<string>();
  for (const page of opts.pages ?? PAGES) {
    const source = readFileSync(`${repoRoot}${page.source}`, 'utf8');
    const rendered = renderPage(source, page, repoRoot);
    for (const asset of rendered.assets) assets.add(asset);
    files.set(
      join(opts.outDir, `${page.slug}.md`),
      `${frontmatter(page)}${rendered.body}`,
    );
  }

  mkdirSync(opts.outDir, { recursive: true });
  for (const existing of listMarkdown(opts.outDir)) {
    if (!files.has(existing)) rmSync(existing);
  }
  pruneEmptyDirs(opts.outDir);
  for (const [path, text] of files) {
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }

  rmSync(opts.assetsDir, { recursive: true, force: true });
  for (const asset of assets) {
    const to = join(opts.assetsDir, asset);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(`${repoRoot}${asset}`, to);
  }
  return { pages: files.size, assets: assets.size };
}

/** One sidebar group per `GROUPS` entry that has pages, items in `PAGES` order. */
export function sidebar(): NonNullable<StarlightUserConfig['sidebar']> {
  return GROUPS.flatMap((group) => {
    const items = PAGES.filter((p) => p.group === group).map((p) => ({
      label: p.title,
      slug: p.slug,
    }));
    return items.length > 0 ? [{ label: group, items }] : [];
  });
}
