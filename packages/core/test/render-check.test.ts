// The render check (`render: true`): on mermaid 13, a diagram `parse` accepts
// is drawn too, so what only a render rejects is an error and the warnings a
// render returns with no range are reported. Off by default.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Diagnostic,
  type LintOptions,
  type Mermaid13Handle,
  type RulesConfig,
  lintDocument,
  lintDocumentSync,
  lintMarkdown,
  lintMermaidFiles,
  preloadMermaid13,
  resolveRules,
  validateConfig,
} from '../index.js';
import { RULE_EXAMPLES } from '../src/rule-examples/index.js';
import { MERMAID_12 } from './helpers/legacy.js';

const lint = (
  path: string,
  text: string,
  options: LintOptions = {},
  rules: RulesConfig = {},
): Promise<Diagnostic[]> =>
  lintMarkdown(path, text, options, resolveRules({ rules }));

/** Each diagnostic as `line:col ruleId severity`, for a compact assertion. */
const brief = (ds: Diagnostic[]): string[] =>
  ds.map((d) => `${d.line}:${d.column} ${d.ruleId} ${d.severity}`);

const fence = (body: string): string =>
  `# Doc\n\nSome text.\n\n\`\`\`mermaid\n${body}\`\`\`\n`;

// The three gantt task defects of #436: `parse` accepts each, a render
// throws. The task is on body line 4 at column 12 in each.
const GANTT_DEFECTS: [string, string, string][] = [
  [
    'a task with no start',
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n',
    'Task "Task A" has no start: the first task needs a start date or "after <id>".',
  ],
  [
    'a trailing comma',
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 2024-01-01, 7d,\n',
    'Invalid date:7d (it is not a date in the "YYYY-MM-DD" format, nor one JavaScript can read).',
  ],
  [
    'too many fields',
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : a1, 2024-01-01, 7d, extra, more\n',
    'Task "Task A" has too many fields: a task takes tags, then an id, a start, and an end or a duration.',
  ],
];

// A flowchart whose `style` names a property mermaid drops when it draws:
// `STYLE_PROPERTY_DROPPED`, with no range. Front matter and a comment come
// first, so the diagram's first line (its `flowchart` keyword) is line 5.
const STYLE_DROPPED =
  '---\ntitle: Pay\n---\n%% the payment flow\nflowchart LR\n  A --> B\n  style A fill:#f9f,foo:bar\n';
const STYLE_DROPPED_MESSAGE =
  'Style property "foo" is not supported and was dropped.';

describe('render check off (the default)', () => {
  for (const [what, body] of GANTT_DEFECTS) {
    it(`passes a gantt diagram with ${what}, as parse does`, async () => {
      expect(await lint('g.mmd', body)).toEqual([]);
      expect(await lint('g.md', fence(body))).toEqual([]);
      expect(await lint('g.mmd', body, { render: false })).toEqual([]);
    });
  }

  it('reports no warning a render alone returns', async () => {
    expect(await lint('s.mmd', STYLE_DROPPED)).toEqual([]);
  });
});

