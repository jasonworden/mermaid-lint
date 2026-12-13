// @vitest-environment node
import { createHighlighter } from 'shiki';
import bundled from 'shiki/langs/mermaid.mjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mermaidGrammar } from '../src/mermaid/mermaid-grammar.mjs';

type Highlighter = Awaited<ReturnType<typeof createHighlighter>>;

let ours: Highlighter;
let stock: Highlighter;

/** Each token's text and colour, without whitespace-only tokens. */
const tokens = (highlighter: Highlighter, code: string) =>
  highlighter
    .codeToTokensBase(code, { lang: 'mermaid', theme: 'github-light' })
    .flat()
    .filter((token) => token.content.trim())
    .map((token) => ({ text: token.content.trim(), color: token.color }));

const colours = (code: string) =>
  new Set(tokens(ours, code).map((token) => token.color));
const colourOf = (code: string, text: string) =>
  tokens(ours, code).find((token) => token.text === text)?.color;

beforeAll(async () => {
  ours = await createHighlighter({
    themes: ['github-light'],
    langs: [mermaidGrammar],
  });
  stock = await createHighlighter({ themes: ['github-light'], langs: bundled });
});

describe('Mermaid grammar', () => {
  const timeline = [
    'timeline TD',
    '  title mermaid-lint',
    '  section Early',
    '  v0.1 : CLI + core Markdown extraction',
    '  v0.5 : Rust WASM fast path : parity harness',
    '       : a third event',
  ].join('\n');

  it('leaves a timeline plain in the bundled grammar, which is why this one exists', () => {
    expect(
      new Set(tokens(stock, timeline).map((token) => token.color)).size,
    ).toBe(1);
  });

  it('colours the parts of a timeline differently', () => {
    const keyword = colourOf(timeline, 'timeline');
    const period = colourOf(timeline, 'v0.1');
    const event = colourOf(timeline, 'CLI + core Markdown extraction');
    expect(new Set([keyword, period, event]).size).toBe(3);
    expect(colourOf(timeline, 'title')).toBe(keyword);
    expect(colourOf(timeline, 'section')).toBe(keyword);
    expect(colourOf(timeline, 'v0.5')).toBe(period);
    expect(colourOf(timeline, 'parity harness')).toBe(event);
    expect(colourOf(timeline, 'a third event')).toBe(event);
  });

  it.each([
    [
      'kanban',
      'kanban\n  todo[To do]\n    t1[Write the post]@{ priority: "High" }',
    ],
    ['block', 'block-beta\n  columns 3\n  a["Start"] b c\n  a --> b'],
    [
      'packet',
      'packet-beta\n  title TCP\n  0-15: "Source Port"\n  16-31: "Destination Port"',
    ],
    [
      'sankey',
      'sankey-beta\n  "Wind","Electricity",289.4\n  "Coal","Electricity",50',
    ],
    [
      'radar',
      'radar-beta\n  title Skills\n  axis a["Speed"], b["Power"]\n  curve c{1, 2}',
    ],
    ['treemap', 'treemap-beta\n  "Fruit"\n    "Apples": 30\n    "Pears": 12'],
    ['zenuml', 'zenuml\n  title Order\n  Alice->Bob: "Hello"'],
    [
      'C4Context',
      'C4Context\n  title Banking\n  Person(customer, "Customer", "A user")',
    ],
    [
      'architecture',
      'architecture\n  title Infra\n  group api(cloud)[API]\n  service db(database)[Database] in api',
    ],
    [
      'venn',
      'venn-beta\n  title Overlap\n  set A["Alpha"]: 10\n  set B["Beta"]: 8',
    ],
    [
      'ishikawa',
      'ishikawa-beta\n  title Late release\n  cause["Flaky tests"]: 3',
    ],
    [
      'a type Mermaid adds later',
      'newchart-beta\n  title Example\n  item["One"]: 1',
    ],
  ])(
    'colours a %s diagram, which the bundled grammar leaves plain',
    (_type, code) => {
      expect(
        new Set(tokens(stock, code).map((token) => token.color)).size,
      ).toBe(1);
      expect(colours(code).size).toBeGreaterThanOrEqual(3);
    },
  );

  it('colours the opening keyword of a type without a rule like one with a rule', () => {
    const keyword = colourOf('flowchart LR\n  A --> B', 'flowchart');
    expect(colourOf('kanban\n  todo[To do]', 'kanban')).toBe(keyword);
    expect(colourOf('treeView-beta\n  "src"', 'treeView-beta')).toBe(keyword);
  });

  it('colours the ids, brackets and labels of a kanban board differently', () => {
    const kanban =
      'kanban\n  todo[To do]\n    a[Draft gallery page]\n  done[Done]';
    const id = colourOf(kanban, 'todo');
    const bracket = colourOf(kanban, '[');
    const label = colourOf(kanban, 'To do');
    expect(new Set([id, bracket, label]).size).toBe(3);
    expect(colourOf(kanban, 'a')).toBe(id);
    expect(colourOf(kanban, 'Draft gallery page')).toBe(label);
    expect(colourOf(kanban, 'kanban')).toBe(bracket);
  });

  it("doesn't take a front matter line for a diagram type", () => {
    const code =
      '---\ntitle: My diagram\n---\nflowchart LR\n  A["start"] --> B';
    expect(tokens(ours, code)).toEqual(tokens(stock, code));
  });

  it.each([
    'flowchart LR\n  A["start"] -->|yes| B{"done?"}',
    'sequenceDiagram\n  participant A\n  A->>B: hello',
    'xychart-beta horizontal\n  title "Sales"\n  x-axis [a, b]\n  bar [1, 2]',
    'mindmap\n  root\n    leaf',
  ])(
    'highlights a type the bundled grammar covers exactly as before: %s',
    (code) => {
      expect(tokens(ours, code)).toEqual(tokens(stock, code));
    },
  );
});
