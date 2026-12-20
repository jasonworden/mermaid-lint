import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { StarlightUserConfig } from '@astrojs/starlight/types';
import { RULE_GROUPS } from '@mermaid-lint/core';
import { type Group, PAGES, type PageEntry } from './manifest.js';
import type { GeneratedPage } from './rule-pages.js';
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
  /** Pages with no Markdown source in the repo, such as one per rule. */
  generated?: GeneratedPage[];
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

function generatedFrontmatter(page: GeneratedPage): string {
  return `---\ntitle: ${yamlScalar(page.title)}\ndescription: ${yamlScalar(page.description)}\neditUrl: ${EDIT_BASE}/${page.source}\n---\n`;
}

/** Name of the record of what the last sync wrote, inside `outDir`. */
const RECORD = '.generated.json';

interface SyncRecord {
  /** Paths of written pages, relative to `outDir`, POSIX separators. */
  files: string[];
  /** Directories the sync created, relative to `outDir`. */
  dirs: string[];
}

/**
 * A recorded path is trusted only if it is a relative POSIX path that stays
 * inside `outDir` and is not a file the sync never writes (`index.mdx`, the
 * record). The record is a plain file anyone can edit, so anything else is
 * ignored rather than deleted.
 */
function safeEntry(outDir: string, entry: unknown): entry is string {
  if (typeof entry !== 'string' || entry === '' || entry.includes('\\')) {
    return false;
  }
  if (entry.startsWith('/') || /^[a-z]:/i.test(entry)) return false;
  const segments = entry.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return false;
  if (entry === 'index.mdx' || entry === RECORD) return false;
  const inside = relative(outDir, join(outDir, entry));
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
}

function readRecord(outDir: string): SyncRecord {
  try {
    const parsed = JSON.parse(readFileSync(join(outDir, RECORD), 'utf8'));
    const list = (value: unknown) =>
      Array.isArray(value) ? value.filter((e) => safeEntry(outDir, e)) : [];
    return {
      files: list(parsed?.files).filter((f: string) => f.endsWith('.md')),
      dirs: list(parsed?.dirs),
    };
  } catch {
    return { files: [], dirs: [] };
  }
}

/**
 * Writes one `<outDir>/<slug>.md` per page (manifest and generated) and copies assets to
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
  for (const page of opts.generated ?? []) {
    const path = join(opts.outDir, `${page.slug}.md`);
    if (files.has(path)) {
      throw new Error(`two pages share the slug "${page.slug}"`);
    }
    files.set(path, `${generatedFrontmatter(page)}${page.body}`);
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

type SidebarItem = Extract<
  NonNullable<StarlightUserConfig['sidebar']>[number],
  object
>;

/** One `GROUPS` entry as a sidebar group of its pages, in `PAGES` order. */
function pageGroup(group: Group): SidebarItem[] {
  const items = pageLinks(group);
  return items.length > 0 ? [{ label: group, items }] : [];
}

function pageLinks(group: Group): SidebarItem[] {
  return PAGES.filter((p) => p.group === group).map((p) => ({
    label: p.title,
    slug: p.slug,
    // A prerelease feature's page says so with a badge, not in its title.
    ...(p.badge
      ? { badge: { text: p.badge, variant: 'caution' as const } }
      : {}),
  }));
}

/** A topic of starlight-sidebar-topics: a section of the site with a sidebar of its own. */
export interface SidebarTopic {
  /** Lets `astro.config.ts` assign pages that are in no sidebar to the topic. */
  id: string;
  label: string;
  /** One of Starlight's built-in icon names. */
  icon: string;
  /** The page the topic opens on. */
  link: string;
  items: SidebarItem[];
}

/** The `GROUPS` entries in the Docs topic, in sidebar order. */
export const DOCS_GROUPS = [
  'Start',
  'CLI',
  'Integrations',
  'Concepts',
  'Project',
] as const satisfies readonly Group[];

/**
 * The site's three sections, each with its own sidebar, so a reader in one
 * sees all of it and nothing else:
 *
 * - **Docs**: one group per `DOCS_GROUPS` entry that has pages.
 * - **Rules**: the rules index, then each group of core's `RULE_GROUPS`:
 *   its own page, then every rule page in it.
 * - **Core API**: the `@mermaid-lint/core` overview, then `apiItems` (the
 *   starlight-typedoc group). The label is short; the first sidebar entry and
 *   every reference page's header name the package in full.
 */
export function sidebarTopics(apiItems: SidebarItem[] = []): SidebarTopic[] {
  return [
    {
      id: 'docs',
      label: 'Docs',
      icon: 'open-book',
      link: '/docs/getting-started/',
      items: DOCS_GROUPS.flatMap(pageGroup),
    },
    {
      id: 'rules',
      label: 'Rules',
      icon: 'approve-check-circle',
      link: '/rules/',
      items: [
        ...pageLinks('Rules'),
        ...RULE_GROUPS.map((group) => ({
          label: group.title,
          items: [
            { label: 'Overview', slug: `rules/${group.id}` },
            ...group.ruleIds.map((ruleId) => ({
              label: ruleId,
              slug: `rules/${ruleId}`,
            })),
          ],
        })),
      ],
    },
    {
      id: 'api',
      label: 'Core API',
      icon: 'seti:typescript',
      link: '/api/',
      items: [...pageLinks('API'), ...apiItems],
    },
  ];
}
