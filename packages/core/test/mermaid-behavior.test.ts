import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_TYPE_INFO,
  KNOWN_DIAGRAM_TYPES,
} from '../src/explain/diagram-types.js';
import { EMBED_CONFIG_SECTIONS } from '../src/semantic/rules/embedded.js';
import { detectDiagramType } from '../src/type-detect.js';
import { validateWithMermaidJS as validateWithBundled } from '../src/validate.js';
import { validateWithMermaidJS as validateWith12 } from './helpers/legacy.js';

// These assertions pin *Mermaid's* behavior, not ours. If a mermaid bump
// changes any of them, the suppression design's assumptions have shifted and
// this file is where that surfaces. See
// docs/superpowers/specs/2026-07-24-suppression-directives-design.md.
//
// Which mermaid: both. The contracts every run depends on (each documented
// type parses, an own-line `%%` comment is accepted everywhere, a trailing one
// is not) run on each major in turn. Every other probe reads mermaid 12 and
// mermaid 13 together:
//
// - `validateWithMermaidJS` below returns mermaid 12's result and fails unless
//   mermaid 13's verdict is the same, so a line or message a test asserts pins
//   12, and its verdict pins 13 too.
// - The db readers (`treemapRoot`, `kanbanNodes`, `vennSubsets`,
//   `treeViewEdges`, `ishikawaTree`, and `flowFacts` and `railroadRules`
//   further down) read mermaid 12's db and mermaid 13's model (what `prepare`
//   returns), bring both to one shape, and fail unless they agree or 13 gives
//   exactly the `on13` value the test names.
//
// Where 13 differs, the test says so: kanban columns that share an id fold
// into one, and an agentflow node that reuses a flow's id is not drawn (both
// `on13`). Not pinned on 13, each for a reason:
//
// - Content before frontmatter ("rejects content before frontmatter in jison
//   grammars only", "blames the stray `---`"): mermaid 13 accepts it and draws
//   the frontmatter, so these facts stand behind `frontmatter-must-be-first`'s
//   mermaid 12 message (on 13 it is off by default) and the
//   `frontmatter-not-first` translation, mermaid 12 only. They call
//   `validateWith12`; 13's side is in "mermaid 13 behavior behind the
//   semantic rules".
// - Error messages and lines: only mermaid 12's pipeline translates and maps
//   them. mermaid 13's own are pinned in `validate13.test.ts`.
//
// The `describe` "mermaid 13 behavior behind the semantic rules" pins what
// only mermaid 13 does that a rule's message stands on, and the last one, "...
// behind four rule messages, on both majors", what four messages say each
// major draws.

// Types only mermaid 13 bundles, held on 13 alone.
const DIAGRAMS_13: Record<string, string> = {
  json: 'json\n{"a": [1, 2]}',
  'json-beta': 'json-beta\n{"a": 1}',
  yaml: 'yaml\na:\n  - 1',
  'yaml-beta': 'yaml-beta\na: 1',
  zenuml: 'zenuml\n  Alice->Bob: Hi',
};

const DIAGRAMS: Record<string, string> = {
  flowchart: 'flowchart LR\n  A[Start] --> B[End]',
  graph: 'graph LR\n  A --> B',
  sequenceDiagram: 'sequenceDiagram\n  Alice->>Bob: Hi',
  classDiagram: 'classDiagram\n  class Animal',
  'stateDiagram-v2': 'stateDiagram-v2\n  [*] --> Still',
  erDiagram: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
  pie: 'pie\n  "A" : 40',
  gitGraph: 'gitGraph\n  commit',
  mindmap: 'mindmap\n  root((mindmap))\n    A',
  timeline: 'timeline\n  title History\n  2002 : Item',
  'block-beta': 'block-beta\n  columns 1\n  A',
  'packet-beta': 'packet-beta\n  0-15: "Src"',
  journey: 'journey\n  title My day\n  section Go\n    Wake: 5: Me',
  gantt: 'gantt\n  title A\n  section S\n  Task :a1, 2014-01-01, 30d',
  quadrantChart:
    'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]',
  requirementDiagram:
    'requirementDiagram\n  requirement test_req {\n  id: 1\n  text: the test\n  risk: high\n  verifymethod: test\n  }',
  C4Context: 'C4Context\n  title X\n  Person(a, "A")',
  'sankey-beta': 'sankey-beta\nA,B,10',
  'xychart-beta':
    'xychart-beta\n  x-axis [a, b]\n  y-axis "v" 0 --> 10\n  bar [1, 2]',
  'architecture-beta': 'architecture-beta\n  group api(cloud)[API]',
  kanban: 'kanban\n  Todo\n    task[A]',
  'radar-beta': 'radar-beta\n  axis a, b\n  curve c{1, 2}',
  eventmodeling: 'eventmodeling\n  tf 1\n  ui Screen ->> 1',
  'treemap-beta': 'treemap-beta\n"A"\n  "B": 10',
  'venn-beta': 'venn-beta\n  set A\n  set B',
  'ishikawa-beta': 'ishikawa-beta\n  Problem\n    Cause A\n      Sub cause',
  'wardley-beta': 'wardley-beta\n  title Map\n  component User [0.9, 0.5]',
  'treeView-beta': 'treeView-beta\n  "root"\n    "child"',
  'swimlane-beta':
    'swimlane-beta LR\n  subgraph sales [Sales]\n    lead[Qualify]\n  end',
  'railroad-beta':
    'railroad-beta\n  digit = choice(terminal("0"), terminal("1")) ;',
  'railroad-ebnf-beta': 'railroad-ebnf-beta\n  digit = "0" | "1" ;',
  'railroad-abnf-beta': 'railroad-abnf-beta\n  digit = "0" / "1" ;',
  'railroad-peg-beta': 'railroad-peg-beta\n  digit <- "0" / "1" ;',
  'cynefin-beta': 'cynefin-beta\n  complex\n    "Investigate root cause"',
  'usecase-beta': 'usecase-beta\n  actor Customer\n  Customer --> Checkout',
  agentflow: 'agentflow TB\n  a["A"] --> b["B"]',
  'agentflow-beta': 'agentflow-beta TB\n  a["A"] --> b["B"]',
};

const DIRECTIVE = '%% mermaid-lint-disable-next-line duplicate-ids: probe';

interface Mermaid13 {
  parse(text: string, options: object): Promise<{ warnings: unknown[] }>;
  prepare(text: string): Promise<{ parse: { model: unknown } }>;
  renderSync(
    text: string,
    options: { id: string },
  ): { svg: string; warnings: { code: string; range?: unknown }[] };
}

let mermaid13: Promise<Mermaid13> | undefined;

/** The bundled mermaid 13, created once. */
function bundled13(): Promise<Mermaid13> {
  mermaid13 ??= import('mermaid').then((mod) =>
    (mod as unknown as { createMermaid(): Mermaid13 }).createMermaid(),
  );
  return mermaid13;
}

/** The model mermaid 13 derives from a body: its counterpart of 12's db. */
async function model13<T>(body: string): Promise<T> {
  expect((await validateWithBundled(body)).ok, body).toBe(true);
  return (await (await bundled13()).prepare(body)).parse.model as T;
}

/** The SVG mermaid 13 draws for a body. */
async function svg13(body: string): Promise<string> {
  const mermaid = await bundled13();
  await mermaid.prepare(body);
  return mermaid.renderSync(body, { id: 'probe' }).svg;
}

/**
 * An SVG with each `<style>` element cut out, by position: every element is
 * dropped whole, and an unclosed one takes the rest of the text with it.
 */
function withoutStyleElements(svg: string): string {
  const CLOSE = '</style>';
  let out = '';
  let at = 0;
  for (;;) {
    const open = svg.indexOf('<style', at);
    if (open === -1) return out + svg.slice(at);
    out += svg.slice(at, open);
    const close = svg.indexOf(CLOSE, open);
    if (close === -1) return out;
    at = close + CLOSE.length;
  }
}

/** The texts mermaid 13 draws for a body, its stylesheet left out. */
async function drawn13(body: string): Promise<string[]> {
  const svg = withoutStyleElements(await svg13(body));
  return [...svg.matchAll(/>([^<>]+)</g)]
    .map((m) => m[1].trim())
    .filter((text) => text !== '');
}

/** The warnings mermaid 13's `parse` returns for a body it accepts. */
async function parseWarnings13(body: string): Promise<unknown[]> {
  return (await (await bundled13()).parse(body, {})).warnings;
}

/**
 * mermaid 12's verdict on a body, checked against mermaid 13's, which must be
 * the same. Returns 12's result, so whatever a test asserts on it (a line, a
 * message) pins 12, and its verdict pins 13 too. A probe whose verdict
 * differs on 13 calls `validateWith12` and says why.
 */
async function validateWithMermaidJS(
  body: string,
): ReturnType<typeof validateWith12> {
  const r12 = await validateWith12(body);
  const r13 = await validateWithBundled(body);
  expect(r13.ok, `mermaid 13 verdict: ${body}`).toBe(r12.ok);
  return r12;
}

/**
 * Reach past the verdict to a diagram's own db. `validateWithMermaidJS` reports
 * only whether a body parsed, and several rules below turn on the *shape*
 * Mermaid derived from it instead. The leading call is load-bearing beyond its
 * assertion: it is what installs the jsdom window mermaid needs at import time,
 * so it must stay ahead of the dynamic import.
 */
async function probeDb<T>(body: string): Promise<T> {
  expect((await validateWithMermaidJS(body)).ok).toBe(true);
  const { default: mermaid } = await import('mermaid-12');
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(body);
  return diagram.db as T;
}

/**
 * Read one fact from both majors: mermaid 12's db and mermaid 13's model,
 * each brought to the same shape. mermaid 13 must derive what 12 does, or,
 * where it is known to differ, exactly `on13`. Returns mermaid 12's value, so
 * the assertions after it pin 12 and, through this check, 13 too.
 */
async function onBoth<T>(
  body: string,
  read12: (body: string) => Promise<T>,
  read13: (body: string) => Promise<T>,
  on13?: T,
): Promise<T> {
  const v12 = await read12(body);
  const v13 = await read13(body);
  expect(v13, `mermaid 13: ${body}`).toEqual(on13 === undefined ? v12 : on13);
  return v12;
}

interface ProbeNode {
  name: string;
  value?: number;
  children?: ProbeNode[];
}

interface Model13TreemapNode {
  type: string;
  name: string;
  value?: number;
  children: Model13TreemapNode[];
}

/**
 * The hierarchy Mermaid derived from a treemap-beta body. mermaid 12 hangs
 * the rows under a synthetic root; 13's model lists them as `roots`, and a
 * leaf has an empty list of children rather than none.
 */
async function treemapRoot(body: string): Promise<ProbeNode> {
  const toNode = (n: Model13TreemapNode): ProbeNode => ({
    name: n.name,
    ...(n.value === undefined ? {} : { value: n.value }),
    ...(n.type === 'Leaf' ? {} : { children: n.children.map(toNode) }),
  });
  const strip = (n: ProbeNode): ProbeNode => ({
    name: n.name,
    ...(n.value === undefined ? {} : { value: n.value }),
    ...(n.children === undefined ? {} : { children: n.children.map(strip) }),
  });
  const root = await onBoth(
    body,
    async (b) =>
      (await probeDb<{ getRoot(): ProbeNode }>(b))
        .getRoot()
        .children?.map(strip) ?? [],
    async (b) =>
      (await model13<{ roots: Model13TreemapNode[] }>(b)).roots.map(toNode),
  );
  return { name: '', children: root };
}

interface ProbeKanbanNode {
  id: string;
  label?: string;
  isGroup: boolean;
}

/**
 * Build a kanban diagram and hand back the node list its renderer is driven
 * from. The kanban rules turn on *which* nodes mermaid emits and under which
 * ids, and `getData` (12) or the model's `items` (13) is where both are
 * decided — a verdict alone would say nothing, since every body below parses
 * clean.
 */
async function kanbanNodes(body: string, on13?: string[]): Promise<string[]> {
  return onBoth(
    body,
    async (b) =>
      (await probeDb<{ getData(): { nodes: ProbeKanbanNode[] } }>(b))
        .getData()
        .nodes.map(
          (n) => `${n.isGroup ? 'column' : 'card'} ${n.id}=${n.label ?? ''}`,
        ),
    async (b) =>
      (
        await model13<{
          items: { id: string; label: string; isColumn: boolean }[];
        }>(b)
      ).items.map(
        (n) => `${n.isColumn ? 'column' : 'card'} ${n.id}=${n.label}`,
      ),
    on13,
  );
}

/**
 * Build a venn-beta diagram and hand back its subset list. Every venn rule
 * turns on what `addSubsetData` pushed (12), or the model's `subsets` (13) —
 * the identifiers after normalization and the size after defaulting — and
 * none of that is visible in a verdict, since every body below parses clean.
 */
async function vennSubsets(body: string, on13?: string[]): Promise<string[]> {
  type Subset = { sets: string[]; size: number };
  const show = (list: Subset[]) =>
    list.map((s) => `${s.sets.join(',')}=${s.size}`);
  return onBoth(
    body,
    async (b) =>
      show((await probeDb<{ getSubsetData(): Subset[] }>(b)).getSubsetData()),
    async (b) => show((await model13<{ subsets: Subset[] }>(b)).subsets),
    on13,
  );
}

interface ProbeTreeViewNode {
  name: string;
  children: ProbeTreeViewNode[];
}

/**
 * Flatten the hierarchy Mermaid derived from a treeView-beta body into
 * `parent > child` edges. The treeView rules turn on which node ends up under
 * which parent, and `getRoot` (12) or the model's `roots` (13) is where that
 * is decided; a verdict alone would say nothing, since every body below but
 * one parses clean. The synthetic `/` root mermaid 12 always seeds the stack
 * with is the parent of the top level; 13 has none, so one is put back.
 */
async function treeViewEdges(body: string, on13?: string[]): Promise<string[]> {
  const edges = (root: ProbeTreeViewNode): string[] => {
    const out: string[] = [];
    const walk = (node: ProbeTreeViewNode): void => {
      for (const child of node.children) {
        out.push(`${node.name} > ${child.name}`);
        walk(child);
      }
    };
    walk(root);
    return out;
  };
  return onBoth(
    body,
    async (b) =>
      edges((await probeDb<{ getRoot(): ProbeTreeViewNode }>(b)).getRoot()),
    async (b) =>
      edges({
        name: '/',
        children: (await model13<{ roots: ProbeTreeViewNode[] }>(b)).roots,
      }),
    on13,
  );
}

interface ProbeIshikawaNode {
  text: string;
  children: ProbeIshikawaNode[];
}

interface Model13IshikawaCause {
  text: string;
  causes: Model13IshikawaCause[];
}

/**
 * The tree mermaid derived from an ishikawa-beta body, flattened to
 * `depth:text` lines. The ishikawa rules turn on which node ends up under
 * which parent, and `IshikawaDB.addNode` (12) resolves that differently from
 * the other indentation-based types — so a verdict says nothing here, and the
 * shape is the whole point. mermaid 13's model names the root `effect` and
 * every child list `causes`.
 */
async function ishikawaTree(body: string, on13?: string[]): Promise<string[]> {
  const walk = (node: ProbeIshikawaNode, depth: number): string[] => [
    `${depth}:${node.text}`,
    ...node.children.flatMap((child) => walk(child, depth + 1)),
  ];
  const fromCause = (c: Model13IshikawaCause): ProbeIshikawaNode => ({
    text: c.text,
    children: c.causes.map(fromCause),
  });
  return onBoth(
    body,
    async (b) => {
      const root = (
        await probeDb<{ getRoot(): ProbeIshikawaNode | undefined }>(b)
      ).getRoot();
      return root === undefined ? [] : walk(root, 1);
    },
    async (b) => {
      const model = await model13<{
        effect?: { text: string };
        causes: Model13IshikawaCause[];
      }>(b);
      if (model.effect === undefined) return [];
      return walk(
        { text: model.effect.text, children: model.causes.map(fromCause) },
        1,
      );
    },
    on13,
  );
}

