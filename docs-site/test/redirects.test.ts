import { describe, expect, it } from 'vitest';
import { PAGES } from '../src/content-sync/manifest';
import { legacyRedirects } from '../src/content-sync/redirects';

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
