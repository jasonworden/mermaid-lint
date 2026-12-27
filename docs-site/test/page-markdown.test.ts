import { describe, expect, it } from 'vitest';
import {
  type PageSource,
  absoluteLinks,
  markdownPath,
  pageList,
  pageMarkdown,
} from '../src/page-markdown';

const SITE = 'https://mermaidlint.com';

function page(id: string, rest: Partial<PageSource> = {}): PageSource {
  return {
    id,
    filePath: `src/content/docs/${id}.md`,
    data: { title: id },
    ...rest,
  };
}

describe('markdownPath', () => {
  it('puts .md where the page URL has its last slash', () => {
    expect(markdownPath(page('docs/cli'))).toBe('/docs/cli.md');
    expect(markdownPath(page('rules'))).toBe('/rules.md');
  });

  it('is undefined for MDX pages and the 404 page', () => {
    for (const none of [
      page('index', { filePath: 'src/content/docs/index.mdx' }),
      page('playground', { filePath: 'src/content/docs/playground.mdx' }),
      page('404'),
      page('docs/cli', { filePath: undefined }),
    ]) {
      expect(markdownPath(none), none.id).toBeUndefined();
    }
  });
});

describe('absoluteLinks', () => {
  const paths = new Set(['/docs/cli.md', '/rules.md']);
  const rewrite = (markdown: string) => absoluteLinks(markdown, SITE, paths);

  it('sends a link to a page with a Markdown version there, with its fragment', () => {
    expect(rewrite('[a](/docs/cli/) and [b](/rules/#suppressions)')).toBe(
      `[a](${SITE}/docs/cli.md) and [b](${SITE}/rules.md#suppressions)`,
    );
  });

  it('sends any other site link to the page or file itself', () => {
    expect(rewrite('[home](/), [p](/playground/), ![i](/repo/x.png)')).toBe(
      `[home](${SITE}/), [p](${SITE}/playground/), ![i](${SITE}/repo/x.png)`,
    );
  });

  it('rewrites a definition, an image in a link, and a link whose text is its URL', () => {
    expect(rewrite('[a][ref]\n\n[ref]: /docs/cli/ "CLI"\n')).toBe(
      `[a][ref]\n\n[ref]: ${SITE}/docs/cli.md "CLI"\n`,
    );
    expect(rewrite('[![x](/x.png)](/rules/)')).toBe(
      `[![x](${SITE}/x.png)](${SITE}/rules.md)`,
    );
    expect(rewrite('[/docs/cli/](/docs/cli/)')).toBe(
      `[/docs/cli/](${SITE}/docs/cli.md)`,
    );
  });

  it('leaves external links, fragments, code and diagrams as written', () => {
    const kept = [
      '[x](https://example.com/docs/cli/) [y](#usage) [z](//cdn.test/a)',
      '`[a](/docs/cli/)`',
      '```mermaid\nflowchart LR\n  A["[a](/docs/cli/)"] --> B\n```',
    ].join('\n\n');
    expect(rewrite(kept)).toBe(kept);
  });
});

describe('pageMarkdown', () => {
  it('opens with the title and the description, then the body', () => {
    const rule = page('rules/x', {
      body: '\n## Incorrect\n',
      data: { title: 'x', description: 'What x reports.' },
    });
    expect(pageMarkdown(rule, SITE, new Set())).toBe(
      '# x\n\n> What x reports.\n\n## Incorrect\n',
    );
  });

  it('gives an API page its import line, as the page shows', () => {
    const api = page('api/functions/fixtext', {
      body: 'Fixes.',
      data: { title: 'fixText' },
    });
    expect(pageMarkdown(api, SITE, new Set())).toBe(
      "# fixText\n\n```ts\nimport { fixText } from '@mermaid-lint/core';\n```\n\nFixes.\n",
    );
  });
});

describe('pageList', () => {
  it('lists each page under its topic, and leaves out pages with no Markdown', () => {
    const list = pageList(
      [
        page('rules/b', { data: { title: 'b', description: 'About b.' } }),
        page('docs/cli', { data: { title: 'CLI' } }),
        page('rules'),
        page('api'),
        page('index', { filePath: 'src/content/docs/index.mdx' }),
      ],
      SITE,
    );
    expect(list).toBe(
      [
        `## Docs pages\n\n- [CLI](${SITE}/docs/cli.md)`,
        `## Rules pages\n\n- [rules](${SITE}/rules.md)\n- [b](${SITE}/rules/b.md): About b.`,
        `## Core API pages\n\n- [api](${SITE}/api.md)\n`,
      ].join('\n\n'),
    );
  });

  it('throws for a page in no topic, rather than leave it out', () => {
    expect(() => pageList([page('blog/x')], SITE)).toThrow('blog/x');
  });
});
