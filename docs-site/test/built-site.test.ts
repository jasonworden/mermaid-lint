import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isExternal } from '../src/rehype-external-links';

// Checks of the built site in dist/. They need `pnpm docs-site:build` and
// skip on a checkout that has not built it; CI's quality job runs them right
// after its build.
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const built = existsSync(dist);
const siteHost = 'docs.mermaidlint.com';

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
});