describe('mermaid behavior contracts', () => {
  describe.each([
    ['mermaid 13 (bundled)', validateWithBundled],
    ['mermaid 12 (legacy)', validateWith12],
  ] as const)('on %s', (_name, validate) => {
    it('parses every diagram type the README claims support for', async () => {
      // The README's "32 diagram types" table is only true as long as the
      // bundled mermaid still recognizes each keyword. Pinned here so a mermaid
      // bump that drops or renames a type fails CI instead of quietly making the
      // docs wrong.
      for (const [type, body] of Object.entries(DIAGRAMS)) {
        const result = await validate(body);
        expect(result.ok, `${type}: ${JSON.stringify(result)}`).toBe(true);
        expect(detectDiagramType(body)).toBe(type);
      }
    }, 30_000);

    it('accepts own-line %% comments in every supported diagram type', async () => {
      for (const [type, body] of Object.entries(DIAGRAMS)) {
        const leading = await validate(`${DIRECTIVE}\n${body}`);
        expect(leading.ok, `${type}: directive as leading line`).toBe(true);

        const lines = body.split('\n');
        const indent = /^\s*/.exec(lines[lines.length - 1])?.[0] ?? '';
        const mid = [
          ...lines.slice(0, -1),
          indent + DIRECTIVE,
          lines[lines.length - 1],
        ].join('\n');
        const midResult = await validate(mid);
        expect(midResult.ok, `${type}: directive mid-diagram`).toBe(true);
      }
    }, 30_000);

    it('rejects trailing %% comments — this is why -disable-line does not exist', async () => {
      // Mermaid requires comments on their own line. A trailing comment breaks
      // the diagram it annotates, so a `-disable-line` form is unimplementable.
      for (const type of ['flowchart', 'graph', 'classDiagram', 'erDiagram']) {
        const body = DIAGRAMS[type];
        const trailing = `${body} %% trailing note`;
        const result = await validate(trailing);
        expect(result.ok, `${type}: trailing comment should NOT parse`).toBe(
          false,
        );
      }
    }, 30_000);
  });

  it('accepts positional radar-beta curves whose length does not match the axes', async () => {
    // The premise of `radar-curve-length-mismatch`: Mermaid leaves the curve
    // undrawn instead of erroring, in both directions. If a bump
    // makes either reject, the parser catches it and the rule is redundant.
    const axes = 'radar-beta\n  axis a, b, c\n';
    expect((await validateWithMermaidJS(`${axes}  curve x{1, 2}`)).ok).toBe(
      true,
    );
    expect(
      (await validateWithMermaidJS(`${axes}  curve x{1, 2, 3, 4}`)).ok,
    ).toBe(true);
  }, 30_000);

  it('rejects an incomplete keyed radar-beta curve, which is why the length rule skips them', async () => {
    // `radar-curve-length-mismatch` deliberately ignores the `{axis: value}`
    // form because Mermaid validates it ("Missing entry for axis b"). If this
    // starts passing, the rule should widen to cover keyed curves too.
    const result = await validateWithMermaidJS(
      'radar-beta\n  axis a, b, c\n  curve x{a: 1}',
    );
    expect(result.ok).toBe(false);
  }, 30_000);

  it('accepts a trailing colon only on the radar-beta header', async () => {
    // Radar's grammar uniquely allows `radar-beta:`, so the type string keeps
    // the colon and every `-beta` suffix test has to tolerate it. Pinned so a
    // bump that adds or drops the form surfaces here.
    expect(
      (await validateWithMermaidJS('radar-beta:\n  axis a, b\n  curve x{1, 2}'))
        .ok,
    ).toBe(true);
    expect(detectDiagramType('radar-beta:\n  axis a, b')).toBe('radar-beta:');
    expect(
      (
        await validateWithMermaidJS(
          'xychart-beta:\n  x-axis [a, b]\n  line [1, 2]',
        )
      ).ok,
    ).toBe(false);
  }, 30_000);

  it('accepts the treemap-beta shapes the treemap rules exist to flag', async () => {
    // Each of these parses clean under the bundled mermaid, which is the whole
    // premise of the treemap rules: they are semantic gaps, not syntax errors
    // the parser already reports. If a bump makes any of them reject, the
    // matching rule is redundant.
    const bodies = {
      'treemap-zero-value': 'treemap-beta\n"Root"\n  "A": 0\n  "B": 10',
      'treemap-no-leaves': 'treemap-beta\n"Root"',
      'treemap-duplicate-sibling': 'treemap-beta\n"Root"\n  "A": 5\n  "A": 10',
      'treemap-branch-with-value': 'treemap-beta\n"Root": 99\n  "A": 5',
    };
    for (const [rule, body] of Object.entries(bodies)) {
      const result = await validateWithMermaidJS(body);
      expect(result.ok, `${rule}: ${JSON.stringify(result)}`).toBe(true);
    }
  }, 30_000);

  it('accepts every treemap-beta row form TREEMAP_ROW_RE has to recognize', async () => {
    // A row the regex misses is a row every treemap rule goes blind on, so the
    // grammar's less obvious corners are pinned here: the separator may be a
    // comma, a leaf's `:::class` trails its value, and a value is a run of
    // digits, `.`, `_`, and `,` rather than a plain number.
    const rows = [
      '"A", 30',
      '"A",30',
      '"A" : 30',
      '"A": 5:::big',
      '"A": 1,000',
      '"A": 1_000',
      '"A": 5.',
      '"A": .5',
      '"A": 1%% trailing comment',
      "'A': 30",
    ];
    for (const row of rows) {
      const result = await validateWithMermaidJS(
        `treemap-beta\n"Root"\n  ${row}`,
      );
      expect(result.ok, `${row}: ${JSON.stringify(result)}`).toBe(true);
    }

    // The mirror image: a leaf whose selector precedes its value is a parse
    // error, so the regex is right to reject that order.
    expect(
      (await validateWithMermaidJS('treemap-beta\n"Root"\n  "A":::big: 5')).ok,
    ).toBe(false);
  }, 30_000);

  it('reads treemap-beta values by dropping group commas, then parsing', async () => {
    // What `treemapValue` reimplements, and the reason `treemap-zero-value`
    // cannot just compare the raw text to "0": `1,000` is a thousand while
    // `1_000` is one, and several spellings of zero are not the digit alone.
    const root = await treemapRoot(
      'treemap-beta\n"Root"\n  "A": 1,000\n  "B": 1_000\n  "C": 0.\n  "D": 0_0',
    );
    expect(root.children?.[0].children?.map((leaf) => leaf.value)).toEqual([
      1000, 1, 0, 0,
    ]);
  }, 30_000);

  it('rejects a negative treemap-beta value, which is why the zero rule is zero-only', async () => {
    // `treemap-zero-value` is deliberately narrower than
    // `sankey-non-positive-value`: sankey accepts `A,B,-5`, but a negative
    // treemap value is a lexer error, so only the zero half is reachable. If
    // this starts passing, the rule should widen to match sankey's.
    const result = await validateWithMermaidJS(
      'treemap-beta\n"Root"\n  "A": -5\n  "B": 10',
    );
    expect(result.ok).toBe(false);
  }, 30_000);

  it('re-parents rows indented under a valued treemap-beta row', async () => {
    // The claim `treemap-branch-with-value` makes, and the one thing parse
    // acceptance alone cannot show. Mermaid types any row carrying a value as
    // a `Leaf` and never pushes it onto its hierarchy stack, so `"A"` lands
    // beside `"Root"` instead of inside it — neither summing the children nor
    // honoring the literal, but silently flattening. `parseTreemapRows`
    // reproduces the same stack, so if this changes both the rule and that
    // parser's notion of "sibling" are wrong.
    const root = await treemapRoot('treemap-beta\n"Root": 99\n  "A": 5');
    expect(root.children?.map((child) => child.name)).toEqual(['Root', 'A']);
    expect(root.children?.[0].children).toBeUndefined();
  }, 30_000);

  it('detects the diagram type past YAML frontmatter', () => {
    // Regression pin for
    // https://github.com/jasonworden/mermaid-lint/issues/122: this returned
    // '---' before the frontmatter skip landed, which made every semantic
    // rule's `appliesTo` reject the block.
    const withFm = '---\ntitle: T\n---\nflowchart LR\n  A --> B';
    expect(detectDiagramType(withFm)).toBe('flowchart');
    expect(detectDiagramType('flowchart LR\n  A --> B')).toBe('flowchart');
  });

  it('rejects content before frontmatter in jison grammars only, which is why #123 still needs a rule', async () => {
    // Through mermaid 11, `mermaid.parse` preprocessed twice and recovered
    // where render preprocessed once and failed, so parse accepted every one
    // of these — see https://github.com/jasonworden/mermaid-lint/issues/123.
    // mermaid 12 parses the once-preprocessed text, and what happens next
    // depends on the grammar: a jison one is handed the stray `---` and rejects
    // it, a Langium one still accepts the body. We can only assert the parse
    // half: render needs CSSOM that jsdom does not provide.
    //
    // Both halves are pinned. If a bump makes the Langium types reject too,
    // parse catches #123 everywhere and frontmatter-must-be-first can go; if
    // the jison types go back to accepting, `withoutRestatements` in
    // validate.ts and the `frontmatter-not-first` translation have nothing
    // left to act on.
    //
    // mermaid 12 only: mermaid 13 accepts all of these and draws the
    // frontmatter (pinned in "mermaid 13 behavior behind the semantic
    // rules"), which is why that translation is for mermaid 12 alone, and the
    // rule is off by default on 13.
    const frontmatter = '---\ntitle: My Diagram\n---\n';
    const ok = async (body: string) => (await validateWith12(body)).ok;

    for (const type of [
      'flowchart',
      'sequenceDiagram',
      'classDiagram',
      'stateDiagram-v2',
      'erDiagram',
      'gantt',
      'mindmap',
    ]) {
      const body = `${frontmatter}${DIAGRAMS[type]}`;
      expect(await ok(body), type).toBe(true);
      expect(await ok(`%% note\n${body}`), type).toBe(false);
      // A bare blank line is enough — which is why frontmatter-must-be-first
      // fires on anything preceding the block, not just non-empty lines.
      expect(await ok(`\n${body}`), type).toBe(false);
    }

    for (const type of [
      'pie',
      'gitGraph',
      'packet-beta',
      'architecture-beta',
      'radar-beta',
      'eventmodeling',
      'wardley-beta',
    ]) {
      const body = `${frontmatter}${DIAGRAMS[type]}`;
      expect(await ok(`%% note\n${body}`), type).toBe(true);
      expect(await ok(`\n${body}`), type).toBe(true);
    }
  }, 20_000);

  it('blames the stray `---` when it rejects content before frontmatter', async () => {
    // `frontmatter-not-first` only translates a failure on the `---` line, and
    // `withoutRestatements` only drops the rule's finding there. Every jison
    // grammar probed blames that line; this pins a few. mermaid 12 only, as
    // above.
    for (const type of ['flowchart', 'sequenceDiagram', 'erDiagram', 'gantt']) {
      const result = await validateWith12(
        `%% note\n---\ntitle: T\n---\n${DIAGRAMS[type]}`,
      );
      expect(result.ok, type).toBe(false);
      if (result.ok) continue;
      expect(result.error.line, type).toBe(2);
      expect(result.error.message, type).toContain(
        'YAML frontmatter must open the diagram',
      );
    }
  }, 20_000);

  it('still rejects unterminated frontmatter, which frontmatter-must-be-first defers to', async () => {
    // The rule stays silent when nothing precedes the `---` because this
    // syntax error already covers it. If a mermaid bump starts accepting an
    // unterminated block, that silence becomes a real gap and this fails.
    const result = await validateWithMermaidJS(
      '---\ntitle: T\nflowchart LR\n  A --> B',
    );
    expect(result.ok).toBe(false);
  }, 20_000);

  it('rejects wardley-beta coordinates above 100, which is why there is no out-of-range rule', async () => {
    // `toPercent` in mermaid's wardleyParser reads a value at or below 1 as a
    // 0-1 fraction and anything above it as a 0-100 percentage, then throws
    // past 100. So no coordinate can sit outside the unit square and still
    // parse, and issue #129's `wardley-coordinate-out-of-range` has nothing
    // left to catch. `wardley-mixed-coordinate-scale` covers the real gap —
    // the silent ambiguity between the two notations. If a bump makes 100.1
    // parse, an out-of-range rule becomes worth having again.
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [0.9, 100.0]'))
        .ok,
    ).toBe(true);
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [0.9, 100.1]'))
        .ok,
    ).toBe(false);
    // 1.5 is not "out of range" — it is 1.5%, which is exactly the ambiguity.
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [0.9, 1.5]'))
        .ok,
    ).toBe(true);
  }, 20_000);

  it('rejects negative and bare-integer wardley-beta coordinates', async () => {
    // `WARDLEY_NUMBER` is /[0-9]+\.[0-9]+/, so a sign never lexes as a
    // coordinate anywhere. A bare integer does lex for `annotations` /
    // `annotation`, whose `CoordinateValue` also accepts an `INT` — it just
    // lands on the range check above instead, which rejects it all the same.
    // This is the other half of why an out-of-range rule is unimplementable,
    // and why the mixed-scale rule only has to classify values as "at or
    // below 1" versus "above 1".
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [-0.2, 0.5]'))
        .ok,
    ).toBe(false);
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [0, 0]')).ok,
    ).toBe(false);
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  component A [0.9, 0.5]\n  annotations [1, 200]',
        )
      ).ok,
    ).toBe(false);
    // Bare integers lex for `annotations`, but [1, 4] passes the range check
    // while [1, 200] fails it. Together, these pin that bare integers do lex.
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  component A [0.9, 0.5]\n  annotations [1, 4]',
        )
      ).ok,
    ).toBe(true);
    expect(
      (await validateWithMermaidJS('wardley-beta\n  component A [0.0, 1.0]'))
        .ok,
    ).toBe(true);
  }, 20_000);

  it('accepts wardley-beta links and evolves naming an undeclared component', async () => {
    // The premise of `wardley-undefined-component`. Mermaid parses both, then
    // drops them without a diagnostic: the renderer filters links whose
    // endpoints have no position, and populateDb skips an `evolve` whose
    // component it cannot find. If either starts rejecting, the parser covers
    // it and the rule is redundant.
    const base = 'wardley-beta\n  component User [0.9, 0.5]\n';
    expect((await validateWithMermaidJS(`${base}  User -> Ghost`)).ok).toBe(
      true,
    );
    expect((await validateWithMermaidJS(`${base}  Ghost -> User`)).ok).toBe(
      true,
    );
    expect((await validateWithMermaidJS(`${base}  evolve Ghost 0.8`)).ok).toBe(
      true,
    );
  }, 20_000);

  it('rejects a wardley-beta pipeline whose parent is undeclared, which is why the rule skips pipeline parents', async () => {
    // `wardley-undefined-component` deliberately ignores the `pipeline <parent>`
    // reference because mermaid validates it itself ("must reference an
    // existing component with coordinates"). If this starts passing, the rule
    // should widen to cover pipeline parents too.
    const result = await validateWithMermaidJS(
      'wardley-beta\n  component Kettle [0.5, 0.6]\n  pipeline Ghost {\n    component Electric [0.63]\n  }',
    );
    expect(result.ok).toBe(false);
  }, 20_000);

  it('accepts a repeated wardley-beta component or anchor name', async () => {
    // The premise of `wardley-duplicate-component`. `WardleyBuilder.addNode`
    // merges by id, and both `component` and `anchor` register under their bare
    // name, so each of these collapses into one node with the last coordinates
    // winning — silently, since nothing rejects. If a bump starts rejecting
    // them, the parser covers it and the rule is redundant.
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  component A [0.9, 0.5]\n  component A [0.3, 0.2]',
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  anchor Foo [0.95, 0.63]\n  component Foo [0.3, 0.2]',
        )
      ).ok,
    ).toBe(true);
  }, 20_000);

  it('rejects a trailing colon on the wardley-beta header, unlike radar-beta', async () => {
    // Radar uniquely allows `radar-beta:`. Wardley does not, so `isWardley`
    // does not strictly need `stripHeaderColon` — it routes through it anyway
    // so the block would not silently fall out of the wardley rules if a bump
    // added the form. Pinned so that bump surfaces here.
    expect(
      (await validateWithMermaidJS('wardley-beta:\n  component A [0.9, 0.5]'))
        .ok,
    ).toBe(false);
  }, 20_000);

  it('accepts the eventmodeling defects the two rules exist to catch', async () => {
    // eventmodeling parses through langium but runs neither its validator nor
    // cross-reference linking at parse time, so both of these are accepted
    // rather than reported. The renderer omits the arrow for the first and
    // leaves the disallowed flow of the second unchecked. If a mermaid bump
    // starts rejecting either, the matching rule (eventmodeling-undefined-frame
    // / -invalid-flow) becomes redundant and this is where that surfaces.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui Screen\n  tf 2 cmd DoIt ->> 99',
        )
      ).ok,
    ).toBe(true);
    // mermaid's own EventModelingValidator forbids an event sourced from a
    // ui frame — evt may only follow cmd — but that validator never runs.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui Screen\n  tf 2 evt ItHappened ->> 1',
        )
      ).ok,
    ).toBe(true);
  }, 20_000);

  it('rejects a repeated eventmodeling frame id, which is why there is no duplicate-frame rule', async () => {
    // That is exactly how the third rule went: mermaid 12.1 added a check that
    // rejects two frames sharing an id before rendering, `tf` and `rf` alike,
    // so `eventmodeling-duplicate-frame-id` could only fire beside this error
    // and was removed. Ids are compared as written — `1` and `01` differ.
    for (const body of [
      'eventmodeling\n  tf 1 ui Screen\n  tf 1 cmd DoIt',
      'eventmodeling\n  tf 1 ui Screen\n  rf 1 evt ItHappened',
    ]) {
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error.message).toBe(
        'Duplicate event modeling frame ID "1" on line 3',
      );
      expect(result.error.line).toBe(3);
    }
    expect(
      (await validateWithMermaidJS('eventmodeling\n  tf 1 ui A\n  tf 01 ui B'))
        .ok,
    ).toBe(true);
  }, 20_000);

  it('accepts eventmodeling data payloads whose text reads like code', async () => {
    // A frame statement may close with an inline data payload, `EM_DATA_INLINE`
    // = /\{(.*)\}|"(.*)"|'(.*)'/, whose contents are free text. That is what
    // makes `stripEventModelingComments` skip payload spans and
    // `tokenizeEventModeling` mask them: inside one, a comment opener is not a
    // comment and a frame statement is not a declaration. Every body below is
    // accepted today. If a mermaid bump starts rejecting any of them, the
    // payload handling in semantic.ts is guarding a shape that no longer
    // parses, and this is where that surfaces.

    // A comment opener inside a quoted payload. Read as a comment, this one
    // silences every frame below it.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui Screen "a /* b"\n  tf 2 cmd DoIt ->> 99',
        )
      ).ok,
    ).toBe(true);
    // Two payloads spelling a block comment's opener and closer on separate
    // rows. Read as a comment, the frame between them disappears.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui A "/*"\n  tf 2 evt B "*/"\n  tf 3 cmd C ->> 2',
        )
      ).ok,
    ).toBe(true);
    // The brace spelling of the same terminal.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui A {/*}\n  tf 2 cmd B ->> 99',
        )
      ).ok,
    ).toBe(true);
    // A whole frame statement written inside a payload. It declares nothing —
    // tokenized, it would invent a frame `2`.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui A "tf 2 cmd B"\n  tf 3 cmd C ->> 2',
        )
      ).ok,
    ).toBe(true);
    // No whitespace either side of the payload, and a second statement on the
    // same line: the shape that says the payload must be blanked rather than
    // cut out, since a cut would fuse `A` and `tf` into one token.
    expect(
      (await validateWithMermaidJS('eventmodeling\n  tf 1 ui A"x"tf 2 cmd B'))
        .ok,
    ).toBe(true);
    // And the payload closes the statement: it follows the `->>` sources
    // rather than preceding them. This is why the fixtures above put it last.
    expect(
      (
        await validateWithMermaidJS(
          'eventmodeling\n  tf 1 ui A\n  tf 2 cmd B "x" ->> 1',
        )
      ).ok,
    ).toBe(false);
  }, 20_000);

  it('gives every card of a duplicated kanban column to all of them', async () => {
    // The whole claim of `kanban-duplicate-column`, and the reason it is the
    // most consequential of the three rather than the least. `getData` walks
    // the sections and, for each, filters *all* nodes by `parentId ===
    // section.id` — so two columns sharing an id each collect the other's
    // cards. The renderer then re-filters that already-duplicated list per
    // section, which squares it again. Only the `getData` half is asserted
    // below — mermaid's renderer needs CSSOM jsdom does not provide, the same
    // limit the frontmatter case above runs into — so the squaring is a probe
    // result quoted in `rules.ts`, not something this file pins. The six nodes
    // asserted here are the duplication it stands on. Distinct ids under one
    // label do not collide, which is why the rule keys on the id, not the
    // label. mermaid 13 folds the two columns into one item instead, which is
    // what the rule's mermaid 13 message says (pinned further in "mermaid 13
    // behavior behind the semantic rules").
    expect(
      await kanbanNodes('kanban\n  Todo\n    t1[A]\n  Todo\n    t2[B]', [
        'column Todo=Todo',
        'card t1=A',
        'card t2=B',
      ]),
    ).toEqual([
      'column Todo=Todo',
      'card t1=A',
      'card t2=B',
      'column Todo=Todo',
      'card t1=A',
      'card t2=B',
    ]);
    expect(
      await kanbanNodes('kanban\n  c1[Todo]\n    t1[A]\n  c2[Todo]\n    t2[B]'),
    ).toEqual(['column c1=Todo', 'card t1=A', 'column c2=Todo', 'card t2=B']);
  }, 20_000);

  it('renders both kanban cards that share a task id, and an empty column', async () => {
    // `kanban-duplicate-task-id` is *not* about a broken reference — nothing
    // references a card id, so both cards render and their metadata stays put.
    // What collides is the DOM id the renderer derives (`<svg-id>-<node-id>`).
    // The same holds for a card colliding with its column, which is why the
    // rule reads columns and cards as one namespace.
    expect(await kanbanNodes('kanban\n  Todo\n    t1[A]\n    t1[B]')).toEqual([
      'column Todo=Todo',
      'card t1=A',
      'card t1=B',
    ]);
    expect(await kanbanNodes('kanban\n  t1[Todo]\n    t1[A]')).toEqual([
      'column t1=Todo',
      'card t1=A',
    ]);
    // `kanban-empty-column`: the column survives into the node list with no
    // children, so mermaid draws its header over empty space.
    expect(await kanbanNodes('kanban\n  Todo\n    t1[A]\n  Doing')).toEqual([
      'column Todo=Todo',
      'card t1=A',
      'column Doing=Doing',
    ]);
  }, 20_000);

  it('derives kanban ids the way kanbanNodeId does', async () => {
    // Every corner `kanbanNodeId` has to reproduce, pinned against mermaid
    // itself. A bare node is its own id; a wrapped node with no id takes its
    // label; `]` is legal inside an id while `@` is not; and neither
    // whitespace nor a trailing `%%` is stripped from a bare node — so
    // `t1 [B]` really is a different node from `t1`, and normalizing either
    // here would invent collisions mermaid does not have.
    expect(await kanbanNodes('kanban\n  Todo\n    t1[A]\n    t1 [B]')).toEqual([
      'column Todo=Todo',
      'card t1=A',
      'card t1 =B',
    ]);
    expect(await kanbanNodes('kanban\n  Todo\n    [A]\n    a]b[C]')).toEqual([
      'column Todo=Todo',
      'card A=A',
      'card a]b=C',
    ]);
    // Every wrapper an id-less node can carry, not just the square one:
    // `kanbanWrappedLabel` scans the delimiters as runs rather than matching
    // them as pairs, and the cloud and bang shapes invert the parentheses, so
    // the open and close sets are deliberately not mirror images. Without
    // these, that claim rests on the `[…]` case alone.
    expect(
      await kanbanNodes(
        'kanban\n  Todo\n    ((B))\n    {{C}}\n    ))D((\n    )E(\n    (F)',
      ),
    ).toEqual([
      'column Todo=Todo',
      'card B=B',
      'card C=C',
      'card D=D',
      'card E=E',
      'card F=F',
    ]);
    expect(
      await kanbanNodes(
        "kanban\n  Todo\n    A card %% note\n    B@{ icon: 'x' }",
      ),
    ).toEqual([
      'column Todo=Todo',
      'card A card %% note=A card %% note',
      'card B=B',
    ]);
  }, 20_000);

  it('reads the line after a trailing timeline `:` as more events', async () => {
    // What `timeline-empty-event` says, on both majors: an event is `:`, one
    // whitespace character and text, so a `:` that ends its line takes the
    // line break, and the next line (below any comment) is event text. A
    // space after the `:`, or a next line opening with `:`, leaves a blank
    // event instead, and the line below keeps its own period.
    type Period = { period: string; events: string[] };
    const periods = (body: string) =>
      onBoth(
        body,
        async (b) =>
          (
            await probeDb<{
              getTasks(): { task: string; events: string[] }[];
            }>(b)
          )
            .getTasks()
            .map((t) => ({
              period: t.task.trim(),
              events: t.events.map((e) => e.trim()),
            })),
        async (b) =>
          (
            await model13<{
              periods: { text: string; events: { text: string }[] }[];
            }>(b)
          ).periods.map((p) => ({
            period: p.text.trim(),
            events: p.events.map((e) => e.text.trim()),
          })),
      );
    const swallowed: Period[] = [
      {
        period: '2019',
        events: ['Prototype built', '2021', 'Public launch'],
      },
    ];
    for (const body of [
      'timeline\n  2019 : Prototype built :\n  2021 : Public launch',
      'timeline\r\n  2019 : Prototype built :\r\n  2021 : Public launch\r\n',
      'timeline\n  2019 : Prototype built :\n  %% note\n  2021 : Public launch',
    ]) {
      expect(await periods(body), body).toEqual(swallowed);
    }
    expect(
      await periods(
        'timeline\n  2019 : Prototype built :  \n  2021 : Public launch',
      ),
    ).toEqual([
      { period: '2019', events: ['Prototype built', ''] },
      { period: '2021', events: ['Public launch'] },
    ]);
    expect(
      await periods(
        'timeline\n  2019 : Prototype built :\n      : More\n  2021 : Launch',
      ),
    ).toEqual([
      { period: '2019', events: ['Prototype built', '', 'More'] },
      { period: '2021', events: ['Launch'] },
    ]);
  }, 20_000);

  it('accepts an empty kanban, which is why kanban-no-columns exists', async () => {
    // Issue #149 ruled that rule out on the grounds that an empty kanban is
    // already a parse error. It is not: a bare keyword, a body of blank
    // lines, and a body of only comments all parse clean and produce no
    // nodes, so nothing but a semantic rule reports them. If a bump makes
    // any of these reject, the rule is redundant and should go.
    for (const body of ['kanban\n', 'kanban\n\n\n', 'kanban\n  %% nothing\n']) {
      expect((await validateWithMermaidJS(body)).ok, body).toBe(true);
      expect(await kanbanNodes(body)).toEqual([]);
    }

    // The one spelling that does fail, and why the rule cannot lean on it:
    // jison wants a NEWLINE, which every fenced block and `.mmd` file has.
    expect((await validateWithMermaidJS('kanban')).ok).toBe(false);

    // Kanban's grammar has no `title` token, so this is a column named
    // `title Board` rather than a title — the board is not empty, and
    // `kanban-no-columns` must stay silent on it.
    expect(await kanbanNodes('kanban\n  title Board\n')).toEqual([
      'column title Board=title Board',
    ]);
  }, 20_000);
  it('never deduplicates venn subsets, within a list or across statements', async () => {
    // Every venn rule rests on this one property of `vennDB.addSubsetData`:
    // it pushes onto `subsets` unconditionally. A repeat is therefore an extra
    // *entry*, not an overwrite — which is what makes a duplicate `set` draw
    // an extra circle and `union A, A` draw a region over itself.
    expect(await vennSubsets('venn-beta\n  set A\n  set A\n  set B')).toEqual([
      'A=10',
      'A=10',
      'B=10',
    ]);
    // The list is sorted but not deduplicated, so `A,A` reaches the layout as
    // a genuine two-element subset — `venn-self-union`.
    expect(
      await vennSubsets('venn-beta\n  set A\n  set B\n  union A, A'),
    ).toEqual(['A=10', 'B=10', 'A,A=2.5']);
    // …and sorting is also why `union B, A` is the same subset as `union A, B`.
    expect(
      await vennSubsets('venn-beta\n  set A\n  set B\n  union B, A'),
    ).toEqual(['A=10', 'B=10', 'A,B=2.5']);
  }, 20_000);

  it('reads venn sizes and identifiers the way the venn scanner does', async () => {
    // `NUMERIC` carries its sign, so a non-positive size survives the lexer
    // and reaches semantics — the half `treemap-zero-value` never sees.
    expect(
      await vennSubsets('venn-beta\n  set A: 0\n  set B: -5\n  set C: +2'),
    ).toEqual(['A=0', 'B=-5', 'C=2']);
    // A size may follow a label, and needs no space after the colon.
    expect(
      await vennSubsets('venn-beta\n  set A["Label"]: 0\n  set B:0'),
    ).toEqual(['A=0', 'B=0']);
    // `normalizeText` strips a surrounding pair of quotes, so `set "A"` and
    // `set A` are one set — the normalization `venn-duplicate-set` reproduces.
    expect(await vennSubsets('venn-beta\n  set "A"\n  set A')).toEqual([
      'A=10',
      'A=10',
    ]);
    // Keywords are case-insensitive; every rule in venn.jison carries `/i`.
    expect(await vennSubsets('venn-beta\n  SET A\n  Set B')).toEqual([
      'A=10',
      'B=10',
    ]);
  }, 20_000);

  it('takes several venn statements from one line', async () => {
    // The venn grammar has no statement terminator — `document` is a list of
    // `line`s and `line` is `statement | NEWLINE` — so a newline is a line of
    // its own and one physical line may carry several statements. The venn
    // scanner reads a line the same way; reading only the first would call
    // this a one-set diagram, and miss the duplicate below it.
    expect(await vennSubsets('venn-beta\n  set A set B')).toEqual([
      'A=10',
      'B=10',
    ]);
    expect(await vennSubsets('venn-beta\n  set A set A\n  set B')).toEqual([
      'A=10',
      'A=10',
      'B=10',
    ]);
  }, 20_000);

  it('ends a quoted venn label at the closing quote, not the first bracket', async () => {
    // `BRACKET_LABEL` has two lexer rules, `\["[^"]*"\]` tried before
    // `\[[^\]"]+\]`. A `]` is legal inside the quoted form, so the token ends
    // at the first `"]`. Cutting a label at the first `]` instead leaves its
    // tail to be read as a `: size` the author never wrote.
    expect(await vennSubsets('venn-beta\n  set A["]: -5"]\n  set B')).toEqual([
      'A=10',
      'B=10',
    ]);
    expect(await vennSubsets('venn-beta\n  set A["x]y"]: 0\n  set B')).toEqual([
      'A=0',
      'B=10',
    ]);
    // A `%%` inside a label is part of the label, not the start of a comment.
    expect(
      await vennSubsets('venn-beta\n  set A["50%% off"]\n  set B'),
    ).toEqual(['A=10', 'B=10']);
  }, 20_000);

  it('derives no venn subset from a body that declares no set', async () => {
    // What `venn-no-sets` is about. The body parses — `title` and `style` are
    // legal on their own — and leaves `subsets` empty, which is the state the
    // renderer then indexes into. Render probe, mermaid 11.15.0: each of
    // these throws `Cannot read properties of undefined (reading 'set')`
    // rather than drawing the empty frame `pie-no-data` and
    // `treemap-no-leaves` describe. Only the parse-side half is pinned here;
    // this file has no renderer.
    expect(await vennSubsets('venn-beta')).toEqual([]);
    expect(await vennSubsets('venn-beta\n  title Hello')).toEqual([]);
    expect(
      await vennSubsets('venn-beta\n  title Hello\n  style A fill:#f00'),
    ).toEqual([]);
  }, 20_000);

  it('keeps two identical venn unions, and tells case apart', async () => {
    // `venn-duplicate-union`. `addSubsetData` sorts each list but pushes
    // unconditionally, so the same intersection written twice — verbatim, or
    // reordered, or with a different size — reaches the layout twice.
    expect(
      await vennSubsets(
        'venn-beta\n  set A\n  set B\n  union A, B\n  union A, B',
      ),
    ).toEqual(['A=10', 'B=10', 'A,B=2.5', 'A,B=2.5']);
    expect(
      await vennSubsets(
        'venn-beta\n  set A\n  set B\n  union A, B\n  union B, A',
      ),
    ).toEqual(['A=10', 'B=10', 'A,B=2.5', 'A,B=2.5']);
    expect(
      await vennSubsets(
        'venn-beta\n  set A\n  set B\n  union A, B: 5\n  union A, B: 9',
      ),
    ).toEqual(['A=10', 'B=10', 'A,B=5', 'A,B=9']);
    // Nothing folds case, so `a` and `A` are two sets and the unions over
    // them are two subsets — the rule keys case-sensitively for this reason.
    expect(
      await vennSubsets(
        'venn-beta\n  set A\n  set a\n  set B\n  union A, B\n  union a, B',
      ),
    ).toEqual(['A=10', 'a=10', 'B=10', 'A,B=2.5', 'B,a=2.5']);
    // A within-list repeat is not the same subset as the deduplicated list —
    // `A,A,B` and `A,B` are stored apart, which is why `venn-duplicate-union`
    // stays silent on the pair and leaves the repeat to `venn-self-union`.
    expect(
      await vennSubsets(
        'venn-beta\n  set A\n  set B\n  union A, A, B\n  union A, B',
      ),
    ).toEqual(['A=10', 'B=10', 'A,A,B=1.1111111111111112', 'A,B=2.5']);
  }, 20_000);

  it('rejects a union naming an undeclared set, in either order', async () => {
    // Why there is no `venn-undefined-set` rule: `validateUnionIdentifiers`
    // throws, and it validates in source order, so a *forward* reference is
    // an error too. Both belong to the syntax pass.
    expect(
      (await validateWithMermaidJS('venn-beta\n  set A\n  union A, Z')).ok,
    ).toBe(false);
    expect(
      (await validateWithMermaidJS('venn-beta\n  union A, B\n  set A\n  set B'))
        .ok,
    ).toBe(false);
    // And a one-identifier `union` is rejected by the grammar's own action,
    // which is why `venn-self-union` needs `union A, A` to be reachable.
    expect(
      (await validateWithMermaidJS('venn-beta\n  set A\n  union A')).ok,
    ).toBe(false);
  }, 20_000);

  it('parses a treeView-beta with no nodes at all', async () => {
    // What makes `treeview-no-nodes` load-bearing rather than redundant. Of
    // the indented types, treeView is the one whose empty body is *not*
    // already a syntax error: the header alone parses clean and leaves the
    // synthetic `/` root childless, so nothing but the rule reports it.
    expect((await validateWithMermaidJS('treeView-beta\n')).ok).toBe(true);
    expect(await treeViewEdges('treeView-beta\n')).toEqual([]);
    // A `title` is metadata, not a node — hence the metadata skip in the scan.
    expect(await treeViewEdges('treeView-beta\n  title Releases\n')).toEqual(
      [],
    );
  }, 20_000);

  it('reads an unquoted treeView-beta label as a node', async () => {
    // Why the treeView rules stopped keying on quoted text. Through 11.15 a
    // bare word died in the lexer, so quotes were all a scan could count; the
    // file-tree work in 11.16.0 added a `BARE_NAME` terminal and a bare word
    // is now an ordinary node. A scan still keyed on quotes would report
    // `treeview-no-nodes` against a tree mermaid draws in full.
    expect(await treeViewEdges('treeView-beta\n  root\n')).toEqual([
      '/ > root',
    ]);
    // Either quote style works too, so the scan must accept all three.
    expect(await treeViewEdges("treeView-beta\n  'root'\n")).toEqual([
      '/ > root',
    ]);
    // A bare name runs to the end of its line — spaces and all — so it is
    // always the last name on it. A quoted one ends at its closing quote, so
    // names after it keep lexing. The two orders are therefore not symmetric.
    expect(await treeViewEdges('treeView-beta\n  hello world\n')).toEqual([
      '/ > hello world',
    ]);
    expect(await treeViewEdges('treeView-beta\n  a "b"\n')).toEqual([
      '/ > a "b"',
    ]);
    expect(await treeViewEdges('treeView-beta\n  "a" b\n')).toEqual([
      '/ > a',
      '/ > b',
    ]);
  }, 20_000);

  it('strips a treeView-beta node of its annotations and directory mark', async () => {
    // Both are why the scan cannot take a name as written. A trailing `/`
    // marks the node a directory and is dropped from its name, so `a/` and `a`
    // are one label that `treeview-duplicate-sibling` has to see as a repeat.
    expect(await treeViewEdges('treeView-beta\n  r\n    a/\n    a\n')).toEqual([
      '/ > r',
      'r > a',
      'r > a',
    ]);
    // Quoting does not protect it: the mark is read after the quotes come off.
    expect(await treeViewEdges('treeView-beta\n  "src/"\n    a\n')).toEqual([
      '/ > src',
      'src > a',
    ]);
    // The three annotations are metadata on the node, not part of its name,
    // and each ends the name it follows.
    expect(
      await treeViewEdges('treeView-beta\n  a ##desc\n  b :::cls\n'),
    ).toEqual(['/ > a', '/ > b']);
    expect(await treeViewEdges('treeView-beta\n  a icon(folder)\n')).toEqual([
      '/ > a',
    ]);
    // Only behind whitespace, though — glued on, they are just more name.
    expect(await treeViewEdges('treeView-beta\n  a##d\n')).toEqual([
      '/ > a##d',
    ]);
  }, 20_000);

  it('reads a treeView-beta box-drawing body as an indented one', async () => {
    // The other half of the 11.16.0 file-tree work. `├── ` / `└── ` prefixes
    // are not taught to the grammar: a preprocessor rewrites each prefixed
    // line to the indent its depth implies and the ordinary parser reads that,
    // which is why the scan gets the same tree by doing the same rewrite.
    expect(
      await treeViewEdges('treeView-beta\nroot\n├── a\n│   └── c\n└── b\n'),
    ).toEqual(['/ > root', 'root > a', 'a > c', 'root > b']);
    // Depth is the branch column over the width the body's own first indented
    // branch established, so any consistent connector width works.
    expect(
      await treeViewEdges('treeView-beta\nroot\n├─ a\n│  └─ c\n└─ b\n'),
    ).toEqual(['/ > root', 'root > a', 'a > c', 'root > b']);
    // A line of nothing but rules is a spacer between branches, not a node.
    expect(
      await treeViewEdges('treeView-beta\nroot\n├── a\n│\n└── b\n'),
    ).toEqual(['/ > root', 'root > a', 'root > b']);
    // Mixing the two notations is the one thing it refuses: once any line
    // carries a box character, an indented line with no prefix is an error.
    expect(
      (await validateWithMermaidJS('treeView-beta\n  root\n  ├── a\n')).ok,
    ).toBe(false);
  }, 20_000);

  it('keeps both treeView-beta siblings that share a label', async () => {
    // `treeview-duplicate-sibling`: nothing in a treeView references a label,
    // so neither node is dropped or merged — the tree simply draws the same
    // branch twice under one parent.
    expect(
      await treeViewEdges('treeView-beta\n  "root"\n    "same"\n    "same"\n'),
    ).toEqual(['/ > root', 'root > same', 'root > same']);
  }, 20_000);

  it('reads any deeper treeView-beta indent as exactly one level', async () => {
    // The reason #148's proposed `treeview-indent-jump` is not implemented.
    // `addNode` takes the indent as a raw character count and pops while
    // `level <= top.level`, so the magnitude of a step is discarded entirely:
    // a child indented eight columns past its parent builds the identical
    // tree to one indented two. There is no grammatical unit for a rule to
    // measure a "jump" against.
    const oneLevel = 'treeView-beta\n  "root"\n    "a"\n      "b"\n';
    const threeLevels = 'treeView-beta\n  "root"\n    "a"\n            "b"\n';
    expect(await treeViewEdges(threeLevels)).toEqual(
      await treeViewEdges(oneLevel),
    );
    expect(await treeViewEdges(threeLevels)).toEqual([
      '/ > root',
      'root > a',
      'a > b',
    ]);
  }, 20_000);

  it('keeps lexing treeView-beta nodes after a mid-line construct', async () => {
    // Two places where a treeView statement ends mid-line and the rest goes
    // on declaring nodes. `parseTreeViewNodes` resumes at an offset for each;
    // skipping the whole line would call these diagrams empty while mermaid
    // renders a node in every one.
    //
    // The header keyword was a third until 11.16.0, which stopped admitting a
    // name after it. It is pinned here because the scan used to resume past
    // the keyword and must not any more: nothing follows it now.
    expect((await validateWithMermaidJS('treeView-beta "root"\n')).ok).toBe(
      false,
    );
    // `ACC_DESCR` stops at the first `}`, in either brace form.
    expect(
      await treeViewEdges('treeView-beta\n  accDescr { d } "p"\n'),
    ).toEqual(['/ > p']);
    expect(
      await treeViewEdges('treeView-beta\n  accDescr {\n  d\n  } "p"\n'),
    ).toEqual(['/ > p']);
    // `TITLE` ends with an *empty* alternative, so it only swallows the line
    // when a space or tab follows the keyword.
    expect(await treeViewEdges('treeView-beta\n  title"p"\n')).toEqual([
      '/ > p',
    ]);
    expect(await treeViewEdges('treeView-beta\n  title "p"\n')).toEqual([]);
    expect(await treeViewEdges('treeView-beta\n  title\t"p"\n')).toEqual([]);
    // The lexer prefers that empty alternative to a bare name, so `title` is
    // never the start of one. Both of these are an empty title plus a node,
    // and reading the line as one bare name would name it `titlep`.
    expect(await treeViewEdges('treeView-beta\n  titlep\n')).toEqual(['/ > p']);
    expect(await treeViewEdges('treeView-beta\n  title-x\n')).toEqual([
      '/ > -x',
    ]);
    // `accTitle` and `accDescr` have no empty alternative, so without their
    // `:` or `{` they are not statements at all — just the start of a name.
    expect(await treeViewEdges('treeView-beta\n  accTitle foo\n')).toEqual([
      '/ > accTitle foo',
    ]);
    expect(await treeViewEdges('treeView-beta\n  accDescr\n  "p"\n')).toEqual([
      '/ > accDescr',
      '/ > p',
    ]);
    // `ACC_DESCR` runs to its `}`, so a brace that none closes is no block:
    // `accDescr {` is a node of that name, and the lines below it are nodes.
    // Without a `}`, a bare `accDescr` and its `{` are two nodes.
    expect(
      await treeViewEdges('treeView-beta\n  accDescr {\n  "root"\n    "c"\n'),
    ).toEqual(['/ > accDescr {', '/ > root', 'root > c']);
    expect(
      await treeViewEdges('treeView-beta\n  accDescr\n  {\n  "root"\n'),
    ).toEqual(['/ > accDescr', '/ > {', '/ > root']);
    // And the node is a real parent, not one the scan may drop: `x` at a
    // deeper indent nests under it, and the shallower `x` does not.
    expect(
      await treeViewEdges(
        'treeView-beta\n  accDescr { d } "p"\n    "x"\n "x"\n',
      ),
    ).toEqual(['/ > p', 'p > x', '/ > x']);
  }, 20_000);

  it('indents a second treeView-beta label from the space before it', async () => {
    // `INDENTATION` matches the whitespace immediately before a label wherever
    // it sits, not just at the start of a line — so a second label on a line
    // takes the single space between them as its indent and lands as a
    // shallow root, *not* beside its line-mate. `parseTreeViewNodes` walks
    // labels rather than lines to reproduce this.
    expect(
      await treeViewEdges('treeView-beta\n  "root"\n    "a" "b"\n'),
    ).toEqual(['/ > root', 'root > a', '/ > b']);
  }, 20_000);
  it('keeps every ishikawa node under one problem, whatever its indent', async () => {
    // `IshikawaDB.addNode` pops with `while (stack.length > 1 && …)`, so the
    // first node is never popped and a fishbone has exactly one root. Both
    // shapes below would be a *second root* under mindmap's stack-of-indents
    // parser; `parseIshikawaNodes` replicates addNode instead because of this.
    expect(await ishikawaTree('ishikawa-beta\n  P1\n  P2\n    C\n')).toEqual([
      '1:P1',
      '2:P2',
      '3:C',
    ]);
    // Outdenting past the problem lands in the same place — `level` is clamped
    // to 1 rather than escaping the tree.
    expect(await ishikawaTree('ishikawa-beta\n    P1\n  P2\n')).toEqual([
      '1:P1',
      '2:P2',
    ]);
    // Three at one indent are siblings, not a chain: only the *first* node is
    // special.
    expect(await ishikawaTree('ishikawa-beta\n  P1\n  P2\n  P3\n')).toEqual([
      '1:P1',
      '2:P2',
      '2:P3',
    ]);
  }, 20_000);

  it('sets the ishikawa base indent from the second node, not the first', async () => {
    // `baseLevel ??= rawLevel` runs after the root's early return, so the
    // problem's own indent is never read and an unindented one works.
    expect(await ishikawaTree('ishikawa-beta\nProblem\n  Cause\n')).toEqual([
      '1:Problem',
      '2:Cause',
    ]);
    // Text trailing the keyword is the problem — the rules read the header
    // line for exactly this, since skipping it would lose the root.
    expect(await ishikawaTree('ishikawa-beta Problem\n    Method\n')).toEqual([
      '1:Problem',
      '2:Method',
    ]);
    // A `%%` tail on that line is not text, though — the lexer's comment rule
    // (`\s*%%.*`) is tried before `TEXT` at that position, so it wins and
    // declares nothing. Asserted on the body that isolates it: were the tail
    // read as text it would be the root, and the tree would not be empty.
    // `parseIshikawaNodes` skips it for the same reason.
    expect(await ishikawaTree('ishikawa-beta %% note\n')).toEqual([]);
  }, 20_000);

  it('normalizes an ishikawa indent jump instead of creating phantom levels', async () => {
    // `B` is indented six columns past `A` and is still just its child, and
    // `C` returning to `A`'s indent makes it `A`'s sibling. A tab counts as
    // one column, same as a space (`indentWidth`).
    expect(
      await ishikawaTree('ishikawa-beta\n  P\n    A\n          B\n    C\n'),
    ).toEqual(['1:P', '2:A', '3:B', '2:C']);
    expect(await ishikawaTree('ishikawa-beta\n  P\n\t\tA\n\t\t\tB\n')).toEqual([
      '1:P',
      '2:A',
      '3:B',
    ]);
  }, 20_000);

  it('keeps ishikawa node text verbatim, with no shapes, ids, or directives', async () => {
    // The grammar is `SPACELIST TEXT` with `TEXT` as `[^\n]+`, so unlike
    // mindmap there is nothing to unwrap: quotes stay, inner whitespace is
    // significant, a trailing `%%` is text rather than a comment, and `title`
    // is a node like any other. `parseIshikawaNodes` therefore has no
    // text-extraction step, and `ishikawa-duplicate-sibling` compares raw.
    expect(
      await ishikawaTree(
        'ishikawa-beta\n  P\n    "X"\n    a  b\n    A %% note\n    title T\n',
      ),
    ).toEqual(['1:P', '2:"X"', '2:a  b', '2:A %% note', '2:title T']);
    // Trailing whitespace *is* trimmed, by the grammar's own `.trim()`.
    expect(await ishikawaTree('ishikawa-beta\n  P\n    Same  \n')).toEqual([
      '1:P',
      '2:Same',
    ]);
    // An own-line `%%` is a comment (lexer rule 0, `\s*%%.*`) and declares no
    // node — which is what lets the rules skip those lines.
    expect(
      await ishikawaTree('ishikawa-beta\n  P\n    %% soon\n    A\n'),
    ).toEqual(['1:P', '2:A']);
  }, 20_000);

  it('parses an empty ishikawa body and gives it no root', async () => {
    // #147 excludes an empty-diagram rule as "already a parse error". It is
    // not — only the no-trailing-newline form errors, which no fenced or
    // `.mmd` diagram is. The renderer opens with `if (!root) return`, so this
    // body renders an empty `<svg>`: an `ishikawa-no-nodes` rule is reachable,
    // and `ishikawa-no-causes` stays silent here on purpose rather than naming
    // a problem node that does not exist.
    expect(await ishikawaTree('ishikawa-beta\n')).toEqual([]);
    expect((await validateWithMermaidJS('ishikawa-beta')).ok).toBe(false);
  }, 20_000);

  it('differs by type on what may follow an accDescr block', async () => {
    // `scanAccDescr` is shared by four scanners and takes one parameter,
    // `statementMayFollow`. This is the evidence for how each is set: whether
    // a statement may sit after a block's closing `}` on the same line.
    //
    // treemap and treeView: yes.
    expect(
      (await validateWithMermaidJS('treemap-beta\n  accDescr { d } "A"\n')).ok,
    ).toBe(true);
    expect(
      (await validateWithMermaidJS('treeView-beta\n  accDescr { d } "A"\n')).ok,
    ).toBe(true);
    // wardley: no — and not because of `accDescr`. Wardley takes one statement
    // per line at all, so there is never a tail to resume into.
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  accDescr { d } component A [0.9, 0.5]\n',
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  component A [0.9, 0.5] component B [0.1, 0.1]\n',
        )
      ).ok,
    ).toBe(false);
    // The block on its own line is what wardley does accept.
    expect(
      (
        await validateWithMermaidJS(
          'wardley-beta\n  accDescr { d }\n  component A [0.9, 0.5]\n',
        )
      ).ok,
    ).toBe(true);
  }, 20_000);

  it('opens an accDescr block from a bare keyword, except in eventmodeling', async () => {
    // The `\s*` between `accDescr` and its brace spans newlines, so the brace
    // may sit on a later line and the block still opens. Only a lookahead can
    // see that, which is why `scanAccDescr` carries one.
    const bare = (type: string, tail: string) =>
      `${type}\n  accDescr\n  {\n  d\n  }\n${tail}`;
    expect(
      (await validateWithMermaidJS(bare('treemap-beta', '  "A"\n'))).ok,
    ).toBe(true);
    expect(
      (await validateWithMermaidJS(bare('treeView-beta', '  "A"\n'))).ok,
    ).toBe(true);
    expect(
      (
        await validateWithMermaidJS(
          bare('wardley-beta', '  component A [0.9, 0.5]\n'),
        )
      ).ok,
    ).toBe(true);
  }, 20_000);

  it('accepts no metadata at all in eventmodeling', async () => {
    // Why `tokenizeEventModeling`'s metadata skip never fires on a diagram
    // that renders: eventmodeling has no `title`, `accTitle`, or `accDescr`
    // statement in any form or position. The skip is kept because it only
    // ever sees bodies the syntax pass has already rejected, and dropping it
    // would newly emit semantic findings on them — but if a bump adds the
    // keywords, this test fails and the skip becomes load-bearing for real.
    const tail = '\n  tf 1\n  ui Screen ->> 1\n';
    for (const meta of [
      '  title T',
      '  accTitle: T',
      '  accDescr: D',
      '  accDescr { D }',
    ]) {
      expect(
        (await validateWithMermaidJS(`eventmodeling\n${meta}${tail}`)).ok,
        meta,
      ).toBe(false);
    }
    // The same body without the metadata line is valid, so the rejections
    // above are about the metadata and nothing else.
    expect((await validateWithMermaidJS(`eventmodeling${tail}`)).ok).toBe(true);
  }, 20_000);
});

