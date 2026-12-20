import { describe, expect, it } from 'vitest';
import { validateWithMermaidJS } from '../src/validate.js';

// Where mermaid 13, the default, places each syntax error: one row per broken
// diagram, with the 1-indexed line and column counted in the body as written
// (comments, directives, blank lines and front matter included).
//
// The inputs are the ones the legacy mermaid 12 pipeline's position logic was
// built against (`validate.test.ts`, "syntax error position"): tokens that
// span a line break, input that runs out mid-construct, Langium grammars,
// errors a diagram's own module raises after parsing, and lines mermaid 12
// removed before it counted. mermaid 13 reports its own position for all of
// them, so these rows pin mermaid's behavior: a mermaid bump that moves one
// fails here.
const CASES: ReadonlyArray<readonly [body: string, line: number, col: number]> =
  [
    ['flowchart TD\n  A --> B\n  B -> C', 3, 5],
    ['flowchart TD\n  A --> B\n  @@@@', 3, 3],
    ['flowchart TD\n  A --> B\n  A[Start', 3, 4],
    ['flowchart TD\n  A --> B\n  A -->|lbl B', 3, 8],
    ['sequenceDiagram\n  A->>B: hi\n  Alice-->>John Hello', 3, 22],
    ['erDiagram\n  A ||--o{ B : has\n  C }}}} D', 3, 5],
    ['classDiagram\n  A <|-- B\n  C ^^^^ D', 3, 5],
    ['classDiagram\n  A <|-- B\n  class Z {', 3, 11],
    ['C4Context\n  Person(a, "A")\n  ???(b)', 3, 3],
    ['xychart-beta\n  title "X"\n  bar [1, 2', 3, 12],
    ['pie\n  "A" : 40\n  bogus line here', 3, 3],
    ['packet-beta\n  0-15: "A"\n  bogus', 3, 3],
    ['gitGraph\n  commit\n  brunch foo', 3, 3],
    ['architecture-beta\n  group a(cloud)[A]\n  service b(x)[B] in', 3, 21],
    ['treemap-beta\n"A"\n  "B": notanumber', 3, 8],
    ['pie\n  "A" : 40\n  bogus', 3, 3],
    ['flowchart TD\n  A --> B\n  subgraph S', 3, 3],
    ['sequenceDiagram\n  A->>B: hi\n  loop every day', 3, 3],
    ['sequenceDiagram\n  A->>B: hi\n  alt is it', 3, 3],
    ['erDiagram\n  A ||--o{ B : has\n  @@@@', 3, 3],
    ['erDiagram\n  A ||--o{ B : has\n  ####', 3, 3],
    ['timeline\n  2024 : a\n  ::: bad', 3, 3],
    ['timeline\n  title T\n  ::: bad', 3, 3],
    ['journey\n  section S\n  ::::', 3, 3],
    ['flowchart TD\n  A[Start --> B\n  C --> D', 2, 4],
    ['flowchart TD\n  A(Start --> B\n  C --> D', 2, 4],
    ['flowchart TD\n  A{Start --> B\n  C --> D', 2, 4],
    ['flowchart TD\n  A["Start] --> B\n  C --> D', 2, 5],
    ['%% note\nflowchart TD\n  A --> B\n  B -> C', 4, 5],
    ['flowchart TD\n%% note\n  A --> B\n  B -> C', 4, 5],
    ['%% a\n%% b\nflowchart TD\n  A --> B\n  B -> C', 5, 5],
    ['---\ntitle: T\n---\nflowchart TD\n  A --> B\n  B -> C', 6, 5],
    ['%%{init: {"theme":"dark"}}%%\nflowchart TD\n  A --> B\n  B -> C', 4, 5],
    ['\nflowchart TD\n  A --> B\n  B -> C', 4, 5],
    ['%% note\npie\n  "A" : 40\n  bogus here', 4, 3],
    ['eventmodeling\n  tf 1 ui A\n  tf 2 cmd B @@@', 3, 14],
    ['agentflow TB\n  a["A"] --> b["B"]\n  @@@@', 3, 3],
    ['usecase-beta\n  actor A\n  @@@@', 3, 3],
    ['swimlane-beta LR\n  a[A] --> b[B]\n  @@@@', 3, 3],
    ['cynefin-beta\n  complex\n    "A"\n  @@@@', 4, 3],
    ['flowchart TD\n  A --> B\n      B -> C', 3, 9],
    ['radar-beta\n  axis a, b\n  curve x{1, 2', 3, 15],
    ['radar-beta\n  axis a, b\n  curve x{1, 2}\n  curve y{3, 4', 4, 15],
    ['mindmap\n  root((A))\n  root((B))', 3, 3],
    ['gitGraph\n  commit\n  checkout nope', 3, 12],
    ['gitGraph\n  commit\n  branch dev\n  merge dev', 4, 9],
    ['gitGraph\n  commit\n  branch dev\n  commit\n  branch dev', 5, 10],
    ['packet-beta\n  0-7: "A"\n  0-7: "B"', 3, 3],
    ['architecture-beta\n  group g\n  service a(icon)[A] in nope', 3, 25],
    ['mindmap\n  root((A))\n  root((B))\n  root((C))', 3, 3],
    ['%% note\nmindmap\n  root((A))\n  root((B))\n  root((C))', 4, 3],
    ['gitGraph\n  commit\n      checkout nope', 3, 16],
    ['treeView-beta\n  root\n  ├── a\n  └── b', 2, 1],
    ['treeView-beta\nroot\n├── a\n└── ', 4, 1],
    ['%% comment\ntreeView-beta\n  root\n  ├── a\n  └── b', 3, 1],
    ['usecase-beta\n  actor A\n  usecase "open', 3, 11],
    ['---\ntitle: T\n---\n%% note\nusecase-beta\n  actor A\n  @@@@', 7, 3],
    [
      '---\ntitle: T\n---\nusecase-beta\n  "Reset password"\n  Reset_password("Other")',
      6,
      3,
    ],
    [
      '---\ntitle: T\n---\n%% note\neventmodeling\n  tf 1 ui A\n  %% and\n  tf 1 ui B',
      8,
      6,
    ],
    ['notADiagram\n  a\n  b', 1, 1],
    ['notADiagram\n  Parse error on line 9: whatever', 1, 1],
  ];

describe('where mermaid 13 places a syntax error', () => {
  it.each(CASES)('%j is at %i:%i', async (body, line, col) => {
    const result = await validateWithMermaidJS(body);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect([result.error.line, result.error.col]).toEqual([line, col]);
  });

  it('never points past the end of the line it lands on, by more than one', async () => {
    for (const [body] of CASES) {
      const result = await validateWithMermaidJS(body);
      if (result.ok) continue;
      const { line, col } = result.error;
      const text = body.split('\n')[(line ?? 1) - 1] ?? '';
      // One past the end is where input ran out on that line.
      expect(col, body).toBeLessThanOrEqual(text.length + 1);
    }
  });

  it('reports no position for a body with no diagram in it', async () => {
    const result = await validateWithMermaidJS('\n');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.line).toBeUndefined();
  });

  // Reported at the end of the text with an empty token, not on the `click`
  // line, where mermaid 12 put it. Pinned so a fix upstream shows up here.
  it('places a callback written without parentheses at the end of the text', async () => {
    const result = await validateWithMermaidJS(
      'flowchart LR\n  A --> B\n  click A call cb\n  B --> C',
    );
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect([result.error.line, result.error.col]).toEqual([4, 10]);
  });
});
