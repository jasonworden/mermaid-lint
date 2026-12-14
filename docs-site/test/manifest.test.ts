import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EXCLUDED_SOURCES,
  GROUPS,
  PAGES,
  README_ALIASES,
  README_EXCLUDED,
} from '../src/content-sync/manifest.js';
import { DOCS_GROUPS } from '../src/content-sync/sync.js';
import { listH2 } from '../src/content-sync/transform.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string) => readFileSync(root + rel, 'utf8');

/** Repo-relative POSIX paths of every `.md` under `dir`. */
function markdownUnder(dir: string): string[] {
  return readdirSync(root + dir, { recursive: true })
    .map((p) => `${dir}/${String(p).replace(/\\/g, '/')}`)
    .filter((p) => p.endsWith('.md') && !p.startsWith('docs/superpowers/'));
}

const packageReadmes = readdirSync(`${root}packages`, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => `packages/${e.name}/README.md`)
  .filter((p) => existsSync(root + p));

describe('docs-site manifest', () => {
  it('lists every docs/**/*.md and packages/*/README.md as a page or an exclusion', () => {
    const listed = new Set([
      ...PAGES.map((p) => p.source),
      ...EXCLUDED_SOURCES,
    ]);
    const unlisted = [...markdownUnder('docs'), ...packageReadmes].filter(
      (p) => !listed.has(p),
    );
    expect(unlisted).toEqual([]);
  });

  it('accounts for every ## section of the root README', () => {
    const owners = new Map<string, number>();
    const claim = (h: string) => owners.set(h, (owners.get(h) ?? 0) + 1);
    for (const page of PAGES) {
      if (page.source === 'README.md')
        for (const s of page.sections ?? []) claim(s);
    }
    for (const h of Object.keys(README_ALIASES)) claim(h);
    for (const h of README_EXCLUDED) claim(h);
    const headings = listH2(read('README.md'));
    const unaccounted = headings.filter((h) => !owners.has(h));
    const listedTwice = [...owners].filter(([, n]) => n > 1).map(([h]) => h);
    expect(unaccounted).toEqual([]);
    expect(listedTwice).toEqual([]);
  });

  it('names only sources, sections and alias targets that exist', () => {
    const slugs = new Set(PAGES.map((p) => p.slug));
    const missing: string[] = [];
    for (const page of PAGES) {
      if (!existsSync(root + page.source)) {
        missing.push(`${page.slug}: ${page.source}`);
        continue;
      }
      const h2 = listH2(read(page.source));
      for (const s of page.sections ?? []) {
        if (!h2.includes(s)) missing.push(`${page.slug}: ## ${s}`);
      }
      expect(GROUPS).toContain(page.group);
    }
    for (const [heading, slug] of Object.entries(README_ALIASES)) {
      if (slug !== '' && !slugs.has(slug))
        missing.push(`alias ${heading}: ${slug}`);
    }
    for (const src of EXCLUDED_SOURCES) {
      if (!existsSync(root + src)) missing.push(`excluded: ${src}`);
    }
    const readmeH2 = listH2(read('README.md'));
    for (const h of [...Object.keys(README_ALIASES), ...README_EXCLUDED]) {
      if (!readmeH2.includes(h)) missing.push(`README ## ${h}`);
    }
    expect(missing).toEqual([]);
  });

  it('has unique slugs', () => {
    const slugs = PAGES.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('puts every Docs topic page under docs/ and no other page there', () => {
    const docsGroups: readonly string[] = DOCS_GROUPS;
    for (const page of PAGES) {
      expect(page.slug.startsWith('docs/'), page.slug).toBe(
        docsGroups.includes(page.group),
      );
    }
  });
});
