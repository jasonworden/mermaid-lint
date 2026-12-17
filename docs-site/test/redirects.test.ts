import { describe, expect, it } from 'vitest';
import { PAGES } from '../src/content-sync/manifest';
import {
  legacyRedirects,
  oldApiRedirects,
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

describe('oldApiRedirects', () => {
  const pages = [
    { kind: 'functions', slug: 'validateblock', name: 'validateBlock' },
    { kind: 'interfaces', slug: 'lintfilesoptions', name: 'LintFilesOptions' },
    { kind: 'variables', slug: 'rules', name: 'RULES' },
  ];
  const rules = oldApiRedirects(pages, new Set(['rules', 'api', 'docs']))
    .trimEnd()
    .split('\n')
    .map((line) => line.split(' '));

  it('sends each old symbol URL, with or without .html, to its /api/ page', () => {
    expect(rules).toContainEqual([
      '/validateBlock',
      '/api/functions/validateblock/',
      '301',
    ]);
    expect(rules).toContainEqual([
      '/LintFilesOptions.html',
      '/api/interfaces/lintfilesoptions/',
      '301',
    ]);
  });

  it('sends the old index pages to /api/', () => {
    expect(rules).toContainEqual(['/modules', '/api/', '301']);
    expect(rules).toContainEqual(['/hierarchy.html', '/api/', '301']);
  });

  it('never shadows a top-level path the site already has, in any case', () => {
    expect(
      rules.some(([from]) => from.toLowerCase().startsWith('/rules')),
    ).toBe(false);
  });
});
