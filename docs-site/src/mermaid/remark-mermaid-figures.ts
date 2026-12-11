import { validateWithMermaidJS } from '@mermaid-lint/core';
import type { Code, Parent, PhrasingContent, Root, RootContent } from 'mdast';
import type { Transformer } from 'unified';
import { diagramMeta, enlargeButtonAttributes } from './mermaid-meta.js';

export interface MermaidFiguresOptions {
  /**
   * Whether a figure is rendered for this source. Default: core's
   * `validateWithMermaidJS(source)`, so a diagram mermaid.js rejects stays an
   * ordinary code block.
   */
  isValid?: (source: string) => Promise<boolean>;
}

async function validatesWithMermaidJS(source: string): Promise<boolean> {
  return (await validateWithMermaidJS(source)).ok;
}

/**
 * An mdast node that renders as `<tag ...properties>` around its children.
 * `hChildren` replaces the children with hast ones: the diagram source goes in
 * as a hast text node, because an mdast `text` node would lose the whitespace
 * around its line breaks, and indentation is syntax in diagrams such as
 * mindmaps.
 */
const element = (
  tag: string,
  properties: Record<string, string | string[] | boolean>,
  children: RootContent[],
  hChildren?: { type: 'text'; value: string }[],
): RootContent =>
  ({
    type: `mermaid-${tag}`,
    data: { hName: tag, hProperties: properties, hChildren },
    children,
  }) as unknown as RootContent;

/** The `div.mermaid-figure` and `p.mermaid-caption` that replace a diagram's code block, which moves into the figure. */
function figureNodes(code: Code): RootContent[] {
  const source = code.value;
  const { label, docUrl, article, before, keyword, after } =
    diagramMeta(source);
  // "A user `journey`", "A `kanban` board": the exact keyword is code, the
  // words around it keep the caption descriptive. Unknown types read "A diagram".
  const typeText: PhrasingContent[] = keyword
    ? [
        ...(before ? [{ type: 'text' as const, value: before }] : []),
        { type: 'inlineCode' as const, value: keyword },
        ...(after ? [{ type: 'text' as const, value: after }] : []),
      ]
    : [{ type: 'text', value: label }];
  return [
    element(
      'div',
      // `not-content` is Starlight's opt-out from its Markdown content styles.
      { className: ['mermaid-figure', 'not-content'] },
      [
        element(
          'pre',
          { className: ['mermaid'], 'data-diagram': source },
          [],
          [{ type: 'text', value: source }],
        ),
        element('button', enlargeButtonAttributes(label), []),
        // The fence itself, hidden: Starlight's Expressive Code renders it, and
        // the lightbox's source button shows and hides it (mermaid-lightbox
        // reads a `.mermaid-source` inside the figure).
        element('div', { className: ['mermaid-source'], hidden: true }, [code]),
      ],
    ),
    {
      type: 'paragraph',
      data: { hProperties: { className: ['mermaid-caption', 'not-content'] } },
      children: [
        { type: 'text', value: `${article} ` },
        { type: 'link', url: docUrl, children: typeText },
        { type: 'text', value: ' in ' },
        {
          type: 'link',
          url: 'https://mermaid.js.org/intro/',
          children: [{ type: 'text', value: 'Mermaid' }],
        },
      ],
    },
  ];
}

/** Every `mermaid` code node under `node`, with the parent that holds it, in document order. */
function collect(
  node: Root | Parent,
  found: { parent: Parent; code: Code }[] = [],
): { parent: Parent; code: Code }[] {
  for (const child of node.children) {
    if (child.type === 'code' && child.lang === 'mermaid') {
      found.push({ parent: node, code: child });
    } else if ('children' in child) {
      collect(child as Parent, found);
    }
  }
  return found;
}

/**
 * Replace each valid ```mermaid fence with a `<pre class="mermaid">` that
 * mermaid.js renders on the client (see `client/theme.ts`), wrapped with its
 * lightbox Enlarge button in a `.mermaid-figure`, and a generic caption
 * generated from the diagram's type. The fence itself moves into the figure, in
 * a hidden `.mermaid-source` wrapper, so Starlight highlights it like any code
 * block and the lightbox's source button reveals it under the diagram. A fence that does not parse is left alone and renders as an ordinary
 * code block (the docs show broken examples on purpose). The raw source is
 * stashed in `data-diagram` so the theme toggle can re-render diagrams without
 * a reload.
 *
 * Re-expressed from the starter's Sätteri plugin (`src/plugins/mermaid.ts` in
 * jasonworden/astro-mermaid-starter@4dfc151): the markup is built from mdast
 * nodes with `hName`/`hProperties`, so remark-rehype escapes the source in both
 * places, and the caption is generated here rather than hand-written. Unlike
 * the starter, this one is async, to ask mermaid.js whether the diagram parses.
 */
export function remarkMermaidFigures(
  options: MermaidFiguresOptions = {},
): Transformer<Root> {
  const isValid = options.isValid ?? validatesWithMermaidJS;
  return async (tree) => {
    const found = collect(tree);
    const valid: boolean[] = [];
    // One at a time: each check can load mermaid.js's parser for the diagram's type.
    for (const { code } of found) valid.push(await isValid(code.value));
    // Last first, so a replacement never moves a node still to be handled.
    for (let i = found.length - 1; i >= 0; i--) {
      if (!valid[i]) continue;
      const { parent, code } = found[i];
      parent.children.splice(
        parent.children.indexOf(code),
        1,
        ...(figureNodes(code) as Parent['children']),
      );
    }
  };
}
