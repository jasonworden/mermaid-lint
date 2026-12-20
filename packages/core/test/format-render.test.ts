import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatBlockBody } from '../src/format.js';
import { detectDiagramType } from '../src/type-detect.js';

/**
 * fmt's promise is that a formatted diagram renders exactly as the original.
 * This renders every fixture the formatter changes before and after
 * formatting, with mermaid in jsdom and the same render id, and compares the
 * SVGs.
 *
 * How each diagram type is compared. A type the formatter lays out needs one
 * entry here, keyed by its header keyword (what `detectDiagramType` returns):
 *
 * - `exact`: the renders are deterministic, so the SVGs must match byte for
 *   byte.
 * - `numbers`: the renders vary run to run (sequence diagrams number their
 *   actor lines, and class, block and sankey diagrams their node ids, from a
 *   counter that survives between renders), so every number is masked before
 *   comparing. The original is rendered once first to warm the type up (an
 *   architecture diagram's first render numbers one id fewer than the
 *   rest), and once more after as a control: if even that pair differs once
 *   masked, the type is not comparable and the test fails, rather than
 *   passing on a comparison that proves nothing.
 *
 * A fixture whose type has no entry fails if the formatter changes it, so a
 * newly formatted type cannot ship without its render check.
 */
const RENDER_CHECKS: Record<string, 'exact' | 'numbers'> = {
  flowchart: 'exact',
  graph: 'exact',
  stateDiagram: 'exact',
  'stateDiagram-v2': 'exact',
  sequenceDiagram: 'numbers',
  classDiagram: 'numbers',
  'classDiagram-v2': 'numbers',
  block: 'numbers',
  'block-beta': 'numbers',
  erDiagram: 'exact',
  C4Context: 'exact',
  C4Container: 'exact',
  C4Component: 'exact',
  C4Dynamic: 'exact',
  C4Deployment: 'exact',
  requirementDiagram: 'exact',
  gantt: 'exact',
  journey: 'exact',
  pie: 'exact',
  gitGraph: 'exact',
  quadrantChart: 'exact',
  xychart: 'exact',
  'xychart-beta': 'exact',
  sankey: 'numbers',
  'sankey-beta': 'numbers',
  packet: 'exact',
  'packet-beta': 'exact',
  'architecture-beta': 'numbers',
  architecture: 'numbers',
  'radar-beta': 'exact',
  radar: 'exact',
  info: 'exact',
  timeline: 'exact',
  'cynefin-beta': 'exact',
  'wardley-beta': 'exact',
  'usecase-beta': 'exact',
  'agentflow-beta': 'exact',
  agentflow: 'exact',
  zenuml: 'exact',
  'swimlane-beta': 'exact',
};

const lines = (...ls: string[]) => ls.join('\n');

/**
 * Diagrams that hold text whose whitespace the formatter must leave alone:
 * quoted labels continued over lines, accessibility descriptions, notes. The
 * parity fixtures have none of these.
 */
