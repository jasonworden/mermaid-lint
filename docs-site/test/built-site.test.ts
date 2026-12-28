import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_RULE_IDS, RULE_GROUPS } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import { isExternal } from '../src/rehype-external-links';
import { SIDEBAR_CURRENT_SCRIPT } from '../src/sidebar-current';

// Checks of the built site in dist/. They need `pnpm docs-site:build` and
// skip on a checkout that has not built it; CI's quality job runs them right
// after its build.
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const built = existsSync(dist);
const siteHost = 'mermaidlint.com';
/** Markdown files at the root that are not a page's Markdown version. */
const agentFiles = ['AGENTS.md', 'skill.md'];

function htmlFiles(): string[] {
  return readdirSync(dist, { recursive: true })
    .map(String)
    .filter((p) => p.endsWith('.html'))
    .map((p) => join(dist, p));
}

/** The value of `name` in one opening tag, or undefined. */
function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(
    `\\s${name}=(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i',
  ).exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

describe('core API reference', () => {
  it.skipIf(!built)(
    'publishes core functions under /api/ and nothing reserved at the root',
    () => {
      const page = join(
        dist,
        'api',
        'functions',
        'checksemantics',
        'index.html',
      );
      expect(existsSync(page)).toBe(true);
      expect(readFileSync(page, 'utf8')).toContain('checkSemantics');
      const overview = join(dist, 'api', 'index.html');
      expect(existsSync(overview)).toBe(true);
      expect(readFileSync(overview, 'utf8')).toContain('@mermaid-lint/core');
      expect(existsSync(join(dist, 'functions'))).toBe(false);
      expect(existsSync(join(dist, '_worker.js'))).toBe(false);
    },
  );
});

describe('rule pages', () => {
  it.skipIf(!built)(
    'publishes a page per rule, which the rules index links to',
    () => {
      const index = readFileSync(join(dist, 'rules', 'index.html'), 'utf8');
      for (const ruleId of ALL_RULE_IDS) {
        const file = join(dist, 'rules', ruleId, 'index.html');
        expect(existsSync(file), ruleId).toBe(true);
        const html = readFileSync(file, 'utf8');
        // The linter's own output for the incorrect example.
        // `includes`, not `toContain`: a failure must not print the page.
        // `mermaid-warnings` reports under the code's own id.
        const shown =
          ruleId === 'mermaid-warnings'
            ? ': mermaid/STYLE_UNKNOWN_NODE: '
            : `: ${ruleId}: `;
        expect(html.includes(shown), `${ruleId} output`).toBe(true);
        expect(
          index.includes(`href="/rules/${ruleId}/"`),
          `${ruleId} index link`,
        ).toBe(true);
      }
    },
  );

  it.skipIf(!built)(
    'publishes a page per rule group, linked from the index, its rule pages and Diagram types',
    () => {
      const read = (...path: string[]) =>
        readFileSync(join(dist, ...path, 'index.html'), 'utf8');
      const index = read('rules');
      const types = read('docs', 'diagram-types');
      for (const group of RULE_GROUPS) {
        const href = `href="/rules/${group.id}/"`;
        expect(existsSync(join(dist, 'rules', group.id, 'index.html'))).toBe(
          true,
        );
        const page = read('rules', group.id);
        for (const ruleId of group.ruleIds) {
          expect(page.includes(`href="/rules/${ruleId}/"`), ruleId).toBe(true);
          expect(read('rules', ruleId).includes(href), ruleId).toBe(true);
        }
        expect(index.includes(href), `${group.id} index link`).toBe(true);
        // A diagram type's page opens with its keyword table; that type's
        // row in Diagram types links back.
        if (page.includes('>Keyword</th>')) {
          expect(types.includes(href), `${group.id} types link`).toBe(true);
        }
      }
    },
  );

  it.skipIf(!built)('renders both examples of a rule as diagrams', () => {
    const html = readFileSync(
      join(dist, 'rules', 'duplicate-ids', 'index.html'),
      'utf8',
    );
    expect(html.match(/<pre class="mermaid"/g)).toHaveLength(2);
  });
});

describe('sidebar', () => {
  it.skipIf(!built)(
    'opens to a rule page and carries the script that scrolls to it',
    () => {
      const html = readFileSync(
        join(dist, 'rules', 'xychart-missing-x-axis', 'index.html'),
        'utf8',
      );
      // Starlight opens the groups that hold the current page...
      expect(
        /<a href="\/rules\/xychart-missing-x-axis\/" aria-current="page"/.test(
          html,
        ),
      ).toBe(true);
      // ...in the Rules topic's own sidebar, which has no docs or API pages...
      expect(html.includes('href="/rules/duplicate-ids/"')).toBe(true);
      expect(html.includes('href="/docs/cli/json-output/"')).toBe(false);
      expect(html.includes('href="/api/functions/lintdocument/"')).toBe(false);
      // ...and sidebar-current.ts scrolls the sidebar to its link.
      expect(html.includes(SIDEBAR_CURRENT_SCRIPT)).toBe(true);
    },
  );
});

describe('topics', () => {
  it.skipIf(!built)(
    'names the core package on a generated API reference page',
    () => {
      const html = readFileSync(
        join(dist, 'api', 'type-aliases', 'directivekind', 'index.html'),
        'utf8',
      );
      // The current topic is the API one.
      expect(
        html.includes(
          '<a href="/api/" class="starlight-sidebar-topics-current"',
        ),
      ).toBe(true);
      expect(html.includes('>Core API<')).toBe(true);
      // The page itself names the package and how to import the symbol.
      expect(html.includes('class="api-eyebrow')).toBe(true);
      expect(
        html.includes(
          'import type { DirectiveKind } from &#39;@mermaid-lint/core&#39;;',
        ),
      ).toBe(true);
      // The docs sidebar is not on an API page.
      expect(html.includes('href="/docs/cli/json-output/"')).toBe(false);
    },
  );
});

describe('links', () => {
  // Content links get this from rehype-external-links.ts; links Starlight
  // renders outside the content get it from the component overrides. A new
  // component that renders an external link must set both attributes.
  it.skipIf(!built)(
    'every external link opens in a new tab with noopener, and no internal one does',
    () => {
      const wrong: string[] = [];
      let external = 0;
      for (const file of htmlFiles()) {
        const html = readFileSync(file, 'utf8');
        for (const [tag] of html.matchAll(/<a\s[^>]*>/gi)) {
          const href = attr(tag, 'href');
          if (href === undefined) continue;
          const target = attr(tag, 'target');
          const rel = (attr(tag, 'rel') ?? '').split(/\s+/);
          const where = `${file.slice(dist.length)}: ${href}`;
          if (isExternal(href, siteHost)) {
            external++;
            if (target !== '_blank' || !rel.includes('noopener')) {
              wrong.push(where);
            }
          } else if (target === '_blank') {
            wrong.push(`${where} (internal link opens a new tab)`);
          }
        }
      }
      expect(external).toBeGreaterThan(0);
      expect([...new Set(wrong)]).toEqual([]);
    },
  );
});

describe('home page', () => {
  // Starlight's default is "<title> | <site title>", which on this page is
  // the name twice; index.mdx sets its own in `head`.
  it.skipIf(!built)('has a title of its own, not the name twice', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const titles = html.match(/<title>[^<]*<\/title>/g);
    expect(titles).toEqual([
      '<title>mermaid-lint: Validate Mermaid diagrams in Markdown</title>',
    ]);
  });

  // PostCards reads its posts from a list, and its heading from a slot.
  it.skipIf(!built)('ends with four posts, each with its banner', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    expect(html).toContain('id="further-reading"');
    const list = /<ul class="posts[\s\S]*?<\/ul>/.exec(html)?.[0] ?? '';
    const posts = list.match(/<li[\s\S]*?<\/li>/g) ?? [];
    expect(posts).toHaveLength(4);
    for (const post of posts) {
      expect(post).toContain('href="https://jasonworden.com/blog/');
      const src = /<img src="([^"]+)"/.exec(post)?.[1] ?? '';
      if (!src.startsWith('data:'))
        expect(existsSync(join(dist, src)), src).toBe(true);
    }
  });

  // Starlight does not check an icon's name: an unknown one renders an empty
  // box. Each card's icon has to draw something.
  it.skipIf(!built)('draws an icon in every card', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const cards = html.match(/<article class="card[\s\S]*?<\/article>/g) ?? [];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      const icon = /<svg class="icon"[^>]*>([\s\S]*?)<\/svg>/.exec(card);
      expect(icon?.[1], card.slice(0, 200)).toMatch(/<(path|g|circle|rect)\b/);
    }
  });

  // The PageFrame override adds it on every page.
  describe("the home page's footer", () => {
    const page = (...path: string[]) =>
      readFileSync(join(dist, ...path, 'index.html'), 'utf8');
    const footerOf = (html: string) =>
      html.match(/<footer class="site-footer[\s\S]*?<\/footer>/)?.[0] ?? '';
    const hrefs = (html: string) =>
      [...html.matchAll(/<a [^>]*?href="([^"]+)"/g)].map((m) => m[1]);

    it.skipIf(!built)(
      'says what mermaid-lint is: its maker, Mermaid and merfolk-js, each linked',
      () => {
        const footer = footerOf(page());
        const tree =
          footer.match(
            /<ul aria-labelledby="footer-about"[\s\S]*?<\/ul>/,
          )?.[0] ?? '';
        expect(footer).toMatch(
          /<p class="footer-root" id="footer-about"[^>]*>\s*mermaid-lint is\s*<\/p>/,
        );
        expect(hrefs(tree)).toEqual([
          'https://jasonworden.com/',
          'https://mermaid.js.org/',
          'https://merfolk.jasonworden.com/',
        ]);
        expect(tree).toMatch(/made by<\/span>\s*<span[^>]*>Jason Worden</);
        // Mermaid's mark is beside its name in text, so a screen reader skips it.
        expect(tree).toMatch(
          /built on<\/span>\s*<span[^>]*>\s*<svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>\s*mermaid\.js\s*</,
        );
        expect(tree).toMatch(/<svg[^>]*role="img"[^>]*aria-label="merfolk-js"/);
      },
    );

    it.skipIf(!built)(
      'links the home page, the topics and the playground',
      () => {
        const nav =
          footerOf(page()).match(
            /<nav aria-label="Site"[\s\S]*?<\/nav>/,
          )?.[0] ?? '';
        expect(hrefs(nav)).toEqual([
          '/',
          '/docs/getting-started/',
          '/rules/',
          '/api/',
          '/playground/',
        ]);
      },
    );

    it.skipIf(!built)(
      'has the licence note, npm, GitHub, the bug form and the credit',
      () => {
        const footer = footerOf(page());
        expect(footer).toContain('mermaid-lint is MIT licensed.');
        expect(footer).toContain(
          'It is not affiliated with Mermaid or Mermaid Chart.',
        );
        const links =
          footer.match(/<ul class="footer-last"[\s\S]*?<\/ul>/)?.[0] ?? '';
        expect(hrefs(links)).toEqual([
          'https://www.npmjs.com/package/@mermaid-lint/cli',
          'https://github.com/jasonworden/mermaid-lint',
          'https://github.com/jasonworden/mermaid-lint/issues/new?template=bug_report.yml',
        ]);
        expect(links).toMatch(/<\/svg>\s*npm\s*<\/a>/);
        expect(links).toMatch(/<\/svg>\s*GitHub\s*<\/a>/);
        expect(links).toMatch(/<\/svg>\s*Report an issue\s*<\/a>/);
        expect(footer).toMatch(
          /Site built with\s*<a href="https:\/\/starlight\.astro\.build" target="_blank" rel="noopener"[^>]*>Starlight<\/a>\s*and\s*<a href="https:\/\/merfolk-astro\.jasonworden\.com" target="_blank" rel="noopener"[^>]*>astro-mermaid-kit<\/a>\s*\.\s*See the site’s <a href="\/style-guide\/"[^>]*>style guide<\/a>\./,
        );
      },
    );

    it.skipIf(!built)(
      'draws one wave and eight shapes, hidden from readers',
      () => {
        const footer = footerOf(page());
        expect(footer.match(/id="footer-wave"/g)).toHaveLength(1);
        expect(footer.match(/class="bubble bubble-/g)).toHaveLength(8);
        expect(footer).toMatch(
          /<div class="bubbles" aria-hidden="true" data-play-once[^>]*>/,
        );
        expect(footer).toMatch(
          /<div class="wave" aria-hidden="true" data-play-once[^>]*>/,
        );
      },
    );

    it.skipIf(!built)('is there once, outside main', () => {
      const html = page();
      expect(html.match(/<footer class="site-footer/g)).toHaveLength(1);
      expect(html.indexOf('<footer class="site-footer')).toBeGreaterThan(
        html.indexOf('</main>'),
      );
      // The plain footer is every other page's.
      expect(html).not.toContain('class="site-credits');
    });
  });

  // The Footer override adds it on every page but the home page: beside a
  // sidebar and "On this page", the wave is too much.
  describe("every other page's footer", () => {
    const pages = [
      ['docs', 'getting-started'],
      ['rules', 'prefer-flowchart'],
      ['playground'],
    ];
    const html = (path: string[]) =>
      readFileSync(join(dist, ...path, 'index.html'), 'utf8');
    // From its opening tag to the end of its last line.
    const footerOf = (path: string[]) =>
      html(path).match(
        /<div class="site-credits[\s\S]*?<p class="built-with[\s\S]*?<\/p>/,
      )?.[0] ?? '';
    const hrefs = (part: string) =>
      [...part.matchAll(/<a [^>]*?href="([^"]+)"/g)].map((m) => m[1]);

    it.skipIf(!built)(
      'is in the text column, with no water, wave or shapes',
      () => {
        for (const path of pages) {
          const page = html(path);
          expect(
            page.match(/class="site-credits/g),
            path.join('/'),
          ).toHaveLength(1);
          expect(page.indexOf('class="site-credits')).toBeLessThan(
            page.indexOf('</main>'),
          );
          expect(page).not.toContain('<footer class="site-footer');
          expect(page).not.toContain('id="footer-wave"');
          expect(page).not.toContain('class="bubble ');
          expect(page).not.toContain('<nav aria-label="Site"');
        }
      },
    );

    it.skipIf(!built)(
      "has the home page's tree of what mermaid-lint is, each part linked",
      () => {
        for (const path of pages) {
          const footer = footerOf(path);
          const tree =
            footer.match(
              /<ul aria-labelledby="footer-about"[\s\S]*?<\/ul>/,
            )?.[0] ?? '';
          expect(footer).toMatch(
            /<p class="footer-root" id="footer-about"[^>]*>\s*mermaid-lint is\s*<\/p>/,
          );
          expect(hrefs(tree)).toEqual([
            'https://jasonworden.com/',
            'https://mermaid.js.org/',
            'https://merfolk.jasonworden.com/',
          ]);
          expect(tree).toMatch(/made by<\/span>\s*<span[^>]*>Jason Worden</);
          expect(tree).toMatch(
            /built on<\/span>\s*<span[^>]*>\s*<svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>\s*mermaid\.js\s*</,
          );
          expect(tree).toMatch(
            /<svg[^>]*role="img"[^>]*aria-label="merfolk-js"/,
          );
        }
      },
    );

    it.skipIf(!built)(
      'has npm, GitHub, the bug form, the licence note and the credit',
      () => {
        for (const path of pages) {
          const footer = footerOf(path);
          const links =
            footer.match(/<ul class="footer-last"[\s\S]*?<\/ul>/)?.[0] ?? '';
          expect(hrefs(links)).toEqual([
            'https://www.npmjs.com/package/@mermaid-lint/cli',
            'https://github.com/jasonworden/mermaid-lint',
            'https://github.com/jasonworden/mermaid-lint/issues/new?template=bug_report.yml',
          ]);
          expect(links).toMatch(/<\/svg>\s*npm\s*<\/a>/);
          expect(links).toMatch(/<\/svg>\s*GitHub\s*<\/a>/);
          expect(links).toMatch(/<\/svg>\s*Report an issue\s*<\/a>/);
          expect(footer).toContain('mermaid-lint is MIT licensed.');
          expect(footer).toContain(
            'It is not affiliated with Mermaid or Mermaid Chart.',
          );
          expect(footer).toMatch(
            /Site built with\s*<a href="https:\/\/starlight\.astro\.build" target="_blank" rel="noopener"[^>]*>Starlight<\/a>\s*and\s*<a href="https:\/\/merfolk-astro\.jasonworden\.com" target="_blank" rel="noopener"[^>]*>astro-mermaid-kit<\/a>\s*\.\s*See the site’s <a href="\/style-guide\/"[^>]*>style guide<\/a>\./,
          );
        }
      },
    );
  });
});

// Shiki's Mermaid grammar has no rule for some diagram types, such as
// `timeline` and `kanban`, and leaves them one color.
// astro-mermaid-kit's grammar, which starlight-mermaid registers, adds them.
describe('mermaid code blocks', () => {
  it.skipIf(!built)('are all highlighted in more than one color', () => {
    const plain: string[] = [];
    let blocks = 0;
    for (const file of htmlFiles()) {
      const html = readFileSync(file, 'utf8');
      for (const [, block] of html.matchAll(
        /<pre data-language="mermaid"><code>(.*?)<\/code><\/pre>/gs,
      )) {
        blocks += 1;
        const colors = new Set(
          [...block.matchAll(/--0:(#[0-9A-Fa-f]{6})/g)].map(([, c]) => c),
        );
        if (colors.size < 2) plain.push(file.slice(dist.length));
      }
    }
    expect(blocks).toBeGreaterThan(100);
    expect(plain).toEqual([]);
  });
});

describe('style guide', () => {
  const page = () =>
    readFileSync(join(dist, 'style-guide', 'index.html'), 'utf8');
  const design = readFileSync(
    fileURLToPath(new URL('../DESIGN.md', import.meta.url)),
    'utf8',
  );

  it.skipIf(!built)("has a group for each of DESIGN.md's sections", () => {
    const sections = [...design.matchAll(/^## (.+)$/gm)].map(([, h]) => h);
    const groups = [...page().matchAll(/<div data-sg-group="([^"]+)"/g)].map(
      ([, title]) => title,
    );
    expect(groups).toEqual(sections);
  });

  it.skipIf(!built)("shows each colour in DESIGN.md's table", () => {
    const html = page();
    const colour = design.split('\n## ')[1] ?? '';
    const tokens = colour.match(/--(?:sl|ml)-[\w-]+/g) ?? [];
    expect(tokens.length).toBeGreaterThan(5);
    for (const token of tokens)
      expect(html.includes(`data-hex="${token}"`), token).toBe(true);
  });

  it.skipIf(!built)("has a story for each kind in DESIGN.md's links", () => {
    const links = design.split('\n## ')[2] ?? '';
    const kinds = [...links.matchAll(/^\| (\w[\w ]*?) +\|/gm)]
      .map(([, kind]) => kind)
      .filter((kind) => kind !== 'Kind');
    const stories = [...page().matchAll(/data-sg-story="([^"]+)"/g)].map(
      ([, title]) => title,
    );
    expect(kinds.length).toBeGreaterThan(3);
    for (const kind of kinds)
      expect(
        stories.some((title) => title?.startsWith(kind ?? '')),
        kind,
      ).toBe(true);
  });
});

describe('llms.txt', () => {
  const read = (file: string) => readFileSync(join(dist, file), 'utf8');

  it.skipIf(!built)('links every set from llms.txt by absolute URL', () => {
    const index = read('llms.txt');
    expect(index).toMatch(/^# mermaid-lint\n\n> /);
    for (const file of [
      'llms-full.txt',
      'llms-small.txt',
      '_llms-txt/docs.txt',
      '_llms-txt/rules.txt',
      '_llms-txt/core-api-reference.txt',
    ]) {
      expect(index).toContain(`(https://${siteHost}/${file})`);
      expect(existsSync(join(dist, file))).toBe(true);
    }
  });

  it.skipIf(!built)('has a section per rule in the full and rules sets', () => {
    for (const file of ['llms-full.txt', '_llms-txt/rules.txt']) {
      const text = read(file);
      for (const ruleId of ALL_RULE_IDS) {
        expect(text, `${file}: ${ruleId}`).toContain(`\n# ${ruleId}\n`);
      }
    }
  });

  it.skipIf(!built)('keeps the core API out of the abridged set', () => {
    expect(read('llms-full.txt')).toContain('\n# checkSemantics\n');
    expect(read('llms-small.txt')).not.toContain('\n# checkSemantics\n');
  });

  it.skipIf(!built)(
    'has each diagram once, as a mermaid fence, and no heading anchors',
    () => {
      for (const file of ['llms-full.txt', 'llms-small.txt']) {
        const text = read(file);
        expect(text).not.toContain('Section titled');
        // The drawn copy of a diagram would come out as a fence with no
        // language, directly above its `mermaid` source.
        expect(text).not.toMatch(
          /^```\n(?:flowchart|graph|sequenceDiagram|classDiagram)\b/m,
        );
        expect(text).toMatch(/^```mermaid$/m);
      }
    },
  );
});

