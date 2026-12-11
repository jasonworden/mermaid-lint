import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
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

/** Plain scalars YAML would read as a boolean, null or number. */
const YAML_NON_STRING =
  /^(?:true|false|yes|no|on|off|y|n|null|~|[-+]?(?:\d[\d_]*\.?\d*|\.\d+)(?:e[-+]?\d+)?|0x[\da-f]+|0o[0-7]+|\.inf|\.nan)$/i;

/** A YAML scalar: plain when plainly safe, otherwise a JSON (double-quoted) string. */
function yamlScalar(value: string): string {
  const risky =
    /[:#]|^[\s\-?!&*>|%@`'"[\]{},]|\s$/.test(value) ||
    YAML_NON_STRING.test(value);
  return risky ? JSON.stringify(value) : value;
}

function frontmatter(page: PageEntry): string {
  return `---\ntitle: ${yamlScalar(page.title)}\neditUrl: ${EDIT_BASE}/${page.source}\n---\n`;
}

/** Name of the record of what the last sync wrote, inside `outDir`. */
const RECORD = '.generated.json';

interface SyncRecord {
  /** Paths of written pages, relative to `outDir`, POSIX separators. */
  files: string[];
  /** Directories the sync created, relative to `outDir`. */
  dirs: string[];
}

function readRecord(outDir: string): SyncRecord {
  try {
    const parsed = JSON.parse(readFileSync(join(outDir, RECORD), 'utf8'));
    return {
      files: Array.isArray(parsed.files) ? parsed.files : [],
      dirs: Array.isArray(parsed.dirs) ? parsed.dirs : [],
    };
  } catch {
    return { files: [], dirs: [] };
  }
}

/**
 * Writes one `<outDir>/<slug>.md` per page and copies assets to
 * `<assetsDir>/<repoPath>`. Deletes only files it wrote itself: the paths of
 * the previous run are kept in `<outDir>/.generated.json`, and exactly those no
 * longer generated are removed (with directories it created, once empty).
 * Anything else in `outDir`, such as `index.mdx`, is never touched. A page
 * whose text did not change is left alone, so the dev server does not reload
 * for nothing.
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
  const previous = readRecord(opts.outDir);
  const rel = (path: string) =>
    relative(opts.outDir, path).replaceAll('\\', '/');
  const current = new Set([...files.keys()].map(rel));
  for (const old of previous.files) {
    if (!current.has(old)) rmSync(join(opts.outDir, old), { force: true });
  }
  const dirs = new Set(previous.dirs);
  for (const [path, text] of files) {
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
    for (
      let dir = dirname(path);
      dir !== opts.outDir && !existsSync(dir);
      dir = dirname(dir)
    ) {
      dirs.add(rel(dir));
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  // Deepest first; only directories we created, and only once empty.
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
    const full = join(opts.outDir, dir);
    if (existsSync(full) && readdirSync(full).length === 0) {
      rmSync(full, { recursive: true });
      dirs.delete(dir);
    } else if (!existsSync(full)) dirs.delete(dir);
  }
  const record: SyncRecord = {
    files: [...current].sort(),
    dirs: [...dirs].sort(),
  };
  writeFileSync(join(opts.outDir, RECORD), `${JSON.stringify(record)}\n`);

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