// #216–#219: the shapes the semantic scanners added for these issues assume.
describe('mermaid behavior behind the #216–#219 scanners', () => {
  it('declares requirements with every typed keyword, in any case', async () => {
    for (const keyword of [
      'functionalRequirement',
      'interfaceRequirement',
      'performanceRequirement',
      'physicalRequirement',
      'designConstraint',
      'FUNCTIONALREQUIREMENT',
      'Element',
    ]) {
      const body =
        keyword === 'Element'
          ? 'requirementDiagram\n  Element b {\n    type: t\n  }'
          : `requirementDiagram\n  ${keyword} b {\n    id: 1\n    text: t\n    risk: high\n    verifymethod: test\n  }`;
      expect((await validateWithMermaidJS(body)).ok, keyword).toBe(true);
    }
  }, 20_000);

  it('declares no node from a click call, and takes no parens in a style', async () => {
    const body =
      'flowchart LR\n  A --> C\n  click C call callback() "Tooltip"\n  click A call callback("x", 2)\n  click C href "https://example.com/(x)" "Tip" _blank';
    expect((await flowFacts(body)).vertices).toEqual(['A=A', 'C=C']);
    for (const statement of [
      'style C fill:rgb(1,2,3)',
      'classDef hot fill:rgba(255,0,0,0.5)',
      'linkStyle 0 stroke:rgb(0,0,0)',
    ]) {
      expect(
        (await validateWithMermaidJS(`flowchart LR\n  A --> C\n  ${statement}`))
          .ok,
        statement,
      ).toBe(false);
    }
  });

  interface FlowFacts {
    vertices: string[];
    subgraphs: string[];
  }
  type Vertex = { id: string; text: string };
  type Group = { id: string; nodes: string[] };
  const facts = (vertices: Vertex[], groups: Group[]): FlowFacts => ({
    vertices: vertices.map((v) => `${v.id}=${v.text}`),
    subgraphs: groups.map((g) => `${g.id}:${g.nodes}`),
  });
  // The vertices (`id=label`) and groups (`id:nodes`) of a flowchart-family
  // body: mermaid 12's db, and mermaid 13's model (`subgraphs`, or `flows` in
  // agentflow), which must agree.
  async function flowFacts(body: string, on13?: FlowFacts): Promise<FlowFacts> {
    return onBoth(
      body,
      async (b) => {
        const db = await probeDb<{
          getVertices(): Map<string, Vertex>;
          getSubGraphs(): Group[];
        }>(b);
        return facts([...db.getVertices().values()], db.getSubGraphs());
      },
      async (b) => {
        const model = await model13<{
          vertices: Vertex[];
          subgraphs?: Group[];
          flows?: Group[];
        }>(b);
        return facts(model.vertices, model.subgraphs ?? model.flows ?? []);
      },
      on13,
    );
  }

  it('keeps the last label for a redeclared swimlane-beta node', async () => {
    const db = await flowFacts(
      'swimlane-beta\n  subgraph L1\n    a[Alpha]\n  end\n  subgraph L2\n    a[Other] --> b\n  end',
    );
    expect(db.vertices).toEqual(['a=Other', 'b=b']);
  });

  it('keeps the last label for a redeclared agentflow node or connector', async () => {
    const node = await flowFacts(
      'agentflow\n  a["Alpha"] --> b["Beta"]\n  a["Other"] --> b',
    );
    expect(node.vertices).toEqual(['a=Other', 'b=Beta']);
    const connector = await flowFacts(
      'agentflow\n  connector gh["GitHub"]\n  gh["Other"] --> b["B"]',
    );
    expect(connector.vertices).toEqual(['gh=Other', 'b=B']);
  });

  it('draws an agentflow node that shares a flow id as the flow alone', async () => {
    // What `agentflow-node-shares-flow-id` says. mermaid 12's db keeps a
    // vertex `x`, but `getData`, which its renderer draws from, folds it into
    // the flow's group node; mermaid 13's model has no vertex `x`. Either way
    // the edge starts at the flow and the label "Node" is drawn nowhere.
    const body =
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  x["Node"] --> a';
    const db = await flowFacts(body, { vertices: ['a=A'], subgraphs: ['x:a'] });
    expect(db.vertices).toEqual(['a=A', 'x=Node']);
    expect(db.subgraphs).toEqual(['x:a']);
    const data = (
      await probeDb<{
        getData(): {
          nodes: { id: string; label?: string; isGroup?: boolean }[];
          edges: { start: string; end: string }[];
        };
      }>(body)
    ).getData();
    expect(data.nodes.map((n) => `${n.id}=${n.label}:${n.isGroup}`)).toEqual([
      'x=Team:true',
      'a=A:false',
    ]);
    expect(data.edges.map((e) => `${e.start}->${e.end}`)).toEqual(['x->a']);
    expect(await drawn13(body)).toEqual(['Team', 'A']);
    expect(await parseWarnings13(body)).toEqual([]);
    // Declared before the flow, or under an untitled one, the same.
    for (const other of [
      'agentflow\n  x["Node"]\n  flow x["Team"]\n    a["A"]\n  end',
      'agentflow\n  flow x\n    a["A"]\n  end\n  x["Node"]',
      // In shape syntax, or after another flow header's `;`.
      'agentflow\n  flow x["Team"]\n  end\n  x@{ shape: rect, label: "Node" } --> a',
      'agentflow\n  flow x["Team"]\n  end\n  flow y["U"]; x["Node"]\n  end',
    ]) {
      expect(await drawn13(other), other).not.toContain('Node');
    }
    for (const other of [
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  x@{ shape: rect, label: "Node" } --> a',
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  flow y["U"]; x["Node"]\n  end',
    ]) {
      const nodes = (
        await probeDb<{
          getData(): { nodes: { id: string; label?: string }[] };
        }>(other)
      ).getData().nodes;
      expect(
        nodes.map((n) => n.label),
        other,
      ).not.toContain('Node');
    }
  }, 30_000);

  it('reads a node after a flow header and `;` as a node in the flow', async () => {
    // Not as part of the header: `duplicate-ids` compares it with nodes.
    const db = await flowFacts(
      'agentflow\n  flow x["T"]; a["A"]\n  end\n  a["B"] --> b["C"]',
    );
    expect(db.vertices).toEqual(['a=B', 'b=C']);
    expect(db.subgraphs).toEqual(['x:a']);
  });

  it('places an agentflow node declared in two flows in the first only', async () => {
    const db = await flowFacts(
      'agentflow\n  flow f1["F1"]\n    x["X"]\n  end\n  flow f2["F2"]\n    x["X"]\n  end',
    );
    expect(db.subgraphs).toEqual(['f1:x', 'f2:']);
  });

  // The rule names, in order: mermaid 12's `getRules`, and mermaid 13's
  // model `rules`, which must agree.
  const railroadRules = (body: string) =>
    onBoth(
      body,
      async (b) =>
        (await probeDb<{ getRules(): { name: string }[] }>(b))
          .getRules()
          .map((r) => r.name),
      async (b) =>
        (await model13<{ rules: { name: string }[] }>(b)).rules.map(
          (r) => r.name,
        ),
    );

  it('keeps every definition of a railroad rule, in every notation', async () => {
    expect(
      await railroadRules('railroad-ebnf-beta\n  a = "x" ;\n  a ::= "y" ;'),
    ).toEqual(['a', 'a']);
    expect(
      await railroadRules('railroad-abnf-beta\n  a = "x" ;\n  a = "y" ;'),
    ).toEqual(['a', 'a']);
    expect(
      await railroadRules('railroad-peg-beta\n  A <- "x" ;\n  A <- "y" ;'),
    ).toEqual(['A', 'A']);
    expect(
      await railroadRules(
        'railroad-beta\n  a = terminal("x") ;\n  a = terminal("y") ;',
      ),
    ).toEqual(['a', 'a']);
  });

  it('tells railroad rule names apart by case', async () => {
    expect(
      await railroadRules('railroad-ebnf-beta\n  Expr = "x" ;\n  expr = "y" ;'),
    ).toEqual(['Expr', 'expr']);
  });

  it('ends a railroad rule only at a `;` outside strings and comments', async () => {
    expect(
      await railroadRules(
        'railroad-ebnf-beta\n  (* a = "z" ; *)\n  a = "b;c" , \';\' ;\n  b =\n    "x"\n  | "y" ; c = "z" ;',
      ),
    ).toEqual(['a', 'b', 'c']);
    expect(
      await railroadRules('railroad-peg-beta\n  # A <- "z" ;\n  A <- "x" ;'),
    ).toEqual(['A']);
  });

  it('rejects the ABNF incremental `=/` and a railroad rule with no `;`', async () => {
    for (const body of [
      'railroad-abnf-beta\n  a = "x" ;\n  a =/ "y" ;',
      'railroad-ebnf-beta\n  a = "x"\n  b = "y"',
    ]) {
      expect((await validateWithMermaidJS(body)).ok, body).toBe(false);
    }
  });
});