describe('docs under /docs/', () => {
  it.skipIf(!built)(
    'serves the Docs topic under /docs/ and redirects the old paths',
    () => {
      expect(
        existsSync(join(dist, 'docs', 'cli', 'json-output', 'index.html')),
      ).toBe(true);
      expect(existsSync(join(dist, 'cli'))).toBe(false);
      expect(existsSync(join(dist, 'getting-started'))).toBe(false);
      const redirects = readFileSync(join(dist, '_redirects'), 'utf8');
      expect(redirects).toContain('/cli/* /docs/cli/:splat 301\n');
      // A removed rule's page goes to the Removed rules section, which the
      // rules index must still have.
      expect(redirects).toContain(
        '/rules/venn-no-sets/ /rules/#removed-rules 301\n',
      );
      expect(existsSync(join(dist, 'rules', 'venn-no-sets'))).toBe(false);
      // A page folded into another goes to that page, which must exist.
      expect(redirects).toContain(
        '/docs/configuration/mermaid-13/ /docs/configuration/mermaid-version/ 301\n',
      );
      expect(
        existsSync(join(dist, 'docs', 'configuration', 'mermaid-13')),
      ).toBe(false);
      expect(
        existsSync(
          join(dist, 'docs', 'configuration', 'mermaid-version', 'index.html'),
        ),
      ).toBe(true);
      expect(
        readFileSync(join(dist, 'rules', 'index.html'), 'utf8').includes(
          'id="removed-rules"',
        ),
      ).toBe(true);
    },
  );
});

