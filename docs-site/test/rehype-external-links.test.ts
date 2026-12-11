import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { isExternal, rehypeExternalLinks } from '../src/rehype-external-links';

const site = 'https://docs.mermaidlint.com';

async function render(markdown: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkRehype)
    .use(rehypeExternalLinks, { site })
    .use(rehypeStringify)
    .process(markdown);
  return String(file);
}

describe('isExternal', () => {
  it.each([
    ['https://github.com/jasonworden/mermaid-lint', true],
    ['http://example.com', true],
    ['HTTPS://mermaid.js.org/', true],
    ['https://docs.mermaidlint.com/cli/', false],
    ['/cli/', false],
    ['../cli/', false],
    ['#usage', false],
    ['mailto:someone@example.com', false],
    ['https://', false],
  ])('%s → %s', (href, expected) => {
    expect(isExternal(href, 'docs.mermaidlint.com')).toBe(expected);
  });
});

describe('rehypeExternalLinks', () => {
  it('opens an external link in a new tab', async () => {
    expect(await render('[mermaid](https://mermaid.js.org/)')).toBe(
      '<p><a href="https://mermaid.js.org/" target="_blank" rel="noopener">mermaid</a></p>',
    );
  });

  it('leaves internal links, anchors and links to the site alone', async () => {
    const html = await render(
      '[cli](/cli/) [up](../x/) [here](#a) [site](https://docs.mermaidlint.com/cli/)',
    );
    expect(html).not.toContain('target=');
    expect(html).not.toContain('rel=');
  });

  it('opens autolinks in a new tab', async () => {
    expect(await render('<https://github.com/>')).toContain(
      'target="_blank" rel="noopener"',
    );
  });

  it('keeps a rel the link already has', () => {
    const link = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://example.com', rel: ['me'] },
      children: [],
    };
    const tree = { type: 'root', children: [link] };
    rehypeExternalLinks({ site })(tree, undefined as never, () => {});
    expect(link.properties).toEqual({
      href: 'https://example.com',
      rel: ['me', 'noopener'],
      target: '_blank',
    });
  });
});