describe('mermaid 13 behavior behind the semantic rules', () => {
  // The keywords DIAGRAM_TYPE_INFO lists without their `-beta`, which is what
  // lets `mermaid-lint -` read such a diagram on stdin: each parses on 13 as
  // its `-beta` keyword's type, and on 12 exactly when KNOWN_DIAGRAM_TYPES
  // (the list mermaid 12's typo suggestions draw on) holds it.
  it('parses every keyword listed without -beta, on 12 only those it knows', async () => {
    const bodies: Record<string, string> = {
      architecture: 'architecture\n  group api(cloud)[API]',
      cynefin: 'cynefin\n  complex\n    "Investigate root cause"',
      ishikawa: 'ishikawa\n  Problem\n    Cause A',
      packet: 'packet\n  0-15: "Src"',
      radar: 'radar\n  axis a, b\n  curve c{1, 2}',
      railroad: 'railroad\n  digit = choice(terminal("0"), terminal("1")) ;',
      'railroad-abnf': 'railroad-abnf\n  digit = "0" / "1" ;',
      'railroad-ebnf': 'railroad-ebnf\n  digit = "0" | "1" ;',
      'railroad-peg': 'railroad-peg\n  digit <- "0" / "1" ;',
      sankey: 'sankey\nA,B,10',
      swimlane: 'swimlane LR\n  subgraph s [S]\n    a[A]\n  end',
      treemap: 'treemap\n"A"\n  "B": 10',
      treeView: 'treeView\n  "root"\n    "child"',
      usecase: 'usecase\n  actor Customer\n  Customer --> Checkout',
      venn: 'venn\n  set A\n  set B',
      wardley: 'wardley\n  title Map\n  component User [0.9, 0.5]',
      xychart: 'xychart\n  x-axis [a, b]\n  y-axis "v" 0 --> 10\n  bar [1, 2]',
    };
    const unsuffixed = DIAGRAM_TYPE_INFO.filter(
      (i) => !i.keyword.endsWith('-beta') && i.type.endsWith('-beta'),
    ).map((i) => i.keyword);
    expect(Object.keys(bodies).sort()).toEqual(unsuffixed.sort());
    for (const [keyword, body] of Object.entries(bodies)) {
      expect((await validateWithBundled(body)).ok, keyword).toBe(true);
      expect((await validateWith12(body)).ok, keyword).toBe(
        KNOWN_DIAGRAM_TYPES.includes(keyword),
      );
    }
  }, 30_000);

  it('parses every type only mermaid 13 bundles', async () => {
    for (const [type, body] of Object.entries(DIAGRAMS_13)) {
      expect((await validateWithBundled(body)).ok, type).toBe(true);
      expect((await validateWith12(body)).ok, type).toBe(false);
    }
  }, 30_000);

  it('reads frontmatter below a comment or blank line, which is why frontmatter-must-be-first is off by default on mermaid 13', async () => {
    // mermaid 12 strips frontmatter only at the start of a body (pinned above).
    // mermaid 13 strips it there too, jison and Langium types alike, and
    // draws the title it sets. If this changes, the rule's `offByDefaultOn`
    // must drop 13, and its message on 13 is wrong.
    for (const type of [
      'flowchart',
      'sequenceDiagram',
      'classDiagram',
      'pie',
    ]) {
      for (const before of ['%% note\n', '\n']) {
        const body = `${before}---\ntitle: Probe title\n---\n${DIAGRAMS[type]}`;
        expect((await validateWithBundled(body)).ok, type).toBe(true);
        expect(await svg13(body), type).toContain('Probe title');
      }
    }
  }, 30_000);

  it('rejects the three defects mermaid 12 draws and three rules exist for', async () => {
    // `c4-undefined-relationship-endpoint`, `sankey-self-loop` and
    // `xychart-no-series` run on mermaid 12 alone for this reason.
    for (const body of [
      'C4Context\n  Person(a, "A")\n  Rel(a, ghost, "Uses")',
      'sankey-beta\nA,A,10',
      'xychart-beta\n  x-axis [a, b]\n  y-axis "v" 0 --> 10',
    ]) {
      expect((await validateWithBundled(body)).ok, body).toBe(false);
      expect((await validateWith12(body)).ok, body).toBe(true);
    }
  }, 30_000);

  it('folds kanban columns that share an id into one, under the last label', async () => {
    // What `kanban-duplicate-column` says on 13, where 12 fans the cards out.
    const model = await model13<{
      items: { id: string; label: string; isColumn: boolean }[];
      columns: { item: number; cards: number[] }[];
    }>('kanban\n  c[One]\n    a[A]\n  d[Mid]\n    m[M]\n  c[Two]\n    b[B]');
    expect(
      model.columns.map((col) => ({
        label: model.items[col.item].label,
        cards: col.cards.map((i) => model.items[i].id),
      })),
    ).toEqual([
      { label: 'Two', cards: ['a', 'b'] },
      { label: 'Mid', cards: ['m'] },
    ]);
  }, 30_000);

  it('draws both kanban cards that share an id, under ids it tells apart', async () => {
    // Why `kanban-duplicate-task-id` claims no duplicate DOM id on 13.
    const svg = await svg13('kanban\n  todo[To Do]\n    t1[A]\n    t1[B]');
    expect(svg).toContain('data-id="n:t1"');
    expect(svg).toContain('data-id="n:t1@2"');
  }, 30_000);

  it('rejects a repeated eventmodeling frame id, as mermaid 12 does', async () => {
    const result = await validateWithBundled(
      'eventmodeling\n  tf 1 ui Screen\n  tf 1 cmd DoIt',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.line).toBe(3);
  }, 30_000);

  it('draws a ZenUML alias declared below the first message as two more messages, under the old name', async () => {
    // What `zenuml-late-alias` says. Declared first, the alias names the
    // lifeline; declared after a message, it does not, and the name and the
    // alias are drawn as messages 2 and 3. mermaid warns about neither.
    const early = 'zenuml\n  B as Bob\n  A->B: hi';
    const late = 'zenuml\n  A->B: hi\n  B as Bob';
    expect(await drawn13(early)).not.toContain('B');
    expect(await drawn13(late)).toEqual(
      expect.arrayContaining(['B', '2', 'Bob', '3']),
    );
    expect(await parseWarnings13(late)).toEqual([]);
    // A colour or width on the late declaration, or a declaration below a
    // comment or title, is applied.
    for (const body of [
      'zenuml\n  A->B: hi\n  B as Bob #f00',
      'zenuml\n  title T\n  // c\n  B as Bob\n  A->B: hi',
    ]) {
      expect(await drawn13(body), body).not.toContain('B');
    }
    // Several declarations on one line are part of the head, so an alias
    // below them is applied.
    // A bare name below `@Starter(...)` is a message, so an alias below it
    // is not applied; a name with `as`, a colour or a prefix still declares.
    const afterStarter = await drawn13(
      'zenuml\n  @Starter(A)\n  B\n  C as Carol\n  A->C: hi',
    );
    expect(afterStarter).toContain('Carol');
    expect(afterStarter).toContain('C');
    for (const body of [
      'zenuml\n  D\n  @Starter(A)\n  @Actor E\n  F #f00\n  C as Carol\n  A->C: hi',
    ]) {
      expect(await drawn13(body), body).not.toContain('C');
    }
    for (const head of ['A B', '@Actor A @Database B', 'A as X Y']) {
      const drawn = await drawn13(
        `zenuml\n  ${head}\n  C as Carol\n  A->C: hi`,
      );
      expect(drawn, head).toContain('Carol');
      expect(drawn, head).not.toContain('C');
    }
  }, 30_000);

  it('does not draw a ZenUML group with no participants', async () => {
    // What `zenuml-empty-group` says; mermaid warns about it neither.
    const empty = 'zenuml\n  group Backend { }\n  A->B: hi';
    expect(await drawn13(empty)).not.toContain('Backend');
    expect(await parseWarnings13(empty)).toEqual([]);
    expect(
      await drawn13('zenuml\n  group Backend { A }\n  A->B: hi'),
    ).toContain('Backend');
  }, 30_000);

  it('draws a ZenUML participant declared twice with the later of each attribute', async () => {
    // What `zenuml-redeclared-participant` says; mermaid warns about it neither.
    const alias = 'zenuml\n  A as Alice\n  A as Alicia\n  A->B: hi';
    const drawn = await drawn13(alias);
    expect(drawn).toContain('Alicia');
    expect(drawn).not.toContain('Alice');
    expect(await parseWarnings13(alias)).toEqual([]);
    type Participant = {
      id: string;
      label: string;
      annotator?: string;
      stereotype?: string;
      color?: string;
      width?: number;
    };
    const a = async (body: string) =>
      (await model13<{ participants: Participant[] }>(body)).participants.find(
        (p) => p.id === 'A',
      );
    expect(
      await a(
        'zenuml\n  @Actor A as Alice\n  @Database A as Alicia\n  A->B: hi',
      ),
    ).toMatchObject({ label: 'Alicia', annotator: 'Database' });
    expect(
      await a('zenuml\n  <<db>> A\n  <<svc>> A\n  A->B: hi'),
    ).toMatchObject({
      stereotype: 'svc',
    });
    expect(await a('zenuml\n  A #f00\n  A #0f0\n  A->B: hi')).toMatchObject({
      color: '#0f0',
    });
    expect(await a('zenuml\n  A 200\n  A 300\n  A->B: hi')).toMatchObject({
      width: 300,
    });
    // A group, or a styled line below the first message, redeclares too; a
    // bare or partial redeclaration keeps what it does not restate.
    expect(
      await a('zenuml\n  group G { A as Alice }\n  A as Alicia\n  A->B: hi'),
    ).toMatchObject({ label: 'Alicia' });
    expect(
      await a('zenuml\n  A as Alice\n  A->B: hi\n  A as Alicia #f00'),
    ).toMatchObject({ label: 'Alicia' });
    expect(await a('zenuml\n  A as Alice\n  A #f00\n  A->B: hi')).toMatchObject(
      { label: 'Alice', color: '#f00' },
    );
  }, 30_000);

  it('draws both ZenUML groups around a participant listed in each, overlapping', async () => {
    // What `zenuml-participant-in-two-groups` says; mermaid warns about it
    // neither.
    const body = 'zenuml\n  group G1 { A B }\n  group G2 { B C }\n  A->B: hi';
    expect(await parseWarnings13(body)).toEqual([]);
    const model = await model13<{
      groups: { label?: string; participants: string[] }[];
    }>(body);
    expect(model.groups.map((g) => g.participants)).toEqual([
      ['A', 'B'],
      ['B', 'C'],
    ]);
    const spans = [
      ...(await svg13(body)).matchAll(
        /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*zenuml-group-rect/g,
      ),
    ].map((m) => [Number(m[1]), Number(m[1]) + Number(m[2])]);
    expect(spans).toHaveLength(2);
    expect(spans[1][0]).toBeLessThan(spans[0][1]);
  }, 30_000);
  it('draws a line break in a YAML folded block as a visible `\\n`, and a literal block line by line', async () => {
    // What `yaml-folded-line-break` says; mermaid warns about it neither.
    const clip = 'yaml\na: >\n  b\n  c';
    expect(await drawn13(clip)).toContain('b c\\n');
    expect(await parseWarnings13(clip)).toEqual([]);
    expect(await drawn13('yaml\na: >-\n  b\n\n  c')).toContain('b\\nc');
    expect(await drawn13('yaml\na: >-\n  b\n  c')).toContain('b c');
    const literal = await drawn13('yaml\na: |\n  b\n  c');
    expect(literal).toEqual(expect.arrayContaining(['b', 'c']));
    expect(literal.join(' ')).not.toContain('\\n');
  }, 30_000);

  /** What mermaid 13 draws for a pie embedded in a flowchart. */
  async function renderEmbedded(before: string, rows = '') {
    const mermaid = await bundled13();
    const pie = `${before}pie\n  "x" : 1${rows}`;
    await mermaid.prepare(pie); // loads the inner type
    const body = `flowchart LR\n  A --> chart\n  mermaid chart {\n${pie
      .split('\n')
      .map((l) => `    ${l}`)
      .join('\n')}\n  }`;
    await mermaid.prepare(body);
    return {
      body,
      parsed: await parseWarnings13(body),
      rendered: mermaid.renderSync(body, { id: 'probe' }).warnings,
    };
  }

  it("returns an embedded diagram's warnings from renderSync only, at their place in the host", async () => {
    // Why validate13.ts parses each inner diagram on the async path.
    const { body, parsed, rendered } = await renderEmbedded('', '\n  "x" : 2');
    expect(parsed).toEqual([]);
    expect(rendered).toMatchObject([{ code: 'PIE_DUPLICATE_SLICE' }]);
    const { start } = (rendered[0] as { range: { start: number } }).range;
    expect(body.slice(0, start).split('\n')).toHaveLength(6);
  }, 30_000);

  it('drops every embedded config key but the diagram sections, warning only on render and with no position', async () => {
    // What `embedded-config-ignored` stands on, and its list of sections.
    const config = (key: string) => `---\nconfig:\n  ${key}: {}\n---\n`;
    for (const key of ['theme', 'look', 'themeVariables', 'bogusKey']) {
      const { parsed, rendered } = await renderEmbedded(config(key));
      expect(parsed, key).toEqual([]);
      const dropped = rendered.filter((w) => w.code === 'EMBED_CONFIG_IGNORED');
      expect(dropped, key).toHaveLength(1);
      expect(dropped[0].range, key).toBeUndefined();
    }
    for (const section of EMBED_CONFIG_SECTIONS) {
      const { rendered } = await renderEmbedded(config(section));
      expect(
        rendered.map((w) => w.code),
        section,
      ).not.toContain('EMBED_CONFIG_IGNORED');
    }
  }, 60_000);

  it("draws an embedded diagram's nodes apart from the host's that share their ids", async () => {
    // Why the host's rules no longer read an inner diagram's lines.
    const drawn = await drawn13(
      'flowchart LR\n  A[Host] --> blk\n  mermaid blk {\n    flowchart LR\n      A[Inner] --> B\n  }',
    );
    expect(drawn).toEqual(expect.arrayContaining(['Host', 'Inner', 'B']));
  }, 30_000);
});