const TEXT_FIXTURES: [string, string][] = [
  [
    'flowchart multi-line quoted label',
    lines(
      'flowchart TD',
      'A["first line',
      '      second line  "] --> B',
      'subgraph S [title]',
      'B --> C["one',
      '   two"]',
      'end',
    ),
  ],
  [
    'flowchart accDescr block',
    lines(
      'flowchart LR',
      'accTitle: Title',
      'accDescr {',
      '   indented   description',
      '      deeper',
      '}',
      'A --> B',
    ),
  ],
  [
    'state multi-line note',
    lines(
      'stateDiagram',
      'state Outer {',
      '[*] --> A',
      'note right of A',
      '   keep   this',
      '      and this',
      'end note',
      '}',
    ),
  ],
  [
    'sequence nested blocks',
    lines(
      'sequenceDiagram',
      'box Aqua Team',
      'participant A',
      'participant B',
      'end',
      'critical connect',
      'A->>B: open',
      'option timeout',
      'par one',
      'A->>B: a',
      'and two',
      'B->>A: c',
      'end',
      'end',
    ),
  ],
  // Trailing whitespace after a subgraph header makes mermaid generate the
  // subgraph's id (`subGraph0`), so `B --> S` links a separate node S (#283).
  [
    'flowchart subgraph id followed by spaces',
    lines('flowchart TD', 'subgraph S  ', 'A', 'end', 'B --> S'),
  ],
  // gantt and journey read a keyword's argument to the end of the line: a
  // title or section keeps its trailing spaces in the SVG, an axisFormat in
  // every tick, and `todayMarker off  ` draws the marker.
  [
    'gantt keywords followed by spaces',
    lines(
      'gantt',
      'title A Gantt Diagram  ',
      'dateFormat YYYY-MM-DD ',
      'axisFormat %m/%d  ',
      'todayMarker off  ',
      '',
      '',
      'section Section  ',
      '  A task :a1, 2014-01-01, 30d  ',
      '  Another task :after a1, 20d\t',
    ),
  ],
  [
    'journey title and sections followed by spaces',
    lines(
      'journey',
      'title My working day  ',
      'section Go to work  ',
      '  Make tea: 5: Me  ',
      '',
      '',
      'section Go home\t',
      '  Sit down: 3: Me ',
    ),
  ],
  [
    'pie multi-line quoted label',
    lines(
      'pie',
      'title Pets  ',
      '"Dogs  ',
      '   and more  " : 3',
      '"Cats" : 2  ',
    ),
  ],
  // A whitespace-only line stops a sankey diagram rendering at all, so the
  // padded and scrambled variants never render; this one does.
  [
    'sankey rows followed by spaces',
    lines('sankey', 'A,B,10  ', '', '', 'B,C,5\t'),
  ],
  [
    'sankey multi-line quoted field',
    lines('sankey-beta', '"multi  ', 'line  ",B,10  ', '', '', 'B,C,5  '),
  ],
  // A bare keyword or an event with no text reads the next line, leading
  // whitespace included, as its argument.
  [
    'timeline event and section with no text',
    lines(
      'timeline',
      'section',
      '   Early',
      '2002 :',
      '   LinkedIn',
      '2004 : b',
    ),
  ],
  // The shared rule lexer skips a `---` block anywhere, and counts its
  // closer only at the start of a line.
  [
    'pie hidden --- block',
    lines('pie', '---', 'title: Hidden', '---', '"A" : 1'),
  ],
  // A gantt `call` reads its arguments across lines.
  [
    'gantt call arguments over lines',
    lines(
      'gantt',
      'dateFormat YYYY-MM-DD',
      'a : id1, 2024-01-01, 1d',
      'click id1 call f(1,',
      '   2)',
    ),
  ],
  // An edge label left open reads on into the next line.
  [
    'flowchart edge label over lines',
    lines(
      'flowchart TB',
      'A -- first',
      '   second --> B',
      'C -->|one',
      '  two| D',
    ),
  ],
  // xychart leaves a statement's context one line break at a time.
  [
    'xychart blank lines after a context',
    lines('xychart', 'x-axis A; line [1]; line [2]', '', '', 'title Q1'),
  ],
  // A style list's trailing blank carries it on into the next line.
  [
    'swimlane style list over lines',
    lines(
      'swimlane-beta',
      'subgraph S',
      'a --> b',
      'end',
      'style a fill:#f00, ',
      'stroke:#0f0',
      'classDef c fill:#00f, ',
      '  color:#fff',
      'class b c',
    ),
  ],
  // mermaid keeps a linkStyle's trailing spaces in the edge's style.
  [
    'flowchart linkStyle followed by spaces',
    lines(
      'flowchart TD',
      'subgraph S',
      'A --> B',
      'linkStyle 0 stroke:#f00  ',
      'end',
    ),
  ],
];

// The parity fixtures, plus fixtures/format: diagrams written to exercise the
// formatter's own constructs in each type it lays out.
const parity: [string, string][] = [
  'fixtures/parity/valid',
  'fixtures/format',
].flatMap((d) => {
  const dir = join(import.meta.dirname, d);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.mmd'))
    .map((f): [string, string] => [
      f,
      readFileSync(join(dir, f), 'utf8').replace(/\n+$/, ''),
    ]);
});

// Scramble the layout as format.test.ts does — strip or deepen indentation
// and pad with blank lines — so the formatter has real re-indenting to do.
const scramble = (body: string) =>
  body
    .split('\n')
    .map((l, i) => (i % 2 ? `\t${l.trimStart()}  ` : l.trim()))
    .join('\n\n\n');

// Pad every line with trailing whitespace and blank lines, keeping the
// indentation: all the types fmt does not re-indent have to clean up.
const pad = (body: string) =>
  `\n${body
    .split('\n')
    .map((l, i) => `${l}${i % 2 ? '\t' : '   '}`)
    .join('\n\n \n')}\n\n`;

/** `[name, body, scrambled]`: an unscrambled fixture must render. */
const CASES: [string, string, boolean][] = [
  ...parity,
  ...TEXT_FIXTURES,
].flatMap(([name, body]): [string, string, boolean][] => [
  [name, body, false],
  [`${name} (scrambled)`, scramble(body), true],
  [`${name} (padded)`, pad(body), true],
]);

type Mermaid = {
  render(id: string, text: string): Promise<{ svg: string }>;
};
let mermaid: Mermaid;

/**
 * Rendering needs far more DOM than parsing, so copy every `window` property
 * jsdom has onto `globalThis`, and stub the text measurement jsdom lacks.
 */