describe('render check on', () => {
  for (const [what, body, message] of GANTT_DEFECTS) {
    it(`rejects a gantt diagram with ${what}, at the task`, async () => {
      const mmd = await lint('g.mmd', body, { render: true });
      expect(mmd).toEqual([
        expect.objectContaining({
          line: 4,
          column: 12,
          ruleId: 'mermaid',
          severity: 'error',
          message,
        }),
      ]);
      // The fence opens on line 5, so body line 4 is file line 9.
      const md = await lint('g.md', fence(body), { render: true });
      expect(md).toEqual([
        expect.objectContaining({
          line: 9,
          column: 12,
          ruleId: 'mermaid',
          message,
        }),
      ]);
    });
  }

  it('reports a rangeless render warning once, at the first line, column 1', async () => {
    const mmd = await lint('s.mmd', STYLE_DROPPED, { render: true });
    expect(mmd).toEqual([
      {
        line: 5,
        column: 1,
        ruleId: 'mermaid/STYLE_PROPERTY_DROPPED',
        severity: 'warning',
        message: STYLE_DROPPED_MESSAGE,
      },
    ]);
    const md = await lint('s.md', fence(STYLE_DROPPED), { render: true });
    expect(brief(md)).toEqual(['10:1 mermaid/STYLE_PROPERTY_DROPPED warning']);
  });

  it('reports each rangeless warning of one code, told apart by message', async () => {
    const body =
      'flowchart LR\n  A --> B\n  style A foo:bar\n  style B baz:1\n';
    const ds = await lint('s.mmd', body, { render: true });
    expect(ds.map((d) => [d.line, d.column, d.ruleId, d.message])).toEqual([
      [
        1,
        1,
        'mermaid/STYLE_PROPERTY_DROPPED',
        'Style property "foo" is not supported and was dropped.',
      ],
      [
        1,
        1,
        'mermaid/STYLE_PROPERTY_DROPPED',
        'Style property "baz" is not supported and was dropped.',
      ],
    ]);
  });

  it('leaves a rangeless warning to the rule that reports it, and reports it with the rule off', async () => {
    const body =
      'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A :a1, 2024-01-01, 3d\n    Task B :after zz, 2d\n';
    expect(brief(await lint('g.mmd', body, { render: true }))).toEqual([
      '5:1 gantt-undefined-dependency warning',
    ]);
    expect(
      brief(
        await lint(
          'g.mmd',
          body,
          { render: true },
          { 'gantt-undefined-dependency': 'off' },
        ),
      ),
    ).toEqual(['1:1 mermaid/GANTT_UNKNOWN_TASK warning']);
  });

  it('reports a rangeless warning beside its rule when it names a defect the rule does not report', async () => {
    // The rule reads `after`; mermaid's one warning also names the click.
    const gantt =
      'gantt\n  dateFormat YYYY-MM-DD\n  section S\n  A :a1, 2024-01-01, 3d\n  B :b1, after zz, 2d\n  click qq href "https://example.com"\n';
    expect(brief(await lint('g.mmd', gantt, { render: true }))).toEqual([
      '5:1 gantt-undefined-dependency warning',
      '1:1 mermaid/GANTT_UNKNOWN_TASK warning',
    ]);
    // The rule reads numbers; a score that is not one is mermaid's alone.
    const journey =
      'journey\n  section S\n    Make tea: 7: Me\n    Sleep: x: Me\n';
    expect(brief(await lint('j.mmd', journey, { render: true }))).toEqual([
      '3:1 journey-score-out-of-range warning',
      '1:1 mermaid/JOURNEY_SCORE warning',
    ]);
    const covered = 'journey\n  section S\n    Make tea: 7: Me\n';
    expect(brief(await lint('j.mmd', covered, { render: true }))).toEqual([
      '3:1 journey-score-out-of-range warning',
    ]);
  });

  it.each([
    [
      'a layout that is not installed',
      '---\nconfig:\n  layout: tidy-tree\n---\nmindmap\n  root((r))\n    a\n    b\n',
    ],
    [
      'the grid layout',
      '---\nconfig:\n  layout: grid\n---\nflowchart TD\n  A --> B\n',
    ],
    [
      'HTML in a label',
      'flowchart TD\n  A["<span style=\'color:red\'>x</span>"] --> B\n',
    ],
    [
      'the hand-drawn look',
      '---\nconfig:\n  look: handDrawn\n---\nflowchart TD\n  A --> B\n',
    ],
  ])('does not report what the renderer lacks: %s', async (_name, body) => {
    expect(await lint('r.mmd', body, { render: true })).toEqual([]);
  });

  it('honours mermaid-warnings: off', async () => {
    expect(
      await lint(
        's.mmd',
        STYLE_DROPPED,
        { render: true },
        { 'mermaid-warnings': 'off' },
      ),
    ).toEqual([]);
  });

  it("honours the code's own setting", async () => {
    expect(
      await lint(
        's.mmd',
        STYLE_DROPPED,
        { render: true },
        { 'mermaid/STYLE_PROPERTY_DROPPED': 'off' },
      ),
    ).toEqual([]);
    expect(
      brief(
        await lint(
          's.mmd',
          STYLE_DROPPED,
          { render: true },
          {
            'mermaid-warnings': 'off',
            'mermaid/STYLE_PROPERTY_DROPPED': 'error',
          },
        ),
      ),
    ).toEqual(['5:1 mermaid/STYLE_PROPERTY_DROPPED error']);
  });

  it('honours a suppression directive', async () => {
    for (const directive of [
      '%% mermaid-lint-disable-next-line mermaid/STYLE_PROPERTY_DROPPED: renderer keeps it',
      '%% mermaid-lint-disable-diagram mermaid-warnings: renderer keeps it',
    ]) {
      const body = `${directive}\nflowchart LR\n  A --> B\n  style A fill:#f9f,foo:bar\n`;
      expect(await lint('s.mmd', body, { render: true })).toEqual([]);
    }
  });

  it('reports a warning that parse and render both return once', async () => {
    const body = 'flowchart LR\n  A --> B\n  style pay fill:#f9f\n';
    for (const render of [false, true]) {
      expect(brief(await lint('s.mmd', body, { render }))).toEqual([
        '3:9 mermaid/STYLE_UNKNOWN_NODE warning',
      ]);
    }
  });

  it("reports an embedded diagram's findings once", async () => {
    const body =
      'flowchart LR\n  X --> a\n  mermaid a {\n    flowchart LR\n      b\n      style zz fill:#f9f\n      style b foo:bar\n  }\n';
    expect(brief(await lint('e.mmd', body, { render: true }))).toEqual([
      '6:13 mermaid/STYLE_UNKNOWN_NODE warning',
      '1:1 mermaid/STYLE_PROPERTY_DROPPED warning',
    ]);
  });

  it("places an embedded diagram's render error in the host", async () => {
    const body =
      'flowchart LR\n  X --> a\n  mermaid a {\n    gantt\n      dateFormat YYYY-MM-DD\n      section S\n      Task A : 20\n  }\n';
    expect(brief(await lint('e.mmd', body))).toEqual([]);
    expect(brief(await lint('e.mmd', body, { render: true }))).toEqual([
      '7:14 mermaid error',
    ]);
    const nested =
      'flowchart LR\n  X --> a\n  mermaid a {\n    flowchart LR\n      q\n      mermaid b {\n        gantt\n          dateFormat YYYY-MM-DD\n          section S\n          Task A : 20\n      }\n  }\n';
    expect(brief(await lint('e.mmd', nested, { render: true }))).toEqual([
      '10:18 mermaid error',
    ]);
  });

  it('reports EMBED_CONFIG_IGNORED once: through the rule, else the code', async () => {
    const body =
      'flowchart LR\n  mermaid a {\n    ---\n    config:\n      theme: dark\n    ---\n    flowchart LR\n      b\n  }\n';
    expect(brief(await lint('e.mmd', body, { render: true }))).toEqual([
      '5:1 embedded-config-ignored warning',
    ]);
    expect(
      brief(
        await lint(
          'e.mmd',
          body,
          { render: true },
          { 'embedded-config-ignored': 'off' },
        ),
      ),
    ).toEqual(['1:1 mermaid/EMBED_CONFIG_IGNORED warning']);
  });

  it("leaves out what describes mermaid-lint's renderer, not the diagram", async () => {
    const bodies = [
      '---\nconfig:\n  layout: elk\n---\nflowchart LR\n  A --> B\n',
      'flowchart LR\n  A@{ icon: "fa:user", label: "U" }\n',
      'flowchart LR\n  A["$$x^2$$"] --> B\n',
      'sequenceDiagram\n  A->>B: $$x$$\n',
    ];
    for (const body of bodies) {
      expect(await lint('r.mmd', body, { render: true })).toEqual([]);
    }
  });

  it('leaves a diagram with a syntax error to the parser', async () => {
    const body = 'flowchart LR\n  A -->\n';
    expect(await lint('f.mmd', body, { render: true })).toEqual(
      await lint('f.mmd', body),
    );
  });
});

