import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GROUPS, PAGES, type PageEntry } from '../src/content-sync/manifest.js';
import { sidebar, syncContent } from '../src/content-sync/sync.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
let tmp: string;
let outDir: string;
let assetsDir: string;
let result: { pages: number; assets: number };

const read = (slug: string) => readFileSync(join(outDir, `${slug}.md`), 'utf8');

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'docs-site-sync-'));
  outDir = join(tmp, 'docs');
  assetsDir = join(tmp, 'assets');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'stale.md'), 'old');
  mkdirSync(join(outDir, 'old-dir'));
  writeFileSync(join(outDir, 'old-dir', 'gone.md'), 'old');
  writeFileSync(join(outDir, 'index.mdx'), 'landing');
  result = syncContent({ repoRoot, outDir, assetsDir });
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('syncContent', () => {
  it('writes one file per manifest page with title and editUrl frontmatter', () => {
    expect(result.pages).toBe(PAGES.length);
    expect(read('integrations/remark')).toMatch(
      /^---\ntitle: remark\neditUrl: https:\/\/github\.com\/jasonworden\/mermaid-lint\/edit\/main\/packages\/remark\/README\.md\n---\n/,
    );
  });

  it('copies referenced images under the repo path', () => {
    const repo = join(tmp, 'repo');
    mkdirSync(join(repo, 'docs', 'img'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'img', 'a.png'), 'png');
    writeFileSync(
      join(repo, 'docs', 'x.md'),
      '# X\n\nSee:\n\n![a](img/a.png)\n',
    );
    const out = join(tmp, 'fixture-docs');
    const assets = join(tmp, 'fixture-assets');
    const page: PageEntry = {
      source: 'docs/x.md',
      slug: 'x',
      title: 'X',
      group: 'Start',
    };
    expect(
      syncContent({
        repoRoot: repo,
        outDir: out,
        assetsDir: assets,
        pages: [page],
      }),
    ).toEqual({ pages: 1, assets: 1 });
    expect(readFileSync(join(assets, 'docs/img/a.png'), 'utf8')).toBe('png');
    expect(readFileSync(join(out, 'x.md'), 'utf8')).toContain(
      '![a](/repo-assets/docs/img/a.png)',
    );
  });

  it('removes stale generated pages but keeps index.mdx', () => {
    expect(existsSync(join(outDir, 'stale.md'))).toBe(false);
    expect(existsSync(join(outDir, 'old-dir'))).toBe(false);
    expect(readFileSync(join(outDir, 'index.mdx'), 'utf8')).toBe('landing');
  });
});

describe('sidebar', () => {
  it('has one group per GROUPS entry that has pages, in GROUPS order, with every page once', () => {
    const groups = sidebar() as {
      label: string;
      items: { label: string; slug: string }[];
    }[];
    const used = GROUPS.filter((g) => PAGES.some((p) => p.group === g));
    expect(groups.map((g) => g.label)).toEqual([...used]);
    for (const g of groups) {
      expect(g.items).toEqual(
        PAGES.filter((p) => p.group === g.label).map((p) => ({
          label: p.title,
          slug: p.slug,
        })),
      );
    }
    expect(groups.flatMap((g) => g.items).length).toBe(PAGES.length);
  });
});