describe('mermaid behavior behind four rule messages, on both majors', () => {
  // Each rule's message says what the diagram draws, and on mermaid 13 that
  // mermaid warns. mermaid 12 does not render under jsdom (no
  // `CSSStyleSheet`), so its side is the data its renderer draws from, which
  // the renderer reads as the message says; 13's side is the SVG it draws and
  // the warning `parse` returns.
  const count = (svg: string, cls: string) =>
    svg.split(`class="${cls}"`).length - 1;
  const codes13 = async (body: string) =>
    ((await parseWarnings13(body)) as { code: string }[]).map((w) => w.code);

  it('keeps the first value of a repeated pie slice (pie-duplicate-label)', async () => {
    // "mermaid keeps the first value and ignores this one, so the slice is
    // drawn once, at the first value."
    const body = 'pie\n  "x" : 1\n  "x" : 2\n  "y" : 3';
    const sections = await onBoth(
      body,
      async (b) => [
        ...(
          await probeDb<{ getSections(): Map<string, number> }>(b)
        ).getSections(),
      ],
      async (b) =>
        (
          await model13<{ sections: { label: string; value: number }[] }>(b)
        ).sections.map((s): [string, number] => [s.label, s.value]),
    );
    expect(sections).toEqual([
      ['x', 1],
      ['y', 3],
    ]);
    expect(count(await svg13(body), 'slice')).toBe(2);
    expect(await codes13(body)).toEqual(['PIE_DUPLICATE_SLICE']);
  }, 30_000);

  it('draws no radar-beta curve whose length differs from the axes (radar-curve-length-mismatch)', async () => {
    // "the curve is not drawn; mermaid 13 only warns about it" / "Mermaid
    // reports nothing". mermaid 12's renderer skips a curve whose entries do
    // not number the axes; its db keeps the short curve as written.
    const body =
      'radar-beta\n  axis a, b, c\n  curve short{1, 2}\n  curve full{1, 2, 3}';
    const lengths = await onBoth(
      body,
      async (b) =>
        (await probeDb<{ getCurves(): { entries: number[] }[] }>(b))
          .getCurves()
          .map((c) => c.entries.length),
      async (b) =>
        (await model13<{ curves: { entries: unknown[] }[] }>(b)).curves.map(
          (c) => c.entries.length,
        ),
    );
    expect(lengths).toEqual([2, 3]);
    const svg = await svg13(body);
    expect(count(svg, 'radarCurve-0')).toBe(0);
    expect(count(svg, 'radarCurve-1')).toBe(1);
    expect(await codes13(body)).toEqual(['RADAR_CURVE_SKIPPED']);
  }, 30_000);

  it('draws no eventmodeling relation from a frame no frame declares (eventmodeling-undefined-frame)', async () => {
    // "the arrow never renders; mermaid 13 drops the relation and only warns
    // about it" / "Mermaid drops the relation silently". mermaid 12's
    // `getState`, which its renderer draws, measures text with `getBBox`,
    // which jsdom lacks; a stub is enough, since only the count matters.
    const body =
      'eventmodeling\n  tf 01 ui Screen\n  tf 02 cmd Do ->> 99\n  tf 03 evt Done ->> 02';
    expect((await validateWithMermaidJS(body)).ok).toBe(true);
    const proto = window.SVGElement.prototype as unknown as Record<
      string,
      unknown
    >;
    const had = 'getBBox' in proto;
    if (!had) proto.getBBox = () => ({ x: 0, y: 0, width: 8, height: 16 });
    try {
      const db = await probeDb<{ getState(): { relations: unknown[] } }>(body);
      expect(db.getState().relations).toHaveLength(1);
    } finally {
      if (!had) Reflect.deleteProperty(proto, 'getBBox');
    }
    expect(count(await svg13(body), 'em-relation')).toBe(1);
    expect(await codes13(body)).toEqual(['EVENTMODELING_UNKNOWN_SOURCE']);
  }, 30_000);

  it('draws no wardley-beta link or evolve naming an undeclared component (wardley-undefined-component)', async () => {
    // "mermaid 13 drops the link/evolve and only warns about it" / "Mermaid
    // drops the ... silently". mermaid 12's db keeps the link, which its
    // renderer filters for an endpoint with no node, and has no trend for
    // the evolve.
    const body =
      'wardley-beta\n  component A [0.5, 0.5]\n  component B [0.4, 0.6]\n  A -> B\n  A -> Ghost\n  evolve Ghost 0.8\n  evolve B 0.8';
    const data = await probeDb<{
      getWardleyData(): {
        nodes: { id: string }[];
        links: { source: string; target: string }[];
        trends: { nodeId: string }[];
      };
    }>(body);
    const w12 = data.getWardleyData();
    expect(w12.nodes.map((n) => n.id)).toEqual(['A', 'B']);
    expect(w12.links.map((l) => `${l.source}->${l.target}`)).toEqual([
      'A->B',
      'A->Ghost',
    ]);
    expect(w12.trends.map((t) => t.nodeId)).toEqual(['B']);
    const svg = await svg13(body);
    expect(count(svg, 'wardley-link')).toBe(1);
    expect(count(svg, 'wardley-trend')).toBe(1);
    expect(await codes13(body)).toEqual([
      'WARDLEY_LINK_DROPPED',
      'WARDLEY_UNKNOWN_TARGET',
    ]);
  }, 30_000);
});