// Every rule's example pair reports the same with the render check on: a
// rangeless warning that names what the rule reports is left to the rule
// (`RANGELESS_OVERLAPS` in validate13.ts), and no `correct` diagram gains a
// finding or an error.
describe('render check on the rule examples', () => {
  for (const [rule, pair] of Object.entries(RULE_EXAMPLES)) {
    it(rule, async () => {
      const { incorrect, correct } = pair as {
        incorrect: string;
        correct: string;
      };
      for (const body of [incorrect, correct]) {
        expect(await lint('x.mmd', body, { render: true })).toEqual(
          await lint('x.mmd', body),
        );
      }
    });
  }
});

// The synchronous path (the ESLint plugin) validates with `renderSync`, so it
// is the render check always on, and reports what the async path does with
// the check on.
describe('the synchronous path', () => {
  let handle: Mermaid13Handle;
  beforeAll(async () => {
    handle = await preloadMermaid13({ from: 'bundled' });
  }, 60_000);

  const bodies = [
    ...GANTT_DEFECTS.map(([, body]) => body),
    STYLE_DROPPED,
    'flowchart LR\n  A --> B\n  style A foo:bar\n  style B baz:1\n',
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A :a1, 2024-01-01, 3d\n    Task B :after zz, 2d\n',
    'flowchart LR\n  X --> a\n  mermaid a {\n    flowchart LR\n      b\n      style zz fill:#f9f\n      style b foo:bar\n  }\n',
    'flowchart LR\n  X --> a\n  mermaid a {\n    gantt\n      dateFormat YYYY-MM-DD\n      section S\n      Task A : 20\n  }\n',
    '---\nconfig:\n  layout: elk\n---\nflowchart LR\n  A --> B\n',
  ];
  for (const [i, body] of bodies.entries()) {
    for (const rules of [
      {},
      { 'gantt-undefined-dependency': 'off' } as const,
    ]) {
      it(`agrees with the render check: body ${i}, rules ${JSON.stringify(rules)}`, async () => {
        const resolved = resolveRules({ rules });
        for (const [path, text] of [
          ['x.mmd', body],
          ['x.md', fence(body)],
        ]) {
          expect(lintDocumentSync(path, text, handle, {}, resolved)).toEqual(
            await lintDocument(path, text, { render: true }, resolved),
          );
        }
      });
    }
  }
});

