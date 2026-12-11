import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import {
  type MermaidFiguresOptions,
  remarkMermaidFigures,
} from '../src/mermaid/remark-mermaid-figures';

async function render(
  markdown: string,
  isValid?: MermaidFiguresOptions['isValid'],
): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkMermaidFigures, isValid ? { isValid } : undefined)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(markdown);
  return String(file);
}

const ENTITIES: Record<string, string> = {
  '&#x26;': '&',
  '&#x3C;': '<',
  '&#x22;': '"',
};

/** The text inside the first `<tag class="cls" ...>`, with character references decoded. */
function textOf(html: string, selector: string): string {
  const [tag, cls] = selector.split('.');
  const match = new RegExp(
    `<${tag} class="${cls}"(?: [a-z-]+="[^"]*")*>([\\s\\S]*?)</${tag}>`,
  ).exec(html);
  if (!match) throw new Error(`no ${selector} in ${html}`);
  return match[1];
}
const decode = (text: string) =>
  text.replace(/&#x[0-9A-F]+;/gi, (ref) => ENTITIES[ref] ?? ref);

describe('remarkMermaidFigures', () => {
  it('replaces the code block with a figure', async () => {
    const html = await render(
      '```mermaid\nflowchart TD\n  A --> B\n```\n',
      async () => true,
    );
    expect(html).toContain('<div class="mermaid-figure not-content">');
    expect(html).not.toContain('<code class="language-mermaid">');
    expect(html).toContain(
      '<pre class="mermaid" data-diagram="flowchart TD\n  A --> B">',
    );
    expect(html).toContain('class="mermaid-caption not-content"');
  });

  it('puts the Enlarge button inside the figure and the caption after it', async () => {
    const html = await render(
      '```mermaid\nflowchart TD\n  A --> B\n```\n',
      async () => true,
    );
    expect(html).toMatch(
      /<button type="button" class="mermaid-enlarge" aria-haspopup="dialog" data-label="flowchart" aria-label="Enlarge flowchart"><\/button><\/div>\s*<p class="mermaid-caption not-content">A <a href="https:\/\/mermaid\.js\.org\/syntax\/flowchart\.html"><code>flowchart<\/code><\/a> in <a href="https:\/\/mermaid\.js\.org\/intro\/">Mermaid<\/a><\/p>/,
    );
  });

  it('adds no figure when the source is invalid', async () => {
    const html = await render(
      '```mermaid\nflowchart TD\n  A --\n```\n',
      async () => false,
    );
    expect(html).not.toContain('mermaid-figure');
    expect(html).toContain('<code class="language-mermaid">');
  });

  it('replaces only the valid fences, in source order', async () => {
    const good = 'flowchart TD\n  A --> B';
    const bad = 'flowchart TD\n  A --';
    const html = await render(
      `\`\`\`mermaid\n${good}\n\`\`\`\n\ntext\n\n\`\`\`mermaid\n${bad}\n\`\`\`\n`,
      async (source) => source === good,
    );
    expect(html.match(/class="mermaid-figure/g)).toHaveLength(1);
    expect(html.match(/<code class="language-mermaid">/g)).toHaveLength(1);
    expect(html.indexOf('mermaid-figure')).toBeLessThan(
      html.indexOf('<p>text</p>'),
    );
    expect(html.indexOf('<p>text</p>')).toBeLessThan(
      html.indexOf('<code class="language-mermaid">'),
    );
  });

  it('keeps indentation that is syntax, including inside a list item', async () => {
    const src = 'mindmap\n  root((r))\n    a\n      b';
    const html = await render(
      `- item\n\n  \`\`\`mermaid\n${src.replace(/^/gm, '  ')}\n  \`\`\`\n`,
      async () => true,
    );
    expect(decode(textOf(html, 'pre.mermaid'))).toBe(src);
    const attribute = /<pre class="mermaid" data-diagram="([^"]*)"/.exec(html);
    expect(decode(attribute?.[1] ?? '')).toBe(src);
  });

  it('escapes the source in the attribute and the text', async () => {
    const source = 'flowchart TD\n  A["<b>x</b> & y"] --> B';
    const html = await render(
      `\`\`\`mermaid\n${source}\n\`\`\`\n`,
      async () => true,
    );
    // In the attribute, quotes and ampersands are escaped, so the value cannot
    // end early or start a reference; a `<` inside a quoted value is inert.
    expect(html).toContain(
      'data-diagram="flowchart TD\n  A[&#x22;<b>x</b> &#x26; y&#x22;] --> B"',
    );
    // Everywhere else the markup characters are escaped, so no `<b>` element
    // exists once the attribute values are set aside.
    expect(html.replace(/ [a-z-]+="[^"]*"/g, '')).not.toContain('<b>');
    expect(decode(textOf(html, 'pre.mermaid'))).toBe(source);
  });

  it('by default asks core, so a broken diagram gets no figure', async () => {
    expect(
      await render('```mermaid\nflowchart TD\n  A --> \n  B[\n```\n'),
    ).not.toContain('mermaid-figure');
  });

  it('by default asks core, so a valid diagram gets a figure', async () => {
    expect(
      await render('```mermaid\nflowchart TD\n  A --> B\n```\n'),
    ).toContain('mermaid-figure');
  });

  it('leaves other languages alone', async () => {
    const html = await render('```js\nconst a = 1;\n```\n', async () => true);
    expect(html).toBe(
      '<pre><code class="language-js">const a = 1;\n</code></pre>',
    );
  });
});