beforeAll(async () => {
  const { JSDOM } = await import('jsdom');
  // A real URL, not jsdom's default opaque origin: the copy below reads
  // window.localStorage, which throws for an opaque origin. Node 25+ has its
  // own localStorage global, so the copy skips it there; Node 22/24 don't.
  const { window } = new JSDOM('<!DOCTYPE html><body></body>', {
    pretendToBeVisual: true,
    url: 'http://localhost/',
  });
  for (const key of Object.getOwnPropertyNames(window)) {
    if (key in globalThis) continue;
    Object.defineProperty(globalThis, key, {
      value: (window as unknown as Record<string, unknown>)[key],
      writable: true,
      configurable: true,
    });
  }
  for (const key of ['window', 'document'] as const) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? window : window.document,
      writable: true,
      configurable: true,
    });
  }
  const svgProto = window.SVGElement.prototype as unknown as Record<
    string,
    unknown
  >;
  svgProto.getBBox = function (this: Element) {
    const len = this.textContent?.length ?? 0;
    return { x: 0, y: 0, width: len * 8, height: 16 };
  };
  svgProto.getComputedTextLength = function (this: Element) {
    return (this.textContent?.length ?? 0) * 8;
  };
  // architecture-beta lays out with cytoscape, which draws on a canvas jsdom
  // does not have. A context whose every method does nothing is enough: the
  // SVG comes from the layout, not from the canvas.
  const inert: object = new Proxy(() => inert, {
    get: () => inert,
    apply: () => inert,
  });
  (
    window.HTMLCanvasElement.prototype as unknown as {
      getContext: () => object;
    }
  ).getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) =>
          key === 'measureText'
            ? () => ({ width: 10 })
            : typeof key === 'string' && /^(?:get|create)/.test(key)
              ? () => inert
              : () => undefined,
        set: () => true,
      },
    );
  const mod = await import('mermaid');
  mermaid = mod.default as unknown as Mermaid;
  (mod.default as { initialize(c: object): void }).initialize({
    startOnLoad: false,
    securityLevel: 'loose',
  });
}, 60_000);

/**
 * Renders with a fixed id, or returns null when mermaid can't render it.
 * `Math.random` is reseeded for every render: some shapes (state notes, for
 * one) are drawn with random curve points.
 */
async function render(text: string): Promise<string | null> {
  const random = Math.random;
  let seed = 1;
  Math.random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  try {
    return (await mermaid.render('fmt-render', text)).svg;
  } catch {
    return null;
  } finally {
    Math.random = random;
  }
}

const maskNumbers = (svg: string) => svg.replace(/-?\d+(?:\.\d+)?/g, '#');

/**
 * Where two renders first differ, with some context, or null when they match.
 * A whole SVG is too long to read in a failure message.
 */
function firstDifference(a: string | null, b: string | null): string | null {
  if (a === b) return null;
  if (a === null || b === null)
    return `rendered: ${a !== null} vs ${b !== null}`;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const at = (s: string) => s.slice(Math.max(0, i - 60), i + 60);
  return `at offset ${i}:\n  before: …${at(a)}…\n  after:  …${at(b)}…`;
}

describe('formatting never changes the render', () => {
  it('every type the formatter changes has a render check', () => {
    const unchecked = CASES.filter(
      ([, body]) =>
        formatBlockBody(body) !== body &&
        !Object.hasOwn(RENDER_CHECKS, detectDiagramType(body)),
    ).map(([name, body]) => `${name} (${detectDiagramType(body)})`);
    expect(unchecked).toEqual([]);
  });

  it('every render check is exercised by a fixture', () => {
    const exercised = new Set(
      CASES.filter(([, body]) => formatBlockBody(body) !== body).map(
        ([, body]) => detectDiagramType(body),
      ),
    );
    expect(Object.keys(RENDER_CHECKS).filter((t) => !exercised.has(t))).toEqual(
      [],
    );
  });

  const checked = CASES.filter(([, body]) =>
    Object.hasOwn(RENDER_CHECKS, detectDiagramType(body)),
  );

  // A type whose every case declines to render (scrambled ones may) would
  // pass without a single comparison, so check that each was compared once.
  const compared = new Set<string>();
  let ran = 0;
  afterAll(() => {
    if (ran < checked.length) return; // a filtered run
    expect(
      Object.keys(RENDER_CHECKS).filter((t) => !compared.has(t)),
      'types never compared on a render',
    ).toEqual([]);
  });

  it.each(checked)('%s', async (_name, body, scrambled) => {
    ran++;
    const formatted = formatBlockBody(body);
    if (formatted === body) return;
    const type = detectDiagramType(body);
    if (RENDER_CHECKS[type] === 'numbers') await render(body);
    const before = await render(body);
    // A scrambled layout can be one mermaid rejects (trailing spaces after
    // some statements are a parse error); there is no render to keep.
    if (scrambled && before === null) return;
    expect(before, 'the fixture does not render').not.toBeNull();
    const after = await render(formatted);
    compared.add(type);
    if (RENDER_CHECKS[type] === 'exact') {
      expect(firstDifference(before, after)).toBeNull();
      return;
    }
    const control = await render(body);
    const mask = (svg: string | null) => svg && maskNumbers(svg);
    expect(
      firstDifference(mask(before), mask(control)),
      'the control render differs even with numbers masked',
    ).toBeNull();
    expect(firstDifference(mask(before), mask(after))).toBeNull();
  });
});