describe('render check on mermaid 12', () => {
  it('is ignored', async () => {
    for (const body of [GANTT_DEFECTS[0][1], STYLE_DROPPED]) {
      expect(
        await lint('g.mmd', body, { mermaid: MERMAID_12, render: true }),
      ).toEqual(await lint('g.mmd', body, { mermaid: MERMAID_12 }));
    }
  });
});

describe('validateConfig: render', () => {
  it('accepts true and false', () => {
    expect(validateConfig({ render: true })).toBeUndefined();
    expect(validateConfig({ render: false })).toBeUndefined();
  });

  it('rejects any other value', () => {
    expect(validateConfig({ render: 'yes' } as never)).toBe(
      'render must be true or false, got: "yes"',
    );
    expect(validateConfig({ render: 1 } as never)).toBe(
      'render must be true or false, got: 1',
    );
  });
});

describe('lintMermaidFiles: render', () => {
  it('passes the switch on, for the test-runner adapters', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-render-files-'));
    const file = join(dir, 'plan.mmd');
    writeFileSync(file, GANTT_DEFECTS[0][1]);
    const [off] = await lintMermaidFiles({ paths: [file] });
    expect(off.diagnostics).toEqual([]);
    const [on] = await lintMermaidFiles({ paths: [file], render: true });
    expect(brief(on.diagnostics)).toEqual(['4:12 mermaid error']);
  });
});