describe('mermaid behavior behind the rules for text mermaid drops or misreads', () => {
  it('reads a line holding `direction XX` as a direction statement (direction-text-drops-line)', async () => {
    // "mermaid reads "direction LR" in this line as a direction statement
    // and drops the whole line ... and lays out the diagram/the enclosing
    // subgraph LR". Both majors' flowchart, class, state and ER lexers try
    // `.*direction\s+XX[^\n]*` at every token start.
    type Flow13 = {
      direction: string;
      vertices: { id: string }[];
      subgraphs: { id: string; dir?: string }[];
    };
    const flow = (body: string) =>
      onBoth(
        body,
        async (b) => {
          const db = await probeDb<{
            getVertices(): Map<string, unknown>;
            getDirection(): string;
            getSubGraphs(): { id: string; dir?: string }[];
          }>(b);
          return {
            dir: db.getDirection(),
            ids: [...db.getVertices().keys()],
            sub: db.getSubGraphs().map((s) => `${s.id}:${s.dir}`),
          };
        },
        async (b) => {
          const m = await model13<Flow13>(b);
          return {
            dir: m.direction,
            ids: m.vertices.map((v) => v.id),
            sub: m.subgraphs.map((s) => `${s.id}:${s.dir}`),
          };
        },
      );
    for (const line of [
      'A["Set direction LR"] --> B',
      'A -->|set direction LR| B',
      'A --> B %% direction LR',
      'A["mydirection LRX"] --> B',
      'A --> B; C["direction TD"]',
    ]) {
      expect(await flow(`flowchart TB\n  ${line}\n  B --> C`), line).toEqual({
        dir: 'TB',
        ids: ['B', 'C'],
        sub: [],
      });
    }
    expect(
      await flow(
        'flowchart TB\n  subgraph S\n    A["direction LR"] --> B\n  end',
      ),
    ).toEqual({ dir: 'TB', ids: [], sub: ['S:LR'] });
    // Not read so: other case, no blank after it, an own-line comment, the
    // second line of a label, an accDescr block.
    for (const body of [
      'flowchart TB\n  A["Direction LR"] --> B',
      'flowchart TB\n  A["direction: LR"] --> B',
      'flowchart TB\n  %% direction LR\n  A --> B',
      'flowchart TB\n  A["x\n  direction LR"] --> B',
      'flowchart TB\n  accDescr {\n    direction LR\n  }\n  A --> B',
    ]) {
      expect((await flow(body)).ids, body).toEqual(['A', 'B']);
    }

    // Class, state and ER: the line is dropped and the diagram turns.
    const cls = await onBoth(
      'classDiagram\n  A --> B : set direction LR now',
      async (b) => {
        const db = await probeDb<{
          getDirection(): string;
          getRelations(): unknown[];
        }>(b);
        return [db.getDirection(), db.getRelations().length];
      },
      async (b) => {
        const m = await model13<{ direction: string; relations: unknown[] }>(b);
        return [m.direction, m.relations.length];
      },
    );
    expect(cls).toEqual(['LR', 0]);
    const er = await onBoth(
      'erDiagram\n  A ||--o{ B : "direction LR"',
      async (b) => {
        const db = await probeDb<{
          getDirection(): string;
          getRelationships(): unknown[];
        }>(b);
        return [db.getDirection(), db.getRelationships().length];
      },
      async (b) => {
        const m = await model13<{
          direction: string;
          relationships: unknown[];
        }>(b);
        return [m.direction, m.relationships.length];
      },
    );
    expect(er).toEqual(['LR', 0]);
    const state = 'stateDiagram-v2\n  A --> B : set direction LR';
    expect(
      (await probeDb<{ getDirection(): string }>(state)).getDirection(),
    ).toBe('LR');
    const s13 = await model13<{ direction: string; transitions: unknown[] }>(
      state,
    );
    expect([s13.direction, s13.transitions.length]).toEqual(['LR', 0]);
    // A class body and a namespace are read in another state.
    expect(
      await drawn13(
        'classDiagram\n  namespace N {\n    class A["direction LR"]\n  }',
      ),
    ).toContain('direction LR');
    // mermaid 13 no longer does it in C4 diagrams (mermaid 12 rejects this).
    expect(await drawn13('C4Context\n  Person(a, "direction LR")')).toContain(
      'direction LR',
    );
    // The state and ER lexers are case-insensitive, so any case is read
    // there; flowchart and class read the rule as written.
    const relationships = (b: string) =>
      onBoth(
        b,
        async (body) =>
          (
            await probeDb<{ getRelationships(): unknown[] }>(body)
          ).getRelationships().length,
        async (body) =>
          (await model13<{ relationships: unknown[] }>(body)).relationships
            .length,
      );
    for (const label of ['Direction LR here', 'direction lr', 'DIRECTION Lr']) {
      expect(
        await relationships(`erDiagram\n  C ||--o{ D : "${label}"`),
        label,
      ).toBe(0);
    }
    for (const line of [
      'X : going direction lr',
      'X : going Direction LR text',
      'Direction LR text',
    ]) {
      const body = `stateDiagram-v2\n  ${line}\n  Y : ok`;
      expect(
        (await probeDb<{ getDirection(): string }>(body)).getDirection(),
        line,
      ).toBe('LR');
      expect((await model13<{ direction: string }>(body)).direction).toBe('LR');
      expect(await drawn13(body), line).not.toContain(
        line.replace(/^X : /, ''),
      );
    }
    expect(
      await drawn13('classDiagram\n  class A["go Direction LR"]'),
    ).toContain('go Direction LR');
    // A crow's foot opens no entity block: a line below it is read the same.
    expect(
      await relationships(
        'erDiagram\n  A ||--o{ B : places\n  C ||--|| D : "see direction LR"',
      ),
    ).toBe(1);
  }, 60_000);
  it('reads an accDescr block to the first `}` (unclosed-acc-descr)', async () => {
    // "never closed, so mermaid draws nothing after it: every line below is
    // dropped, and the description too" / "closed by the `}` on line N ...:
    // mermaid reads everything up to it as description text".
    const flowchart =
      'flowchart LR\n  A --> B\n  accDescr { Order flow\n  B --> C';
    expect(
      await onBoth(
        flowchart,
        async (b) => {
          const db = await probeDb<{
            getVertices(): Map<string, unknown>;
            getAccDescription(): string;
          }>(b);
          return [[...db.getVertices().keys()], db.getAccDescription()];
        },
        async (b) => {
          const m = await model13<{
            vertices: { id: string }[];
            accDescr: string;
          }>(b);
          return [m.vertices.map((v) => v.id), m.accDescr];
        },
      ),
    ).toEqual([['A', 'B'], '']);
    const sequence =
      'sequenceDiagram\n  A->>B: hi\n  accDescr { x\n  B->>C: yo';
    expect(
      (await probeDb<{ getMessages(): unknown[] }>(sequence)).getMessages(),
    ).toHaveLength(1);
    expect(await drawn13(sequence)).not.toContain('yo');
    const state = 'stateDiagram-v2\n  A --> B\n  accDescr { x\n  B --> C';
    expect(await drawn13(state)).not.toContain('C');
    expect((await validateWithMermaidJS(state)).ok).toBe(true);
    // A later block's `}` closes it: the lines up to it are the description.
    const closedLate =
      'stateDiagram-v2\n  accDescr { Order flow\n  state X {\n    A --> B\n  }\n  X --> Y';
    expect(
      (
        await probeDb<{ getAccDescription(): string }>(closedLate)
      ).getAccDescription(),
    ).toBe('Order flow\nstate X {\nA --> B');
    expect((await model13<{ accDescr: string }>(closedLate)).accDescr).toBe(
      'Order flow\nstate X {\nA --> B',
    );
    const radar =
      'radar-beta\n  axis x, y\n  accDescr { Scores\n  curve a{1, 2}';
    expect(
      await onBoth(
        radar,
        async (b) =>
          (await probeDb<{ getCurves(): unknown[] }>(b)).getCurves().length,
        async (b) => (await model13<{ curves: unknown[] }>(b)).curves.length,
      ),
    ).toBe(0);
    // Never closed: requirement and radar diagrams reject it on both majors.
    for (const body of [
      'radar-beta\n  axis x, y\n  curve a{1, 2}\n  accDescr { x\n  max 10',
      'requirementDiagram\n  requirement r {\n  id: 1\n  }\n  accDescr { x\n  e - satisfies -> r',
    ]) {
      expect((await validateWithMermaidJS(body)).ok, body).toBe(false);
    }
    // xychart: mermaid 13 warns, mermaid 12 drops the rest silently.
    const xy =
      'xychart\n  x-axis [a, b]\n  bar [1, 2]\n  accDescr { x\n  line [2, 3]';
    expect(await parseWarnings13(xy)).toMatchObject([
      { code: 'XYCHART_UNCLOSED_DESCRIPTION' },
    ]);
    expect((await validateWith12(xy)).ok).toBe(true);
  }, 60_000);
  it('draws a %% run straight on from text, and reads %% in axisFormat as d3 does (trailing-comment-drawn)', async () => {
    // The rule leaves these alone: the text is drawn as written, and in a
    // gantt axisFormat `%%` is d3's literal percent.
    for (const [body, text] of [
      ['sequenceDiagram\n  A->>B: 50%% done', '50%% done'],
      [
        'sequenceDiagram\n  A->>B: see https://x.io/a%%20b',
        'https://x.io/a%%20b',
      ],
      ['stateDiagram-v2\n  A : 50%% done', '50%% done'],
    ]) {
      expect((await drawn13(body)).join('|'), body).toContain(text);
    }
    expect(
      await drawn13(
        'gantt\n  dateFormat YYYY-MM-DD\n  axisFormat %d%%\n  section S\n  T :a, 2024-01-01, 3d',
      ),
    ).toContain('01%');
  }, 60_000);
  it('draws a trailing `%%` comment after text that runs to the end of the line (trailing-comment-drawn)', async () => {
    // "mermaid draws `%% c` as part of this line's text" / "reads `%% c` and
    // the next line into this relation, and draws a class "DuckCat"".
    expect(
      await onBoth(
        'sequenceDiagram\n  A->>B: hi %% c',
        async (b) =>
          (await probeDb<{ getMessages(): { message: string }[] }>(b))
            .getMessages()
            .map((m) => m.message),
        async (b) =>
          (
            await model13<{ statements: { kind: string; text: string }[] }>(b)
          ).statements
            .filter((m) => m.kind === 'message')
            .map((m) => m.text),
      ),
    ).toEqual(['hi %% c']);
    expect(
      await onBoth(
        'journey\n  title Day %% c\n  section S\n    Wake: 5: Me',
        async (b) =>
          (await probeDb<{ getDiagramTitle(): string }>(b)).getDiagramTitle(),
        async (b) => (await model13<{ title: string }>(b)).title,
      ),
    ).toBe('Day %% c');
    const merged =
      'classDiagram\n  Animal <|-- Duck %% ducks\n  Cat : +int age';
    expect(
      await onBoth(
        merged,
        async (b) => [
          ...(await probeDb<{ getClasses(): Map<string, unknown> }>(b))
            .getClasses()
            .keys(),
        ],
        async (b) =>
          (await model13<{ classes: { id: string }[] }>(b)).classes.map(
            (c) => c.id,
          ),
      ),
    ).toEqual(['Animal', 'DuckCat']);
    // What mermaid 13 draws for each kind the rule reads.
    for (const body of [
      'sequenceDiagram\n  participant A as Alice %% c\n  A->>B: hi',
      'sequenceDiagram\n  A->>B: hi\n  loop daily %% c\n  A->>B: x\n  end',
      'classDiagram\n  Animal : +int x %% c',
      'classDiagram\n  class A {\n    +int y %% c\n  }',
      'stateDiagram-v2\n  A --> B : go %% c',
      'stateDiagram-v2\n  A --> B\n  note left of A : n %% c',
      'mindmap\n  root\n    A %% c',
      'kanban\n  Todo %% c\n    t1[A]',
      'timeline\n  2020 : A %% c',
      'ishikawa-beta\n  Problem\n    Cause A %% c',
      'gantt\n  title G %% c\n  dateFormat YYYY-MM-DD\n  section S\n  T1 : 2024-01-01, 3d',
      'quadrantChart\n  title Q %% c\n  x-axis Low --> High\n  P1: [0.3, 0.5]',
      'C4Context\n  title Sys %% c\n  Person(a, "A")',
      'requirementDiagram\n  requirement r {\n  id: 1\n  text: t %% c\n  }',
      'zenuml\n  A->B: hi %% c',
    ]) {
      expect(
        (await drawn13(body)).some((t) => t.includes('%% c')),
        body,
      ).toBe(true);
    }
    expect(await drawn13('block-beta\n  a["A"] %% c\n  b')).toEqual(
      expect.arrayContaining(['%%', 'c']),
    );
    // A real comment where the statement's text has ended.
    for (const body of [
      'stateDiagram-v2\n  A --> B %% c',
      'pie\n  "A" : 1 %% c',
      'gantt\n  dateFormat YYYY-MM-DD\n  section S\n  T1 : 2024-01-01, 3d %% c',
      'kanban\n  Todo\n    t1[A] %% c',
      'mindmap\n  root\n    B[Square] %% c',
      'classDiagram\n  Animal <|-- Duck %% c',
      'sequenceDiagram\n  A->>B: hi\n  rect rgb(0,0,255) %% c\n  A->>B: x\n  end',
    ]) {
      expect(
        (await drawn13(body)).some((t) => t.includes('%%')),
        body,
      ).toBe(false);
    }
  }, 60_000);
  it('cuts state note and alias text (state-truncated-text)', async () => {
    // "drops the character right after the `:`" / "ends this state's text at
    // the second `:`", and the fixed forms draw the whole text.
    const cases: [string, string, string][] = [
      ['stateDiagram-v2\n  A --> B\n  note left of A:hello', 'ello', 'hello'],
      ['stateDiagram-v2\n  A --> B\n  note left of A: hello', 'hello', 'ello'],
      ['stateDiagram-v2\n  state "d" as A : x : y\n  A --> B', 'x', 'y'],
      ['stateDiagram-v2\n  state "d" as A : x #58; y\n  A --> B', 'x : y', '%'],
    ];
    for (const [body, has, lacks] of cases) {
      const drawn = await drawn13(body);
      expect(drawn, body).toContain(has);
      expect(
        drawn.some((t) => t === lacks),
        body,
      ).toBe(false);
    }
    expect(
      await onBoth(
        'stateDiagram-v2\n  A --> B\n  note left of A:hello',
        async (b) =>
          (
            await probeDb<{
              getData(): { nodes: { label?: string; shape?: string }[] };
            }>(b)
          )
            .getData()
            .nodes.filter((n) => n.shape === 'note')
            .map((n) => n.label),
        async (b) =>
          (await model13<{ notes: { text: string }[] }>(b)).notes.map((n) =>
            n.text.trim(),
          ),
      ),
    ).toEqual(['ello']);
    // A second `:` in a note's text is an error on both majors, spaced or
    // not, so the rule leaves that line to the syntax error.
    for (const body of [
      'stateDiagram-v2\n  A --> B\n  note right of A:12:30',
      'stateDiagram-v2\n  A --> B\n  note right of A: 12:30',
    ]) {
      expect((await validateWithMermaidJS(body)).ok, body).toBe(false);
    }
  }, 60_000);
  it('ignores gantt excludes words other than weekends, day names and dates (gantt-ignored-exclude)', async () => {
    // "mermaid ignores `weekend` in this `excludes` list, so the schedule
    // runs through that day", and the fixed words take effect.
    const chart = (list: string) =>
      `gantt\n  dateFormat YYYY-MM-DD\n  excludes ${list}\n  section S\n  R : 2024-01-02, 2024-01-20\n  T : 2024-01-04, 4d`;
    const width13 = async (list: string) =>
      [
        ...(await svg13(chart(list))).matchAll(
          /<rect[^>]*class="task[^"]*"[^>]*>/g,
        ),
      ].map((m) => Number(/width="([^"]*)"/.exec(m[0])?.[1]))[1];
    const end12 = async (list: string) =>
      (await probeDb<{ getTasks(): { endTime: Date }[] }>(chart(list)))
        .getTasks()[1]
        .endTime.toISOString()
        .slice(0, 10);
    for (const ignored of ['2023-01-01', 'weekend', 'sat, sun', 'sundays']) {
      expect(await end12(ignored), ignored).toBe('2024-01-08');
    }
    expect(await end12('weekends')).toBe('2024-01-10');
    expect(await end12('saturday, sunday')).toBe('2024-01-10');
    const none = await width13('2023-01-01');
    for (const ignored of [
      'weekend',
      'sat, sun',
      'sundays',
      'satruday',
      'Fri',
    ]) {
      expect(await width13(ignored), ignored).toBe(none);
    }
    expect(await width13('weekends')).toBeGreaterThan(none);
    expect(await width13('Saturday SUNDAY')).toBe(await width13('weekends'));
    expect(await width13('friday')).toBeGreaterThan(none);
  }, 60_000);
  it('reads some words in one case only (keyword-case-ignored)', async () => {
    // "mermaid reads `horizontal` in this case only: it ignores `Horizontal`,
    // and draws the chart vertical", and the same for a directive key, a C4
    // argument and a venn style key. mermaid 13 says nothing about any.
    const orientation12 = async (body: string) =>
      (
        await probeDb<{ getChartConfig(): { chartOrientation: string } }>(body)
      ).getChartConfig().chartOrientation;
    const xy = (word: string) =>
      `xychart-beta ${word}\n  x-axis [a, b]\n  bar [1, 2]`;
    expect(await orientation12(xy('Horizontal'))).toBe('vertical');
    expect(await orientation12(xy('horizontal'))).toBe('horizontal');
    // 13 draws a vertical chart's value axis from the top down.
    expect((await drawn13(xy('Horizontal'))).slice(2, 4)).toEqual(['2', '1.9']);
    expect((await drawn13(xy('horizontal'))).slice(2, 4)).toEqual(['1', '1.1']);

    const bg12 = async (body: string) =>
      (
        await probeDb<{ getC4ShapeArray(): { bgColor?: string }[] }>(body)
      ).getC4ShapeArray()[0].bgColor ?? null;
    const c4 = (name: string) =>
      `C4Context\n  Person(a, "A", \$${name}="#ff0000")`;
    expect(await bg12(c4('BgColor'))).toBeNull();
    expect(await bg12(c4('bgColor'))).toBe('#ff0000');
    expect(await svg13(c4('BgColor'))).not.toContain('#ff0000');
    expect(await svg13(c4('bgColor'))).toContain('#ff0000');

    const venn = (key: string) =>
      `venn-beta\n  set A\n  set B\n  style A ${key}: #ff0000`;
    expect(withoutStyleElements(await svg13(venn('Fill')))).not.toContain(
      '#ff0000',
    );
    expect(withoutStyleElements(await svg13(venn('fill')))).toContain(
      '#ff0000',
    );

    // forest's node fill, drawn only when the directive is read.
    const forest = (key: string) =>
      `%%{${key}: {"theme": "forest"}}%%\nflowchart LR\n  A --> B`;
    for (const key of ['INIT', 'Init', 'INITIALIZE']) {
      expect(await svg13(forest(key)), key).not.toMatch(/cde498/i);
    }
    expect(await svg13(forest('init'))).toMatch(/cde498/i);
    expect(await svg13(forest('initialize'))).toMatch(/cde498/i);
    for (const body of [
      xy('Horizontal'),
      c4('BgColor'),
      venn('Fill'),
      forest('INIT'),
    ]) {
      expect(await parseWarnings13(body), body).toEqual([]);
    }
  }, 60_000);
  it('splits a sequence link at its first @ (sequence-link-label-cut)', async () => {
    // "mermaid opens the whole text ... from a menu entry ..." and "drops the
    // character before the `@`", and the fixed forms read as meant.
    const links = (link: string) =>
      onBoth(
        `sequenceDiagram\n  participant A\n  ${link}\n  A->>A: x`,
        async (b) =>
          (
            await probeDb<{
              getActors(): Map<string, { links: Record<string, string> }>;
            }>(b)
          )
            .getActors()
            .get('A')?.links,
        async (b) =>
          (
            await model13<{
              participants: { id: string; links?: Record<string, string> }[];
            }>(b)
          ).participants.find((p) => p.id === 'A')?.links,
      );
    expect(await links('link A: Docs https://example.com')).toEqual({
      'Docs https://example.c': 'Docs https://example.com',
    });
    expect(await links('link A: Docs@https://example.com')).toEqual({
      Doc: 'https://example.com',
    });
    expect(await links('link A: Docs @ https://example.com')).toEqual({
      Docs: 'https://example.com',
    });
    expect(await links('link A: Docs @https://example.com')).toEqual({
      Docs: 'https://example.com',
    });
    // "has no label before its `@`, so mermaid draws its menu entry as ...".
    expect(await links('link A: @ https://example.com')).toEqual({
      '@ https://example.co': 'https://example.com',
    });
  }, 60_000);
  it('reads `link` before an arrow as a participant (sequence-link-label-cut)', async () => {
    // The lexer takes `link` for the keyword only before blanks and a
    // character outside `[^/\\+()<>:\n,;\s-]`, so these lines are messages
    // from a participant named `link`, their text drawn as written.
    for (const [arrow, text] of [
      ['->>', 'see https://x.io'],
      ['-)', 'Visit@https://x.io'],
    ]) {
      const body = `sequenceDiagram\n  participant link\n  link ${arrow} B: ${text}`;
      expect(await drawn13(body), body).toContain(text);
      const db = await probeDb<{
        getMessages(): { from: string; message: string }[];
      }>(body);
      expect(
        db.getMessages().map((m) => [m.from, m.message]),
        body,
      ).toContainEqual(['link', text]);
    }
  }, 60_000);
});

