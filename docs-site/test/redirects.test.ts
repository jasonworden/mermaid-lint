import { ALL_RULE_IDS, REMOVED_RULES, RULE_GROUPS } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import { PAGES } from '../src/content-sync/manifest';
import {
  MOVED_PAGES,
  REMOVED_GROUPS,
  REMOVED_RULES_URL,
  legacyRedirects,
  movedPageRedirects,
  removedRuleRedirects,
} from '../src/content-sync/redirects';

describe('legacyRedirects', () => {
  const rules = legacyRedirects()
    .trimEnd()
    .split('\n')
    .map((line) => line.split(' '));

  it('opens /docs/ on the Docs topic first page', () => {
    expect(rules).toContainEqual(['/docs/', '/docs/getting-started/', '301']);
    expect(rules).toContainEqual(['/docs', '/docs/getting-started/', '301']);
  });

  it('sends every old Docs URL to its page under /docs/', () => {
    for (const page of PAGES.filter((p) => p.slug.startsWith('docs/'))) {
      const old = page.slug.slice('docs/'.length);
      const [folder, ...rest] = old.split('/');
      const rule = rest.length
        ? [`/${folder}/*`, `/docs/${folder}/:splat`, '301']
        : [`/${folder}`, `/docs/${folder}/`, '301'];
      expect(rules, old).toContainEqual(rule);
    }
  });

  it('leaves /rules/, /api/ and the playground alone', () => {
    const sources = rules.map(([from]) => from);
    for (const kept of ['rules', 'api', 'playground']) {
      expect(sources.some((s) => s.split('/')[1] === kept)).toBe(false);
    }
  });

  it('stays within Cloudflare Pages limits', () => {
    // 100 dynamic (splat) rules; 2,000 in all.
    expect(rules.filter(([from]) => from.includes('*')).length).toBeLessThan(
      100,
    );
    expect(rules.length).toBeLessThan(2000);
  });
});

describe('removedRuleRedirects', () => {
  const rules = removedRuleRedirects()
    .trimEnd()
    .split('\n')
    .map((line) => line.split(' '));

  it('sends every removed rule page to the Removed rules section', () => {
    const ids = Object.keys(REMOVED_RULES);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      expect(rules, id).toContainEqual([
        `/rules/${id}/`,
        REMOVED_RULES_URL,
        '301',
      ]);
      expect(rules, id).toContainEqual([
        `/rules/${id}`,
        REMOVED_RULES_URL,
        '301',
      ]);
    }
  });

  it('redirects no page the site still builds', () => {
    const live = new Set<string>([
      ...ALL_RULE_IDS,
      ...RULE_GROUPS.map((g) => g.id),
    ]);
    for (const [from] of rules) {
      expect(live.has(from.split('/')[2]), from).toBe(false);
    }
  });

  it('sends a group page that went with its last rule there too', () => {
    for (const group of REMOVED_GROUPS) {
      expect(rules).toContainEqual([
        `/rules/${group}/`,
        REMOVED_RULES_URL,
        '301',
      ]);
    }
  });

  it('uses no splat, and ends in a line break after the legacy rules', () => {
    expect(rules.some(([from]) => from.includes('*'))).toBe(false);
    expect(removedRuleRedirects().endsWith('\n')).toBe(true);
    expect(legacyRedirects().endsWith('\n')).toBe(true);
  });
});

describe('movedPageRedirects', () => {
  const rules = movedPageRedirects()
    .trim()
    .split('\n')
    .map((line) => line.split(' '));

  it("sends each old path to the new page, and its Markdown version to that page's", () => {
    expect(rules.length).toBe(3 * Object.keys(MOVED_PAGES).length);
    expect(rules).toEqual(
      expect.arrayContaining([
        [
          '/docs/configuration/mermaid-13/',
          '/docs/configuration/mermaid-version/',
          '301',
        ],
        ['/docs/ai-tools', '/docs/agents/', '301'],
        ['/docs/ai-tools/', '/docs/agents/', '301'],
        ['/docs/ai-tools.md', '/docs/agents.md', '301'],
        // Its address before the Docs pages moved under /docs/.
        ['/ai-tools/', '/docs/agents/', '301'],
      ]),
    );
  });

  it('redirects no page the site still builds, to a page it does build', () => {
    const slugs = new Set(PAGES.map((p) => p.slug));
    for (const [from, to] of Object.entries(MOVED_PAGES)) {
      expect(slugs.has(from), from).toBe(false);
      expect(slugs.has(to.replace(/^\/|\/$/g, '')), to).toBe(true);
    }
  });

  it('ends in a line break, and is empty with nothing moved', () => {
    expect(movedPageRedirects().endsWith('\n')).toBe(true);
    expect(movedPageRedirects({})).toBe('');
  });
});