describe('link previews', () => {
  it.skipIf(!built)(
    'gives every page the share card, and the home page the hero tagline',
    () => {
      const card = readFileSync(join(dist, 'og-card.png'));
      // A PNG's IHDR holds its width and height at bytes 16 and 20.
      expect([card.readUInt32BE(16), card.readUInt32BE(20)]).toEqual([
        1200, 630,
      ]);
      for (const page of htmlFiles()) {
        expect(readFileSync(page, 'utf8'), page).toContain(
          '<meta property="og:image" content="https://mermaidlint.com/og-card.png"',
        );
      }
      const home = readFileSync(join(dist, 'index.html'), 'utf8');
      expect(home).toContain(
        '<meta name="description" content="mermaid-lint checks every Mermaid diagram in your Markdown with mermaid.js itself',
      );
    },
  );
});

describe('AI discovery', () => {
  it.skipIf(!built)('links only built pages from llms.txt "Start here"', () => {
    const index = readFileSync(join(dist, 'llms.txt'), 'utf8');
    const links = [
      ...index.matchAll(/\]\(https:\/\/mermaidlint\.com(\/[^)]*\/)\)/g),
    ].map(([, path]) => path);
    expect(links).toContain('/docs/getting-started/');
    for (const path of links) {
      expect(existsSync(join(dist, path, 'index.html')), path).toBe(true);
    }
  });

  it.skipIf(!built)(
    'opens llms-full.txt on the home page, then Getting started',
    () => {
      const titles = [
        ...readFileSync(join(dist, 'llms-full.txt'), 'utf8').matchAll(
          /^# (.+)$/gm,
        ),
      ].map(([, title]) => title);
      expect(titles.indexOf('Getting started')).toBe(1);
    },
  );

  it.skipIf(!built)(
    'links the llms.txt files from the header of every page',
    () => {
      for (const file of htmlFiles()) {
        if (file.endsWith('404.html')) continue;
        // It has astro-lookbook's own header.
        if (file === join(dist, 'style-guide', 'index.html')) continue;
        expect(readFileSync(file, 'utf8'), file).toMatch(
          /<a href="\/docs\/ai-tools\/#read-these-docs-from-an-ai-tool"[^>]*class="header-button llms-link/,
        );
      }
    },
  );

  it.skipIf(!built)('points every response at the files for agents', () => {
    expect(readFileSync(join(dist, '_headers'), 'utf8')).toBe(
      [
        '/*',
        '  Link: </llms.txt>; rel="llms-txt", </AGENTS.md>; rel="agents-md", </skill.md>; rel="skill-md"',
        // A Markdown page names the page it is a copy of, for search engines.
        '/*.md',
        '  Link: <https://mermaidlint.com/:splat/>; rel="canonical"',
        // `! Link` drops what the rules above set: there is no /skill/ page.
        '# Not copies of a page, so they name no canonical one.',
        '/AGENTS.md',
        '  ! Link',
        '  Link: </llms.txt>; rel="llms-txt", </skill.md>; rel="skill-md"',
        '/skill.md',
        '  ! Link',
        '  Link: </llms.txt>; rel="llms-txt", </AGENTS.md>; rel="agents-md"',
        '',
      ].join('\n'),
    );
  });
});