describe('mermaid behavior behind the rules for statements mermaid reads differently than written', () => {
  it('keeps a node in the first subgraph or flow that lists it (node-in-two-containers)', async () => {
    // "mermaid keeps a node in the first subgraph that lists it: subgraph
    // "b" does not contain it", whether the first lists it bare or in an
    // edge; a container nested in the first still holds it.
    type Sub12 = { id: string; nodes: string[] };
    type Sub13 = { id: string; nodes: string[] };
    const read12 = async (b: string) =>
      (await probeDb<{ getSubGraphs(): Sub12[] }>(b))
        .getSubGraphs()
        .map((s) => [s.id, s.nodes]);
    const read13 = async (b: string) =>
      (await model13<{ subgraphs: Sub13[] }>(b)).subgraphs.map((s) => [
        s.id,
        s.nodes,
      ]);
    expect(
      await onBoth(
        'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    A\n    B\n  end',
        read12,
        read13,
      ),
    ).toEqual([
      ['a', ['A']],
      ['b', ['B']],
    ]);
    expect(
      await onBoth(
        'flowchart TD\n  subgraph a\n    A --> C\n  end\n  subgraph b\n    A\n  end',
        read12,
        read13,
      ),
    ).toEqual([
      ['a', ['C', 'A']],
      ['b', []],
    ]);
    // Written at the top level first, the node moves into the subgraph.
    expect(
      await read13('flowchart TD\n  A\n  subgraph b\n    A\n  end'),
    ).toEqual([['b', ['A']]]);
    // agentflow: the later flow is empty on both majors.
    const flows12 = await probeDb<{
      subGraphs: { id: string; nodes: string[] }[];
    }>('agentflow\n  flow f1\n    A --> B\n  end\n  flow f2\n    A\n  end');
    expect(flows12.subGraphs.map((s) => [s.id, s.nodes])).toEqual([
      ['f1', ['B', 'A']],
      ['f2', []],
    ]);
    const flows13 = await model13<{ flows: { id: string; nodes: string[] }[] }>(
      'agentflow\n  flow f1\n    A --> B\n  end\n  flow f2\n    A\n  end',
    );
    expect(flows13.flows.map((s) => [s.id, s.nodes])).toEqual([
      ['f1', ['B', 'A']],
      ['f2', []],
    ]);
    // mermaid itself says nothing.
    expect(
      await parseWarnings13(
        'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    A\n  end',
      ),
    ).toEqual([]);
  }, 60_000);

  it('creates or ignores a target that names nothing (undefined-target)', async () => {
    // "mermaid creates one, so the diagram gains a state" / "a node", and the
    // rest are "applied to nothing" / "attached to nothing": no target, and
    // no warning from mermaid 13.
    const states = await onBoth(
      'stateDiagram-v2\n  A --> B\n  note left of Bb : typo',
      async (b) => [
        ...(await probeDb<{ getStates(): Map<string, unknown> }>(b))
          .getStates()
          .keys(),
      ],
      async (b) =>
        (await model13<{ states: { id: string }[] }>(b)).states.map(
          (x) => x.id,
        ),
    );
    expect(states).toEqual(['A', 'B', 'Bb']);
    expect(
      await drawn13('stateDiagram-v2\n  A --> B\n  NOTE LEFT OF Bb : typo'),
    ).toContain('Bb');
    const vertices = await onBoth(
      'agentflow\n  A["a"] --> B["b"]\n  style C fill:#f00',
      async (b) => [
        ...(
          await probeDb<{ vertices: Map<string, unknown> }>(b)
        ).vertices.keys(),
      ],
      async (b) =>
        (await model13<{ vertices: { id: string }[] }>(b)).vertices.map(
          (x) => x.id,
        ),
    );
    expect(vertices).toEqual(['A', 'B', 'C']);
    // Nothing created, nothing applied.
    const flow = (b: string) =>
      onBoth(
        b,
        async (x) => [
          ...(await probeDb<{ getVertices(): Map<string, unknown> }>(x))
            .getVertices()
            .keys(),
        ],
        async (x) =>
          (await model13<{ vertices: { id: string }[] }>(x)).vertices.map(
            (v) => v.id,
          ),
      );
    expect(
      await flow(
        'flowchart TD\n  A --> B\n  class C hot\n  classDef hot fill:#f00',
      ),
    ).toEqual(['A', 'B']);
    expect(
      await flow('flowchart TD\n  A --> B\n  click C "https://x.io"'),
    ).toEqual(['A', 'B']);
    expect(
      await flow(
        'agentflow\n  A["a"] --> B["b"]\n  class C hot\n  classDef hot fill:#f00',
      ),
    ).toEqual(['A', 'B']);
    const classes = (b: string) =>
      onBoth(
        b,
        async (x) => [
          ...(await probeDb<{ getClasses(): Map<string, unknown> }>(x))
            .getClasses()
            .keys(),
        ],
        async (x) =>
          (await model13<{ classes: { id: string }[] }>(x)).classes.map(
            (c) => c.id,
          ),
      );
    for (const line of [
      'cssClass "C" hot\n  classDef hot fill:#f00',
      'click C href "https://x.io"',
      'note for Z "hi"',
      'style Z fill:#f00',
    ]) {
      expect(await classes(`classDiagram\n  class A\n  ${line}`), line).toEqual(
        ['A'],
      );
    }
    expect(
      await onBoth(
        'erDiagram\n  A ||--o{ B : has\n  style Z fill:#f00\n  class Y hot',
        async (x) => [
          ...(await probeDb<{ getEntities(): Map<string, unknown> }>(x))
            .getEntities()
            .keys(),
        ],
        async (x) =>
          (await model13<{ entities: { name: string }[] }>(x)).entities.map(
            (e) => e.name,
          ),
      ),
    ).toEqual(['A', 'B']);
    expect(
      await onBoth(
        'block-beta\n  A B\n  class Typo hot\n  classDef hot fill:#f00',
        async (x) =>
          (await probeDb<{ getBlocks(): { id: string }[] }>(x))
            .getBlocks()
            .map((b) => b.id),
        async (x) =>
          (await model13<{ blocks: { id: string }[] }>(x)).blocks.map(
            (b) => b.id,
          ),
      ),
    ).toEqual(['A', 'B']);
    // A quadrant point whose class is not defined keeps the default fill.
    const quadrant =
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  classDef hot color: #ff0000\n  P:::hot: [0.3, 0.5]\n  Q:::cold: [0.6, 0.5]';
    const fills = (
      await probeDb<{
        getQuadrantData(): {
          points: { text: { text: string }; fill: string }[];
        };
      }>(quadrant)
    )
      .getQuadrantData()
      .points.map((p) => [p.text.text, p.fill]);
    expect(fills.find(([t]) => t === 'P')?.[1]).toBe('#ff0000');
    expect(fills.find(([t]) => t === 'Q')?.[1]).not.toBe('#ff0000');
    expect([
      ...(
        await model13<{ classes: Map<string, unknown> }>(quadrant)
      ).classes.keys(),
    ]).toEqual(['hot']);
    for (const body of [
      'stateDiagram-v2\n  A --> B\n  note left of Bb : typo\n  style Cc fill:#f00',
      'agentflow\n  A["a"] --> B["b"]\n  style C fill:#f00',
      'flowchart TD\n  A --> B\n  class C hot\n  classDef hot fill:#f00',
      'classDiagram\n  class A\n  cssClass "C" hot\n  note for Z "hi"',
      'erDiagram\n  A ||--o{ B : has\n  style Z fill:#f00',
      'block-beta\n  A B\n  class Typo hot\n  classDef hot fill:#f00',
      quadrant,
    ]) {
      expect(await parseWarnings13(body), body).toEqual([]);
    }
  }, 60_000);

  it('reads every gantt task with the last dateFormat (gantt-date-format-replaced)', async () => {
    // "mermaid reads every task's dates with the last one, the tasks above
    // this line too": `01-02-2024` under DD-MM-YYYY starts on 2 January once
    // a later line sets YYYY-MM-DD, on both majors, and in any case.
    const body =
      'gantt\n  dateFormat DD-MM-YYYY\n  Design : 01-02-2024, 3d\n  dateFormat YYYY-MM-DD\n  Build : 2024-02-05, 5d';
    const starts12 = (
      await probeDb<{
        getTasks(): { task: string; startTime: Date }[];
      }>(body)
    )
      .getTasks()
      .map((t) => [t.task.trim(), t.startTime.toISOString().slice(0, 10)]);
    expect(starts12).toEqual([
      ['Design', '2024-01-02'],
      ['Build', '2024-02-05'],
    ]);
    expect((await model13<{ dateFormat: string }>(body)).dateFormat).toBe(
      'YYYY-MM-DD',
    );
    // 13 draws the chart exactly as if the task were written 2024-01-02.
    const bars = async (b: string) =>
      [...(await svg13(b)).matchAll(/<rect[^>]*class="task[^"]*"[^>]*>/g)].map(
        (r) => [
          / x="([\d.]+)"/.exec(r[0])?.[1],
          /width="([\d.]+)"/.exec(r[0])?.[1],
        ],
      );
    expect(await bars(body)).toEqual(
      await bars(
        'gantt\n  dateFormat YYYY-MM-DD\n  Design : 2024-01-02, 3d\n  Build : 2024-02-05, 5d',
      ),
    );
    expect(await bars(body)).not.toEqual(
      await bars(
        'gantt\n  dateFormat DD-MM-YYYY\n  Design : 01-02-2024, 3d\n  Build : 05-02-2024, 5d',
      ),
    );
    expect(
      (
        await model13<{ dateFormat: string }>(
          'gantt\n  DATEFORMAT DD-MM-YYYY\n  A : 01-02-2024, 3d',
        )
      ).dateFormat,
    ).toBe('DD-MM-YYYY');
    expect(await parseWarnings13(body)).toEqual([]);
  }, 60_000);

  it('keeps the last of a repeated setting (setting-replaced)', async () => {
    // "mermaid keeps only the last one", on both majors, with no warning.
    const title = 'pie\n  title T1\n  "a" : 1\n  title T2';
    expect(
      (await probeDb<{ getDiagramTitle(): string }>(title)).getDiagramTitle(),
    ).toBe('T2');
    expect((await model13<{ title: string }>(title)).title).toBe('T2');
    expect(await parseWarnings13(title)).toEqual([]);
    // The other title forms: a sequence `title: One` titles "One", a
    // quadrant `title:One` ":One".
    const seqTitle = 'sequenceDiagram\n  title: One\n  A->>B: hi';
    expect(
      (
        await probeDb<{ getDiagramTitle(): string }>(seqTitle)
      ).getDiagramTitle(),
    ).toBe('One');
    expect(await drawn13(seqTitle)).toContain('One');
    expect(await drawn13(seqTitle)).not.toContain(': One');
    const quadTitle =
      'quadrantChart\n  title:One\n  x-axis L --> H\n  y-axis L --> H\n  P: [0.3, 0.5]';
    expect(await drawn13(quadTitle)).toContain(':One');
    expect(
      (
        await probeDb<{ getDiagramTitle(): string }>(quadTitle)
      ).getDiagramTitle(),
    ).toBe(':One');
    const acc = 'flowchart TD\n  accTitle: One\n  A --> B\n  accTitle: Two';
    expect((await probeDb<{ getAccTitle(): string }>(acc)).getAccTitle()).toBe(
      'Two',
    );
    expect(await svg13(acc)).toContain('>Two<');
    expect(await svg13(acc)).not.toContain('>One<');
    const descr =
      'sequenceDiagram\n  accDescr {\n    one\n  }\n  A->>B: hi\n  accDescr {\n    two\n  }';
    expect(
      (
        await probeDb<{ getAccDescription(): string }>(descr)
      ).getAccDescription(),
    ).toBe('two');
    expect(await svg13(descr)).not.toContain('>one<');
    const direction =
      'flowchart TD\n  subgraph S\n    direction LR\n    A --> B\n    direction BT\n  end';
    expect(
      (
        await probeDb<{ getSubGraphs(): { dir?: string }[] }>(direction)
      ).getSubGraphs()[0].dir,
    ).toBe('BT');
    expect(await parseWarnings13(direction)).toEqual([]);
    const columns = 'block-beta\n  columns 2\n  A B C\n  columns 3';
    expect(
      (await probeDb<{ getColumns(id: string): number }>(columns)).getColumns(
        'root',
      ),
    ).toBe(3);
    const axis =
      'quadrantChart\n  x-axis Low --> High\n  x-axis Cold --> Hot\n  y-axis Low --> High\n  P: [0.3, 0.5]';
    const drawn = await drawn13(axis);
    expect(drawn).toContain('Cold');
    expect(drawn).not.toContain('Low --> High');
    expect(
      (
        await probeDb<{
          getQuadrantData(): { axisLabels: { text: string }[] };
        }>(axis)
      )
        .getQuadrantData()
        .axisLabels.map((a) => a.text)
        .slice(0, 2),
    ).toEqual(['Cold', 'Hot']);
    // JSON keeps the last of a key written twice: the init directive with
    // "forest" then "dark" draws exactly as "dark" alone.
    const init = (json: string) =>
      svg13(`%%{init: ${json}}%%\nflowchart TD\n  A --> B`);
    expect(await init('{"theme": "forest", "theme": "dark"}')).toBe(
      await init('{"theme": "dark"}'),
    );
    expect(await init('{"theme": "forest", "theme": "dark"}')).not.toBe(
      await init('{"theme": "forest"}'),
    );
  }, 60_000);

  it('draws a radar curve at one radius when min is not below max (radar-min-above-max, radar-duplicate-axis)', async () => {
    const curve = async (b: string) =>
      /<path[^>]*radarCurve[^>]*\bd="([^"]*)"/.exec(await svg13(b))?.[1];
    const base = 'radar-beta\n  axis a, b, c\n  curve c1{1, 2, 3}';
    // "on the rim": with min above max every point sits at the outer radius,
    // as it does for values all equal to max.
    expect(await curve(`${base}\n  max 1\n  min 5`)).toBe(
      await curve('radar-beta\n  axis a, b, c\n  curve c1{1, 1, 1}\n  max 1'),
    );
    // With no max, the largest value is the top: min 5 does the same.
    expect(await curve(`${base}\n  min 5`)).toBe(
      await curve(`${base}\n  max 1\n  min 5`),
    );
    // A min equal to max is 13's own warning, so the rule leaves it to 13.
    expect(
      (
        (await parseWarnings13(`${base}\n  max 3\n  min 3`)) as {
          code: string;
        }[]
      ).map((w) => w.code),
    ).toEqual(['RADAR_EMPTY_RANGE']);
    expect(await parseWarnings13(`${base}\n  max 1\n  min 5`)).toEqual([]);
    const options12 = (
      await probeDb<{ getOptions(): { min: number; max: number } }>(
        `${base}\n  max 1\n  min 5`,
      )
    ).getOptions();
    expect([options12.min, options12.max]).toEqual([5, 1]);
    // A keyed curve naming an axis twice: the first value is drawn.
    const keyed =
      'radar-beta\n  axis a, b, c\n  curve c1{a: 1, a: 2, b: 3, c: 4}';
    expect(await curve(keyed)).toBe(
      await curve('radar-beta\n  axis a, b, c\n  curve c1{a: 1, b: 3, c: 4}'),
    );
    expect(await parseWarnings13(keyed)).toEqual([]);
    expect(
      (
        await probeDb<{ getCurves(): { entries: number[] }[] }>(keyed)
      ).getCurves()[0].entries,
    ).toEqual([1, 3, 4]);
  }, 60_000);

  it('draws a labelled block edge with its end arrowhead only (block-labelled-edge-start)', async () => {
    const heads = async (b: string) =>
      (await svg13(b)).match(/class="[^"]*marker"[^>]*\bd="[^"]*"/g)?.length ??
      0;
    const edge = (e: string) => `block-beta\n  A B\n  ${e}`;
    expect(await heads(edge('A <--> B'))).toBe(2);
    expect(await heads(edge('A <-- "x" --> B'))).toBe(1);
    expect(await heads(edge('A -- "x" --> B'))).toBe(1);
    // No blank before the opening reads the same; an open end draws none.
    expect(await heads(edge('A<--"x"-->B'))).toBe(1);
    expect(await heads(edge('A <-- "x" --- B'))).toBe(0);
    expect(await heads(edge('A <-. "x" .- B'))).toBe(0);
    expect(await parseWarnings13(edge('A <-- "x" --> B'))).toEqual([]);
    expect(
      (
        await probeDb<{ getEdges(): { arrowTypeStart: string }[] }>(
          edge('A <-- "x" --> B'),
        )
      ).getEdges()[0].arrowTypeStart,
    ).toBe('arrow_open');
    expect(
      (
        await probeDb<{
          getEdges(): { arrowTypeStart: string; arrowTypeEnd: string }[];
        }>(edge('A<--"x"---B'))
      ).getEdges()[0],
    ).toMatchObject({ arrowTypeStart: 'arrow_open', arrowTypeEnd: '' });
    expect(
      (
        await probeDb<{ getEdges(): { arrowTypeStart: string }[] }>(
          edge('A <--> B'),
        )
      ).getEdges()[0].arrowTypeStart,
    ).toBe('arrow_point');
  }, 60_000);

  it('draws a quadrant colour without # on mermaid 13 only (quadrant-color-without-hash)', async () => {
    const body =
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00, stroke-color: 0f0';
    // mermaid 12 hands the value to the SVG as written: fill="f00".
    const point12 = (
      await probeDb<{
        getQuadrantData(): { points: { fill: string; strokeColor: string }[] };
      }>(body)
    ).getQuadrantData().points[0];
    expect([point12.fill, point12.strokeColor]).toEqual(['f00', '0f0']);
    // mermaid 13 adds the #, and draws the point as `color: #f00` does.
    const circle = async (b: string) =>
      /<circle[^>]*fill="[^"]*"[^>]*>/.exec(await svg13(b))?.[0];
    expect(await circle(body)).toContain('fill="#f00" stroke="#0f0"');
    expect(await circle(body)).toBe(
      await circle(body.replace('f00', '#f00').replace('0f0', '#0f0')),
    );
    expect(await parseWarnings13(body)).toEqual([]);
  }, 60_000);
});
