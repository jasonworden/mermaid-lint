import { describe, expect, it } from 'vitest';
import { buildDocs, headings } from '../src/build-index.ts';
import { findPage, pageText, searchDocs } from '../src/docs.ts';
import { tokenize } from '../src/tokenize.ts';
import { docs } from './fixture.ts';

const paths = (query: string, limit = 8) =>
  searchDocs(docs, query, limit).map((result) => result.path);

describe('tokenize', () => {
  it('gives a compound name whole and in parts', () => {
    expect(tokenize('no-self-loop')).toEqual([
      'no-self-loop',
      'no',
      'self',
      'loop',
    ]);
    expect(tokenize('lintMarkdown')).toEqual(['lintmarkdown', 'markdown']);
  });

  it.each([
    ['configure', 'configuration'],
    ['configuring', 'config'],
    ['rules', 'rule'],
    ['suppressions', 'ignore'],
    ['disabling', 'ignore'],
    ['keys', 'key'],
    ['queries', 'query'],
    ['files', 'file'],
    ['ignored', 'ignore'],
  ])('reads "%s" and "%s" as one term', (a, b) => {
    expect(tokenize(a)).toEqual(tokenize(b));
  });

  it('leaves out words that name no page', () => {
    expect(tokenize('How do I use mermaid-lint with the')).toEqual([]);
  });
});

describe('headings', () => {
  it('skips code blocks, and numbers repeated anchors as the site does', () => {
    const page = docs.pages.find((p) => p.title === 'Vitest');
    if (!page) throw new Error('no page');
    expect(headings(pageText(docs, page)).map((h) => h.anchor)).toEqual([
      'setup',
      'setup-1',
    ]);
  });

  it('reads through a fence inside a longer fence', () => {
    const markdown =
      '````md\n```mermaid\n## a\n```\n## b\n````\n\n## [`c` d](https://x.test)\n';
    expect(headings(markdown)).toEqual([
      { text: 'c d', anchor: 'c-d', start: markdown.indexOf('## [') },
    ]);
  });
});

describe('searchDocs', () => {
  it('puts the page that has every word above pages that have one', () => {
    expect(paths('how do I configure mermaid-lint for vitest')[0]).toBe(
      '/docs/integrations/vitest.md',
    );
  });

  it('answers with the section that matched, linked on the site', () => {
    expect(searchDocs(docs, 'ignore files', 1)).toEqual([
      {
        title: 'Configuration',
        heading: 'Ignoring files',
        path: '/docs/configuration.md',
        url: 'https://mermaidlint.com/docs/configuration/#ignoring-files',
        snippet: '`ignore` lists the globs to leave out.',
      },
    ]);
  });

  it.each([
    ['no-self-loop', '/rules/no-self-loop.md'],
    ['lintMarkdown', '/api/functions/lintmarkdown.md'],
    ['LINTMARKDOWN', '/api/functions/lintmarkdown.md'],
    // The start of a word, as in an unfinished query.
    ['defineMerm', '/docs/integrations/vitest.md'],
  ])('finds "%s"', (query, path) => {
    expect(paths(query)[0]).toBe(path);
  });

  it('lists a page once, and no more pages than asked for', () => {
    const all = paths('strict config');
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(1);
    expect(paths('strict config', 1)).toEqual(all.slice(0, 1));
  });

  it.each(['xyzzy', '', '???', 'how do I', 'constructor __proto__'])(
    'finds nothing for "%s"',
    (query) => {
      expect(paths(query)).toEqual([]);
    },
  );

  it('cuts a long section to an extract around the match', () => {
    const long = buildDocs([
      {
        path: '/a.md',
        markdown: `# A\n\n${'unneedled '.repeat(200)}needle ${'more '.repeat(200)}`,
      },
      { path: '/b.md', markdown: '# B\n\nOther.' },
      { path: '/c.md', markdown: '# C\n\nThird.' },
    ]);
    const snippet = searchDocs(long, 'needle', 1)[0]?.snippet ?? '';
    expect(snippet).toContain('needle');
    expect(snippet).toMatch(/^….*…$/);
    expect(snippet.length).toBeLessThan(410);
  });
});

describe('findPage', () => {
  it.each([
    '/docs/configuration.md',
    '/docs/configuration/',
    '/docs/configuration',
    'docs/configuration.md',
    ' /docs/configuration/#ignoring-files ',
    'https://mermaidlint.com/docs/configuration/',
    'https://mermaidlint.com/docs/configuration.md?x=1#ignoring-files',
  ])('takes "%s"', (path) => {
    expect(findPage(docs, path)?.path).toBe('/docs/configuration.md');
  });

  it.each([
    '/docs/missing.md',
    '/',
    '',
    'https://example.com/docs/configuration/',
    'https://[',
    '/docs/../../etc/passwd',
  ])('has no page for "%s"', (path) => {
    expect(findPage(docs, path)).toBeUndefined();
  });

  it('gives back exactly the page that went in', () => {
    const page = findPage(docs, '/rules/no-self-loop/');
    if (!page) throw new Error('no page');
    const text = pageText(docs, page);
    expect(text).toMatch(/^# no-self-loop\n/);
    expect(text).toMatch(/in the config file\.\n$/);
  });
});

it('refuses a page with no title', () => {
  expect(() => buildDocs([{ path: '/a.md', markdown: 'text' }])).toThrow(
    '/a.md does not start with a # title',
  );
});