describe('Files for agents', () => {
  const read = (file: string) => readFileSync(join(dist, file), 'utf8');
  const repo = (file: string) =>
    readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replaceAll(
      '\r\n',
      '\n',
    );

  it.skipIf(!built)('serves the skill and the agent guide unchanged', () => {
    expect(read('skill.md')).toBe(repo('skills/mermaid-lint/SKILL.md'));
    expect(read('AGENTS.md')).toBe(repo('docs-site/src/site-agents.md'));
  });

  it.skipIf(!built)('are linked from llms.txt and the AI tools page', () => {
    const page = read('docs/ai-tools/index.html');
    for (const file of agentFiles) {
      expect(read('llms.txt')).toContain(`(https://${siteHost}/${file})`);
      expect(page).toContain(`href="/${file}"`);
    }
  });

  it.skipIf(!built)('link only to files the site has', () => {
    for (const file of agentFiles) {
      const links = [
        ...read(file).matchAll(/https:\/\/mermaidlint\.com(\/[^)>#\s`]*)/g),
      ].map(([, path = '']) => path);
      expect(links.length, file).toBeGreaterThan(3);
      for (const path of links) {
        const target = path.endsWith('/') ? `${path}index.html` : path;
        expect(existsSync(join(dist, target)), `${file}: ${path}`).toBe(true);
      }
    }
  });

  it('names the tools the docs MCP server has', () => {
    const named = repo('docs-site/src/site-agents.md').match(
      /`[a-z]+_[a-z_]+`/g,
    );
    const server = repo('docs-mcp/src/server.ts');
    const tools = [...server.matchAll(/^ {2}([a-z_]+): tool\($/gm)];
    expect(tools.length).toBeGreaterThan(0);
    expect(named?.sort()).toEqual(tools.map(([, t]) => `\`${t}\``).sort());
  });
});

describe('Markdown pages', () => {
  // What the site is built from, so the text a Markdown page must keep.
  const content = fileURLToPath(
    new URL('../src/content/docs', import.meta.url),
  );
  /** Paths under `dir` with this extension, with `/` on every platform. */
  const filesIn = (dir: string, extension: string) =>
    readdirSync(dir, { recursive: true })
      .map((p) => String(p).replaceAll('\\', '/'))
      .filter((p) => p.endsWith(extension))
      .sort();
  const markdownPages = () =>
    filesIn(dist, '.md').filter((file) => !agentFiles.includes(file));
  const read = (file: string) => readFileSync(join(dist, file), 'utf8');
  const fences = (markdown: string) =>
    markdown.match(/^ *```mermaid\n[\s\S]*?^ *```$/gm) ?? [];

  it.skipIf(!built)(
    'has one for every page but the hand-written ones, linked from its head and title',
    () => {
      const without: string[] = [];
      const expected: string[] = [];
      for (const file of filesIn(dist, '.html')) {
        const html = read(file);
        const twin = file.replace(/\/index\.html$/, '.md');
        const head = html.includes(
          `<link rel="alternate" type="text/markdown" href="https://${siteHost}/${twin}"`,
        );
        const title = html.includes('<page-actions');
        expect(title, `${file} title links`).toBe(head);
        if (!head) {
          without.push(file);
          continue;
        }
        expect(html.includes(`data-href="/${twin}"`), file).toBe(true);
        expected.push(twin);
      }
      expect(without).toEqual([
        '404.html',
        'index.html',
        'playground/index.html',
        'style-guide/index.html',
      ]);
      expect(markdownPages()).toEqual(expected.sort());
    },
  );

  it.skipIf(!built)('keeps every diagram of the source, unchanged', () => {
    let diagrams = 0;
    for (const file of filesIn(content, '.md')) {
      // starlight-typedoc's overview (api/README.md) is served as api/readme.
      const source = readFileSync(join(content, file), 'utf8');
      const found = fences(source);
      diagrams += found.length;
      expect(fences(read(file.toLowerCase())), file).toEqual(found);
    }
    expect(diagrams).toBeGreaterThan(200);
  });

  it.skipIf(!built)('links only to files the site has, by absolute URL', () => {
    const broken: string[] = [];
    let links = 0;
    for (const file of markdownPages()) {
      const prose = read(file).replace(/^ *(`{3,})[\s\S]*?^ *\1$/gm, '');
      for (const [, url = ''] of prose.matchAll(
        // Inline links, definitions, and raw HTML's links and images.
        /(?:\]\(|^\[[^\]]+\]: *|\s(?:href|src)=["'])([^)\s"']+)/gm,
      )) {
        if (url.startsWith('/')) broken.push(`${file}: ${url}`);
        if (!url.startsWith(`https://${siteHost}/`)) continue;
        links += 1;
        const { pathname } = new URL(url);
        const target = pathname.endsWith('/')
          ? `${pathname}index.html`
          : pathname;
        if (!existsSync(join(dist, target))) broken.push(`${file}: ${url}`);
      }
    }
    expect(broken).toEqual([]);
    expect(links).toBeGreaterThan(1000);
  });

  it.skipIf(!built)('are all listed in llms.txt, once', () => {
    const listed = [
      ...read('llms.txt').matchAll(
        /^- \[[^\]]+\]\(https:\/\/mermaidlint\.com\/([^)]+\.md)\)/gm,
      ),
    ].map(([, path]) => path);
    expect(listed.sort()).toEqual(markdownPages());
  });
});
