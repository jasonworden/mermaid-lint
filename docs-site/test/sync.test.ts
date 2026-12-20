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
import { RULE_GROUPS } from '@mermaid-lint/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAGES, type PageEntry } from '../src/content-sync/manifest.js';
import {
  DOCS_GROUPS,
  sidebarTopics,
  syncContent,
} from '../src/content-sync/sync.js';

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
  mkdirSync(join(outDir, 'api'));
  writeFileSync(join(outDir, 'api', 'x.md'), 'typedoc');
  result = syncContent({ repoRoot, outDir, assetsDir });
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('syncContent', () => {
  it('writes one file per manifest page with title and editUrl frontmatter', () => {
    expect(result.pages).toBe(PAGES.length);
    expect(read('docs/integrations/remark')).toMatch(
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

  it('keeps index.mdx and hand-written files, including under api/', () => {
    expect(readFileSync(join(outDir, 'index.mdx'), 'utf8')).toBe('landing');
    expect(readFileSync(join(outDir, 'stale.md'), 'utf8')).toBe('old');
    expect(readFileSync(join(outDir, 'old-dir', 'gone.md'), 'utf8')).toBe(
      'old',
    );
    expect(readFileSync(join(outDir, 'api', 'x.md'), 'utf8')).toBe('typedoc');
  });

  it('removes a page it wrote earlier once its manifest entry is gone', () => {
    const repo = join(tmp, 'repo2');
    mkdirSync(join(repo, 'docs'), { recursive: true });
    for (const n of ['a', 'b']) {
      writeFileSync(join(repo, 'docs', `${n}.md`), `# ${n}\n\nbody ${n}\n`);
    }
    const out = join(tmp, 'two-run-docs');
    mkdirSync(join(out, 'api'), { recursive: true });
    writeFileSync(join(out, 'api', 'keep.md'), 'typedoc');
    writeFileSync(join(out, 'hand.md'), 'hand');
    const entry = (n: string, slug: string): PageEntry => ({
      source: `docs/${n}.md`,
      slug,
      title: n,
      group: 'Start',
    });
    const run = (pages: PageEntry[]) =>
      syncContent({
        repoRoot: repo,
        outDir: out,
        assetsDir: join(tmp, 'two-run-assets'),
        pages,
      });
    run([entry('a', 'a'), entry('b', 'sub/b')]);
    expect(existsSync(join(out, 'sub', 'b.md'))).toBe(true);
    run([entry('a', 'a')]);
    expect(existsSync(join(out, 'sub', 'b.md'))).toBe(false);
    expect(existsSync(join(out, 'sub'))).toBe(false);
    expect(existsSync(join(out, 'a.md'))).toBe(true);
    expect(readFileSync(join(out, 'hand.md'), 'utf8')).toBe('hand');
    expect(existsSync(join(out, 'api', 'keep.md'))).toBe(true);
  });

  it('quotes titles YAML would read as a boolean or number', () => {
    const repo = join(tmp, 'repo3');
    mkdirSync(join(repo, 'docs'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'y.md'), '# Y\n\nbody\n');
    const out = join(tmp, 'yaml-docs');
    syncContent({
      repoRoot: repo,
      outDir: out,
      assetsDir: join(tmp, 'yaml-assets'),
      pages: [{ source: 'docs/y.md', slug: 'y', title: 'Yes', group: 'Start' }],
    });
    expect(readFileSync(join(out, 'y.md'), 'utf8')).toMatch(
      /^---\ntitle: "Yes"\n/,
    );
  });
});

describe('syncContent record', () => {
  const entry: PageEntry = {
    source: 'docs/r.md',
    slug: 'r',
    title: 'R',
    group: 'Start',
  };
  /** Seeds `<case>/docs/.generated.json` by hand, then runs a sync. */
  const seeded = (name: string, record: string) => {
    const repo = join(tmp, `${name}-repo`);
    mkdirSync(join(repo, 'docs'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'r.md'), '# R\n\nbody\n');
    const root = join(tmp, name);
    const out = join(root, 'docs');
    mkdirSync(join(out, 'api'), { recursive: true });
    writeFileSync(join(out, '.generated.json'), record);
    writeFileSync(join(out, 'index.mdx'), 'landing');
    writeFileSync(join(out, 'api', 'x.md'), 'typedoc');
    writeFileSync(join(root, 'outside.md'), 'outside');
    mkdirSync(join(root, 'x'));
    const run = () =>
      syncContent({
        repoRoot: repo,
        outDir: out,
        assetsDir: join(root, 'assets'),
        pages: [entry],
      });
    return { root, out, run };
  };

  it('ignores a file entry that escapes outDir', () => {
    const { root, run } = seeded(
      'escape-file',
      JSON.stringify({ files: ['../outside.md'], dirs: [] }),
    );
    run();
    expect(readFileSync(join(root, 'outside.md'), 'utf8')).toBe('outside');
  });

  it('ignores entries naming index.mdx or a file it never wrote', () => {
    const { out, run } = seeded(
      'protected',
      JSON.stringify({ files: ['index.mdx', 'api/x'], dirs: [] }),
    );
    run();
    expect(readFileSync(join(out, 'index.mdx'), 'utf8')).toBe('landing');
  });

  it('ignores directory entries that point outside outDir', () => {
    const { root, run } = seeded(
      'escape-dir',
      JSON.stringify({ files: [], dirs: ['..', '../x', '/'] }),
    );
    run();
    expect(existsSync(join(root, 'x'))).toBe(true);
    expect(existsSync(join(root, 'outside.md'))).toBe(true);
  });

  it('survives non-string entries and invalid JSON', () => {
    for (const [name, record] of [
      ['bad-types', JSON.stringify({ files: [1, null, {}], dirs: [1, null] })],
      ['bad-shape', JSON.stringify([1, 2])],
      ['bad-json', '{not json'],
    ] as const) {
      const { out, run } = seeded(name, record);
      expect(run().pages).toBe(1);
      expect(existsSync(join(out, 'r.md'))).toBe(true);
      expect(existsSync(join(out, 'api', 'x.md'))).toBe(true);
    }
  });
});

describe('sidebarTopics', () => {
  type Group = { label: string; items: { label: string; slug: string }[] };
  const topic = (
    id: string,
    extra: { label: string; items: never[] }[] = [],
  ) => {
    const found = sidebarTopics(extra).find((t) => t.id === id);
    if (!found) throw new Error(`no topic "${id}"`);
    return found;
  };

  it('splits the site into Docs, Rules and the core API, each with a landing page', () => {
    expect(
      sidebarTopics().map(({ id, label, link }) => ({ id, label, link })),
    ).toEqual([
      { id: 'docs', label: 'Docs', link: '/docs/getting-started/' },
      { id: 'rules', label: 'Rules', link: '/rules/' },
      { id: 'api', label: 'Core API', link: '/api/' },
    ]);
  });

  it('gives Docs one group per docs GROUPS entry that has pages, in order', () => {
    const groups = topic('docs').items as Group[];
    const used = DOCS_GROUPS.filter((g) => PAGES.some((p) => p.group === g));
    expect(groups.map((g) => g.label)).toEqual([...used]);
    for (const g of groups) {
      expect(g.items).toEqual(
        PAGES.filter((p) => p.group === g.label).map((p) => ({
          label: p.title,
          slug: p.slug,
          ...(p.badge ? { badge: { text: p.badge, variant: 'caution' } } : {}),
        })),
      );
    }
  });

  it('marks the prerelease pages with a Beta badge, not in their titles', () => {
    for (const slug of ['docs/integrations/eslint']) {
      const page = PAGES.find((p) => p.slug === slug);
      expect(page?.badge, slug).toBe('Beta');
      expect(page?.title, slug).not.toMatch(/beta/i);
    }
    // mermaid 13 is the default, no longer a prerelease feature.
    expect(
      PAGES.find((p) => p.slug === 'docs/configuration/mermaid-13')?.badge,
    ).toBeUndefined();
  });

  it("gives Rules the index, then each group's page and its rule pages", () => {
    expect(topic('rules').items).toEqual([
      ...PAGES.filter((p) => p.group === 'Rules').map((p) => ({
        label: p.title,
        slug: p.slug,
      })),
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
    ]);
  });

  it('gives the API topic its pages, then the extra reference items', () => {
    const extra = { label: 'Reference', items: [] };
    const items = topic('api', [extra]).items;
    expect(items.at(-1)).toBe(extra);
    expect(items.length).toBe(
      PAGES.filter((p) => p.group === 'API').length + 1,
    );
  });

  it('puts every manifest page in exactly one topic', () => {
    const slugs = (items: object[]): string[] =>
      items.flatMap((item) =>
        'slug' in item
          ? [String(item.slug)]
          : 'items' in item
            ? slugs(item.items as object[])
            : [],
      );
    const all = sidebarTopics().flatMap((t) => slugs(t.items));
    for (const page of PAGES) {
      expect(
        all.filter((slug) => slug === page.slug),
        page.slug,
      ).toHaveLength(1);
    }
  });
});
