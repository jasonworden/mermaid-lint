import { describe, expect, it } from 'vitest';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS } from '../../src/rules.js';
import { nodeDeclarations } from '../../src/semantic/helpers.js';
import {
  block,
  LOOKALIKE_NAMES,
  only,
  ruleLines,
  ruleMessages,
  SCRIPT_NAMES,
} from './helpers.js';

describe('duplicate-ids rule', () => {
  it('returns [] for flowchart with no conflicts', () => {
    const b = block('flowchart LR\n  A[Start] --> B[End]');
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('returns [] when same ID declared twice with identical label', () => {
    const b = block('flowchart LR\n  A[Same] --> B\n  A[Same] --> C');
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('returns one finding when same ID has conflicting labels', () => {
    const b = block('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C');
    const warnings = only(b, 'duplicate-ids');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].rule).toBe('duplicate-ids');
    expect(warnings[0].severity).toBe('error');
    expect(warnings[0].message).toContain('"A"');
    expect(warnings[0].message).toContain('Start');
    expect(warnings[0].message).toContain('Begin');
    expect(warnings[0].line).toBe(3);
  });

  it('returns one finding per conflict when multiple IDs conflict', () => {
    const b = block(
      'flowchart LR\n  A[First] --> B[Good]\n  A[Second] --> C\n  B[Bad] --> D',
    );
    const warnings = only(b, 'duplicate-ids');
    expect(warnings).toHaveLength(2);
    expect(warnings.map((w) => w.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('"A"'),
        expect.stringContaining('"B"'),
      ]),
    );
  });

  it('detects conflict on a multi-declaration line', () => {
    const b = block('flowchart LR\n  A[Start]\n  A[Other] --> B[End]');
    const warnings = only(b, 'duplicate-ids');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('"A"');
  });

  it('also runs for graph type', () => {
    const b = block('graph LR\n  A[First] --> B\n  A[Second] --> C', 'graph');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('returns [] for sequenceDiagram (not checked)', () => {
    const b = block('sequenceDiagram\n  Alice->>Bob: Hi', 'sequenceDiagram');
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('returns [] when %% mermaid-lint-disable-diagram all is present', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram all: legacy suppression test\n  A[Start] --> B\n  A[Begin] --> C',
    );
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('returns [] when %% mermaid-lint-disable-diagram duplicate-ids is present', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram duplicate-ids: legacy suppression test\n  A[Start] --> B\n  A[Begin] --> C',
    );
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('returns [] when the rule is configured off', () => {
    const b = block('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C');
    const rules: ResolvedRules = { ...RULE_DEFAULTS, 'duplicate-ids': 'off' };
    expect(only(b, 'duplicate-ids', rules)).toEqual([]);
  });

  it('emits warn severity when the rule is configured to warn', () => {
    const b = block('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'duplicate-ids': 'warn',
    };
    const warnings = only(b, 'duplicate-ids', rules);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
  });

  it('detects rectangle [label]', () => {
    const b = block('flowchart LR\n  N[Alpha] --> X\n  N[Beta] --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects rounded (label)', () => {
    const b = block('flowchart LR\n  N(Alpha) --> X\n  N(Beta) --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects rhombus {label}', () => {
    const b = block('flowchart LR\n  N{Alpha} --> X\n  N{Beta} --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects circle ((label))', () => {
    const b = block('flowchart LR\n  N((Alpha)) --> X\n  N((Beta)) --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects subroutine [[label]]', () => {
    const b = block('flowchart LR\n  N[[Alpha]] --> X\n  N[[Beta]] --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects stadium ([label])', () => {
    const b = block('flowchart LR\n  N([Alpha]) --> X\n  N([Beta]) --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('detects hexagon {{label}}', () => {
    const b = block('flowchart LR\n  N{{Alpha}} --> X\n  N{{Beta}} --> Y');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('skips %% comment lines in the body', () => {
    const b = block(
      'flowchart LR\n  A[Start]\n  %% N[Fake] is a comment\n  N[Real] --> A',
    );
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });

  it('detects duplicate with numeric node ID', () => {
    const b = block('flowchart LR\n  1[Start]\n  1[Begin]');
    const warnings = only(b, 'duplicate-ids');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].rule).toBe('duplicate-ids');
  });
});

describe('no-duplicate-node-declarations rule', () => {
  it('returns [] when node ids are declared once', () => {
    const b = block('flowchart LR\n  A[Same] --> B');
    expect(only(b, 'no-duplicate-node-declarations')).toEqual([]);
  });

  it('flags duplicate node declarations with the same label', () => {
    const b = block('flowchart LR\n  A[Same] --> B\n  A[Same] --> C');
    const warnings = only(b, 'no-duplicate-node-declarations');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('does not duplicate the conflicting-label duplicate-ids finding', () => {
    const b = block('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C');
    expect(only(b, 'no-duplicate-node-declarations')).toEqual([]);
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('also runs for graph type', () => {
    const b = block('graph LR\n  A[Same]\n  A[Same]', 'graph');
    expect(only(b, 'no-duplicate-node-declarations')).toHaveLength(1);
  });
});

describe('no-duplicate-edges rule', () => {
  it('fires on a duplicate edge (warn)', () => {
    const b = block('flowchart LR\n  A --> B\n  A --> B');
    const warnings = only(b, 'no-duplicate-edges');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(3);
    expect(warnings[0].message).toContain('duplicate edge');
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('`B`');
    expect(warnings[0].message).toContain('first on line 2');
  });

  it('returns [] when no duplicates', () => {
    const b = block('flowchart LR\n  A --> B\n  A --> C');
    expect(only(b, 'no-duplicate-edges')).toEqual([]);
  });

  it('does NOT fire when edges have distinct labels (A -->|yes| B and A -->|no| B)', () => {
    const b = block('flowchart LR\n  A -->|yes| B\n  A -->|no| B');
    expect(only(b, 'no-duplicate-edges')).toEqual([]);
  });

  it('fires when both edges have the same non-empty label (A -->|x| B twice)', () => {
    const b = block('flowchart LR\n  A -->|x| B\n  A -->|x| B');
    const warnings = only(b, 'no-duplicate-edges');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('duplicate edge');
  });

  it('fires when both edges are unlabeled (A --> B twice)', () => {
    const b = block('flowchart LR\n  A --> B\n  A --> B');
    expect(only(b, 'no-duplicate-edges')).toHaveLength(1);
  });

  it('does NOT fire when one edge is labeled and one is not (A --> B and A -->|x| B)', () => {
    const b = block('flowchart LR\n  A --> B\n  A -->|x| B');
    expect(only(b, 'no-duplicate-edges')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-duplicate-edges', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram no-duplicate-edges: legacy suppression test\n  A --> B\n  A --> B',
    );
    expect(only(b, 'no-duplicate-edges')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = block('flowchart LR\n  A --> B\n  A --> B');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-duplicate-edges': 'off',
    };
    expect(only(b, 'no-duplicate-edges', rules)).toEqual([]);
  });
});

describe('no-self-loop rule', () => {
  it('fires on a self-loop (warn)', () => {
    const b = block('flowchart LR\n  A --> A');
    const warnings = only(b, 'no-self-loop');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(2);
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('self-loop');
  });

  it('returns [] when no self-loops', () => {
    const b = block('flowchart LR\n  A --> B');
    expect(only(b, 'no-self-loop')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-self-loop', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram no-self-loop: legacy suppression test\n  A --> A',
    );
    expect(only(b, 'no-self-loop')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = block('flowchart LR\n  A --> A');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-self-loop': 'off',
    };
    expect(only(b, 'no-self-loop', rules)).toEqual([]);
  });
});

describe('no-empty-labels rule', () => {
  it('fires on a node with an empty label (warn)', () => {
    const b = block('flowchart LR\n  A[ ] --> B');
    const warnings = only(b, 'no-empty-labels');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('empty label');
  });

  it('returns [] when all labels are non-empty', () => {
    const b = block('flowchart LR\n  A[Start] --> B[End]');
    expect(only(b, 'no-empty-labels')).toEqual([]);
  });

  it('returns [] for bare id with no brackets', () => {
    const b = block('flowchart LR\n  A --> B');
    expect(only(b, 'no-empty-labels')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-empty-labels', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram no-empty-labels: legacy suppression test\n  A[ ] --> B',
    );
    expect(only(b, 'no-empty-labels')).toEqual([]);
  });

  it('fires on empty parens A() (rounded shape with empty label)', () => {
    const b = block('flowchart LR\n  A() --> B');
    const warnings = only(b, 'no-empty-labels');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('empty label');
  });

  it('returns [] when configured off', () => {
    const b = block('flowchart LR\n  A[ ] --> B');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-empty-labels': 'off',
    };
    expect(only(b, 'no-empty-labels', rules)).toEqual([]);
  });
});

describe('no-orphan-nodes rule', () => {
  it('returns [] by default (off)', () => {
    const b = block('flowchart LR\n  A --> B\n  C[Lonely]');
    expect(only(b, 'no-orphan-nodes')).toEqual([]);
  });

  it('fires on an orphan node when enabled (warn)', () => {
    const b = block('flowchart LR\n  A --> B\n  C[Lonely]');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-orphan-nodes': 'warn',
    };
    const warnings = only(b, 'no-orphan-nodes', rules);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(3);
    expect(warnings[0].message).toContain('`C`');
    expect(warnings[0].message).toContain('never connected');
  });

  it('returns [] when all declared nodes are referenced in edges', () => {
    const b = block('flowchart LR\n  A[Start] --> B[End]');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-orphan-nodes': 'warn',
    };
    expect(only(b, 'no-orphan-nodes', rules)).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-orphan-nodes', () => {
    const b = block(
      'flowchart LR\n  %% mermaid-lint-disable-diagram no-orphan-nodes: legacy suppression test\n  A --> B\n  C[Lonely]',
    );
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-orphan-nodes': 'warn',
    };
    expect(only(b, 'no-orphan-nodes', rules)).toEqual([]);
  });
});

// #218: a `click` callback's argument list is parenthesized, but declares no
// node.
describe('statements that reference nodes without declaring them', () => {
  const NODE_RULES = [
    'duplicate-ids',
    'no-duplicate-node-declarations',
    'no-empty-labels',
    'no-orphan-nodes',
  ] as const;
  const everyNodeRule: ResolvedRules = {
    ...RULE_DEFAULTS,
    'no-orphan-nodes': 'warn',
  };
  const nodeFindings = (body: string) =>
    NODE_RULES.flatMap((rule) => only(block(body), rule, everyNodeRule));

  it.each([
    ['the issue body', 'click C call callback() "Tooltip"'],
    ['a bare call', 'click C call callback()'],
    ['call arguments', 'click C call callback("x", 2)'],
    ['a second call with other arguments', 'click A call callback("y")'],
    ['a callback with a tooltip', 'click C callback "(tip)"'],
    ['an href', 'click C href "https://example.com/(x)" "Tip" _blank'],
  ])('ignores %s', (_name, statement) => {
    expect(
      nodeFindings(
        `flowchart LR\n  A --> C\n  ${statement}\n  click A call callback("z")`,
      ),
    ).toEqual([]);
  });

  it('still scans a node whose id merely starts with a statement keyword', () => {
    const b = block('flowchart LR\n  clickable[] --> styled[x]');
    expect(only(b, 'no-empty-labels').map((w) => w.message)).toEqual([
      'node `clickable` has an empty label and will render as a blank shape.',
    ]);
  });
});

// #202: a quoted string is label text, so bracketed text inside it — a KaTeX
// `\text{…}` in a `$$…$$` label, say — never declares a node.
describe('bracketed text inside a quoted string', () => {
  const NODE_RULES = [
    'duplicate-ids',
    'no-duplicate-node-declarations',
    'no-empty-labels',
    'no-orphan-nodes',
  ] as const;
  const everyNodeRule: ResolvedRules = {
    ...RULE_DEFAULTS,
    'no-orphan-nodes': 'warn',
  };
  const nodeFindings = (body: string) =>
    NODE_RULES.flatMap((rule) => only(block(body), rule, everyNodeRule));

  it('ignores the issue body', () => {
    expect(
      nodeFindings(
        [
          'flowchart LR',
          '    W["$$W_t$$"] -->|"$$\\alpha_1\\ (\\text{fast})$$"| X1["$$X_t^1$$"]',
          '    W -->|"$$\\alpha_2\\ (\\text{slow})$$"| X2["$$X_t^2$$"]',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it.each([
    ['a pipe edge label', 'A -->|"see B[x] and B[y]"| C\n  A -->|"B[z]"| C'],
    ['an inline edge label', 'A -- "B(x)" --> C\n  A -- "B()" --> C'],
    ['a node label', 'A["$$\\text{a}$$"] --> C\n  C["$$\\text{b}$$"]'],
    ['a markdown string', 'A["`B[x]`"] --> C["`B[y]`"]'],
  ])('ignores %s', (_name, statements) => {
    expect(nodeFindings(`flowchart LR\n  ${statements}`)).toEqual([]);
  });

  it('keeps the whole quoted label, brackets included', () => {
    const b = block('flowchart LR\n  A["B[x]"] --> C\n  A["B[y]"] --> C');
    expect(only(b, 'duplicate-ids').map((w) => w.message)).toEqual([
      'node "A" declared with label ""B[x]"" (line 2) and ""B[y]"" (line 3)',
    ]);
  });

  it('still reads a declaration after an unterminated quote', () => {
    const b = block('flowchart LR\n  A[x] --> B\n  A[y] --> B "');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });
});

// mermaid takes brackets in a link's inline text as text (`-- call(x) -->`),
// and an `accTitle:` or `accDescr:` line as a title: neither declares a node.
describe("bracketed text in a link's inline text or an accTitle", () => {
  const NODE_RULES = [
    'duplicate-ids',
    'no-duplicate-node-declarations',
    'no-empty-labels',
  ] as const;
  const nodeFindings = (body: string) =>
    NODE_RULES.flatMap((rule) => only(block(body), rule));

  it.each([
    ['a dashed link', 'A -- 返回(成功) --> B\n  A -- 返回(失败) --> C'],
    ['a dashed link in ASCII', 'A -- call(ok) --> B\n  A -- call(bad) --> C'],
    ['no blanks', 'A --返回(成功)--> B\n  A --返回(失败)--> C'],
    ['a dotted link', 'A -. 返回[成功] .-> B\n  A -. 返回[失败] .-> C'],
    ['a thick link', 'A == 返回{成功} ==> B\n  A == 返回{失败} ==> C'],
    ['an open link', 'A -- 返回(成功) --- B\n  A -- 返回() --- C'],
    ['an accTitle', 'accTitle: 流程(一)\n  流程[x] --> B'],
    ['an accDescr', 'accDescr: flow(one)\n  flow[x] --> B'],
  ])('reads no node in %s', (_name, statements) => {
    expect(nodeFindings(`flowchart LR\n  ${statements}`)).toEqual([]);
  });

  it('still reads the nodes around the text', () => {
    const b = block(
      'flowchart LR\n  A[x] -- 返回(成功) --> B[y]\n  A[z] -. t .-> B[w]',
    );
    expect(only(b, 'duplicate-ids').map((w) => w.message)).toEqual([
      'node "A" declared with label "x" (line 2) and "z" (line 3)',
      'node "B" declared with label "y" (line 2) and "w" (line 3)',
    ]);
  });

  it('still reads a label that holds a link opener', () => {
    const b = block('flowchart LR\n  B[a -- b] --> F[c -- d]\n  F[e]');
    expect(only(b, 'duplicate-ids')).toHaveLength(1);
  });

  it('reads a long line of unclosed openers in linear time', () => {
    // No `.-` closes any of them: one search for the line, not one each.
    const line = '甲 -. '.repeat(20000);
    const start = performance.now();
    expect([...nodeDeclarations(`${line}乙[y]`)]).toEqual([
      { id: '乙', label: 'y' },
    ]);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

// #219: swimlane-beta is flowchart outright, and agentflow writes nodes and
// edges in flowchart syntax; both keep a redeclared node's last label.
describe('flowchart node and edge rules on swimlane-beta and agentflow', () => {
  it('flags a swimlane-beta node relabelled in another lane', () => {
    const b = block(
      'swimlane-beta\n  subgraph L1\n    a[Alpha]\n  end\n  subgraph L2\n    a[Other] --> b\n  end',
      'swimlane-beta',
    );
    const warnings = only(b, 'duplicate-ids');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(6);
  });

  it.each(['agentflow', 'agentflow-beta'])(
    'flags a relabelled node in %s',
    (type) => {
      const b = block(
        `${type}\n  a["Alpha"] --> b["Beta"]\n  a["Other"] --> b`,
        type,
      );
      expect(only(b, 'duplicate-ids').map((w) => w.line)).toEqual([3]);
    },
  );

  it('leaves an agentflow node that reuses a flow id to agentflow-node-shares-flow-id', () => {
    const b = block(
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  x["Node"] --> a',
      'agentflow',
    );
    expect(only(b, 'duplicate-ids')).toEqual([]);
    expect(only(b, 'agentflow-node-shares-flow-id').map((w) => w.line)).toEqual(
      [5],
    );
    // Two flows, or two nodes, sharing an id are still duplicate ids.
    const flows = block(
      'agentflow\n  flow x["One"]\n    a["A"]\n  end\n  flow x["Two"]\n    b["B"]\n  end',
      'agentflow',
    );
    expect(only(flows, 'duplicate-ids').map((w) => w.line)).toEqual([5]);
    // A node after the header's `;` is a node, not part of the flow's
    // header: mermaid draws only the later `B`.
    const semi = block(
      'agentflow\n  flow x["T"]; a["A"]\n  end\n  a["B"] --> b["C"]',
      'agentflow',
    );
    expect(only(semi, 'duplicate-ids').map((w) => w.line)).toEqual([4]);
    // A flow's id after another header's `;` is a node with the flow's id.
    const flowSemi = block(
      'agentflow\n  flow x["T"]\n  end\n  flow y["U"]; x["N"]\n  end',
      'agentflow',
    );
    expect(only(flowSemi, 'duplicate-ids')).toEqual([]);
    expect(
      only(flowSemi, 'agentflow-node-shares-flow-id').map((w) => w.line),
    ).toEqual([4]);
  });

  it('flags an agentflow node declared in two flows', () => {
    const b = block(
      'agentflow\n  flow f1["F1"]\n    x["X"]\n  end\n  flow f2["F2"]\n    x["X"]\n  end',
      'agentflow',
    );
    expect(
      only(b, 'no-duplicate-node-declarations').map((w) => w.line),
    ).toEqual([6]);
  });

  it('flags duplicate edges and self-loops in both types', () => {
    for (const type of ['swimlane-beta', 'agentflow']) {
      const b = block(`${type}\n  a --> b\n  a --> b\n  c --> c`, type);
      expect(
        only(b, 'no-duplicate-edges').map((w) => w.line),
        type,
      ).toEqual([3]);
      expect(
        only(b, 'no-self-loop').map((w) => w.line),
        type,
      ).toEqual([4]);
    }
  });

  it('does not count an agentflow flow container as an orphan node', () => {
    const b = block(
      'agentflow\n  flow f1["F1"]\n    x["X"] --> y["Y"]\n  end',
      'agentflow',
    );
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-orphan-nodes': 'warn',
    };
    expect(only(b, 'no-orphan-nodes', rules)).toEqual([]);
  });

  it('keeps the header rules to flowchart and graph', () => {
    for (const type of ['swimlane-beta', 'agentflow']) {
      const b = block(`${type}\n  a --> b`, type);
      expect(only(b, 'require-direction'), type).toEqual([]);
    }
  });
});

describe('agentflow-node-shares-flow-id rule', () => {
  const RULE = 'agentflow-node-shares-flow-id';
  const lines = (body: string, type = 'agentflow') =>
    only(block(body, type), RULE).map((w) => w.line);

  it('flags a node declared under a flow id, before or after the flow', () => {
    const [finding] = only(
      block(
        'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  x["Node"] --> a',
        'agentflow',
      ),
      RULE,
    );
    expect(finding.line).toBe(5);
    expect(finding.severity).toBe('error');
    expect(finding.message).toContain('the flow on line 2');
    expect(finding.message).toContain('label "Node"');
    expect(
      lines('agentflow\n  x["Node"]\n  flow x["Team"]\n    a["A"]\n  end'),
    ).toEqual([2]);
  });

  it('flags one under an untitled flow, inside the flow, or with any shape', () => {
    expect(
      lines('agentflow\n  flow x\n    a["A"]\n  end\n  x["Node"]'),
    ).toEqual([5]);
    expect(lines('agentflow\n  flow x\n    x["Node"]\n  end')).toEqual([3]);
    expect(
      lines('agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  x("Round")'),
    ).toEqual([5]);
    expect(
      lines(
        'agentflow\n  flow f1["F1"]\n    flow x["Inner"]\n      a["A"]\n    end\n  end\n  x("Round")',
      ),
    ).toEqual([7]);
  });

  it('flags one in shape syntax, and names only what is lost', () => {
    const [shape] = only(
      block(
        'agentflow\n  flow x["Team"]\n  end\n  x@{ shape: rect, label: "Node" } --> a',
        'agentflow',
      ),
      RULE,
    );
    expect(shape.line).toBe(4);
    expect(shape.message).toContain('label "Node" and shape are drawn nowhere');
    expect(
      lines('agentflow\n  flow x["Team"]\n  end\n  x@{ shape: rect } --> a'),
    ).toEqual([4]);
    // A label the flow's title repeats is drawn, as the title: only the
    // shape is lost.
    const [same] = only(
      block('agentflow\n  flow x["Team"]\n  end\n  x["Team"]', 'agentflow'),
      RULE,
    );
    expect(same.message).toContain("the node's shape is drawn nowhere");
    expect(same.message).not.toContain('label');
  });

  it('flags one with CRLF and on agentflow-beta', () => {
    expect(
      lines(
        'agentflow\r\n  flow x["Team"]\r\n    a["A"]\r\n  end\r\n  x["Node"]\r\n',
      ),
    ).toEqual([5]);
    expect(
      lines(
        'agentflow-beta\n  flow x["Team"]\n    a["A"]\n  end\n  x["Node"]',
        'agentflow-beta',
      ),
    ).toEqual([5]);
  });

  it('leaves alone what mermaid draws as written', () => {
    for (const body of [
      // The fixed form: the node has an id of its own.
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  y["Node"] --> a',
      // A bare reference is an edge to the flow.
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  b["B"] --> x',
      // Ids are case-sensitive.
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  X["Node"] --> a',
      // A comment, or the id inside a quoted label.
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  %% x["Node"]',
      'agentflow\n  flow x["Team"]\n    a["A"]\n  end\n  b["x(Node)"] --> a',
      // An anonymous flow has no id to share.
      'agentflow\n  flow\n    a["A"]\n  end\n  flow["Node"]',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('does not run on a flowchart, where a subgraph id is reported by duplicate-ids', () => {
    expect(
      lines(
        'flowchart TB\n  subgraph x["Team"]\n    a\n  end\n  x["Node"]',
        'flowchart',
      ),
    ).toEqual([]);
  });
});

describe('node-in-two-containers rule', () => {
  const rule = 'node-in-two-containers';
  const find = (body: string, type = 'flowchart') =>
    only(block(body, type), rule);
  const twice =
    'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    A\n  end';

  it('reports a node written alone in a later subgraph (warn)', () => {
    const w = find(twice);
    expect(w.map((x) => [x.line, x.severity])).toEqual([[6, 'warn']]);
    expect(w[0].message).toBe(
      'node "A" is already in subgraph "a" (line 3), and mermaid keeps a node in the first subgraph that lists it: subgraph "b" does not contain it. Remove one of the two lines.',
    );
  });

  it('takes the first listing from an edge, a label or a shape', () => {
    for (const first of [
      'A --> C',
      'C --> A',
      'A[Start]',
      'A@{ shape: rect }',
      'C & A --> D',
    ]) {
      const body = `flowchart TD\n  subgraph a\n    ${first}\n  end\n  subgraph b\n    A\n  end`;
      expect(
        find(body).map((x) => x.line),
        body,
      ).toEqual([6]);
    }
  });

  it('reads `;`, a class, `&` and titled or quoted subgraphs', () => {
    expect(
      find(
        'flowchart TD\n  subgraph a [Shop]\n    A\n    B\n  end\n  subgraph "Ware house"\n    A:::hot;\n    C & B\n  end\n  classDef hot fill:#f00',
      ).map((x) => [x.line, x.message.split(', and')[0]]),
    ).toEqual([
      [7, 'node "A" is already in subgraph "a" (line 3)'],
      [8, 'node "B" is already in subgraph "a" (line 4)'],
    ]);
    expect(
      find(
        'flowchart TD\n  subgraph "Shop"\n    A\n  end\n  subgraph b\n    A\n  end',
      )[0].message,
    ).toContain('already in subgraph "Shop" (line 3)');
  });

  it('reads agentflow flows', () => {
    const w = find(
      'agentflow\n  flow f1["One"]\n    A --> B\n  end\n  flow\n    A\n  end',
      'agentflow',
    );
    expect(w.map((x) => x.line)).toEqual([6]);
    expect(w[0].message).toContain(
      'already in flow "f1" (line 3), and mermaid keeps a node in the first flow that lists it: the flow on line 5 does not contain it',
    );
    expect(
      find(
        'agentflow\n  flow f1; A\n  end\n  flow f2\n    A\n  end',
        'agentflow-beta',
      ).map((x) => x.line),
    ).toEqual([5]);
  });

  it('leaves edges, nesting, the top level and similar lines alone', () => {
    for (const body of [
      'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    A --> B\n  end',
      'flowchart TD\n  A\n  subgraph b\n    A\n  end',
      'flowchart TD\n  subgraph a\n    A\n  end\n  A',
      'flowchart TD\n  subgraph b\n    A\n    subgraph a\n      A\n    end\n  end',
      'flowchart TD\n  subgraph b\n    subgraph a\n      A\n    end\n    A\n  end',
      'flowchart TD\n  subgraph a\n    A\n    A\n  end',
      'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    %% A\n  end',
      'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    B["x\nA\ny"]\n  end',
      'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    accDescr {\n    A\n    }\n    B\n  end',
      'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    click A callback\n    style A fill:#f00\n    B\n  end',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('reads graph, swimlane-beta, CRLF and frontmatter', () => {
    expect(find(twice.replace('flowchart', 'graph'), 'graph')).toHaveLength(1);
    expect(
      find(twice.replace('flowchart TD', 'swimlane-beta'), 'swimlane-beta'),
    ).toHaveLength(1);
    expect(find(twice.replaceAll('\n', '\r\n')).map((x) => x.line)).toEqual([
      6,
    ]);
    expect(
      find(`---\ntitle: subgraph a\n---\n${twice}`).map((x) => x.line),
    ).toEqual([9]);
  });
});

describe('flowchart ids outside ASCII', () => {
  it('reads the diagram of the report as four nodes', () => {
    const body = [
      'flowchart TD',
      '    A[Agent A 实例] -.钥匙.-> ScopeA',
      '    B[Agent B 实例] -.钥匙.-> ScopeB',
      '    A --> 可见的世界A[全局 + A 自己那层]',
      '    B --> 可见的世界B[全局 + B 自己那层]',
    ].join('\n');
    for (const rule of [
      'duplicate-ids',
      'no-duplicate-node-declarations',
      'no-self-loop',
      'no-duplicate-edges',
      'no-orphan-nodes',
    ] as const) {
      expect(ruleLines(body, 'flowchart', rule), rule).toEqual([]);
    }
  });

  it.each(LOOKALIKE_NAMES)('keeps %s apart from %s', (name, ascii) => {
    const type = 'flowchart';
    expect(
      ruleLines(
        `flowchart TD\n  ${ascii}[one] --> ${name}[two]`,
        type,
        'duplicate-ids',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `flowchart TD\n  ${ascii}[one] --> ${name}[one]`,
        type,
        'no-duplicate-node-declarations',
      ),
    ).toEqual([]);
    expect(
      ruleLines(`flowchart TD\n  ${ascii} --> ${name}`, type, 'no-self-loop'),
    ).toEqual([]);
    expect(
      ruleLines(
        `flowchart TD\n  ${name} --> Z\n  ${ascii} --> Z`,
        type,
        'no-duplicate-edges',
      ),
    ).toEqual([]);
    // Both are in an edge, so neither is an orphan.
    expect(
      ruleLines(
        `flowchart TD\n  ${ascii}[one] --> ${name}[two]`,
        type,
        'no-orphan-nodes',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `flowchart TD\n  subgraph s1\n    ${ascii}\n  end\n  subgraph s2\n    ${name}\n  end`,
        type,
        'node-in-two-containers',
      ),
    ).toEqual([]);
    // `click` names a node the diagram does not have.
    expect(
      ruleLines(
        `flowchart TD\n  ${ascii} --> Z\n  click ${name} href "https://example.com"`,
        type,
        'undefined-target',
      ),
    ).toEqual([3]);
  });

  it.each(SCRIPT_NAMES)(
    'still reports what repeats under the id %s',
    (name) => {
      const type = 'flowchart';
      expect(
        ruleMessages(
          `flowchart TD\n  ${name}[one] --> B\n  ${name}[two] --> C`,
          type,
          'duplicate-ids',
        ),
      ).toEqual([
        `node "${name}" declared with label "one" (line 2) and "two" (line 3)`,
      ]);
      expect(
        ruleLines(
          `flowchart TD\n  ${name}[one] --> B\n  ${name}[one] --> C`,
          type,
          'no-duplicate-node-declarations',
        ),
      ).toEqual([3]);
      expect(
        ruleMessages(
          `flowchart TD\n  ${name} --> ${name}`,
          type,
          'no-self-loop',
        ),
      ).toEqual([
        expect.stringContaining(`node \`${name}\` has an edge to itself`),
      ]);
      expect(
        ruleMessages(
          `flowchart TD\n  ${name} --> B\n  ${name} --> B`,
          type,
          'no-duplicate-edges',
        ),
      ).toEqual([expect.stringContaining(`\`${name}\` → \`B\``)]);
      expect(
        ruleMessages(
          `flowchart TD\n  ${name}[solo]\n  A --> B`,
          type,
          'no-orphan-nodes',
        ),
      ).toEqual([expect.stringContaining(`node \`${name}\` is declared`)]);
      expect(
        ruleMessages(
          `flowchart TD\n  subgraph s1\n    ${name}\n  end\n  subgraph s2\n    ${name}\n  end`,
          type,
          'node-in-two-containers',
        ),
      ).toEqual([expect.stringContaining(`node "${name}" is already in`)]);
      expect(
        ruleLines(
          `flowchart TD\n  ${name} --> Z\n  click ${name} href "https://example.com"\n  class ${name} hot\n  classDef hot fill:#f96`,
          type,
          'undefined-target',
        ),
      ).toEqual([]);
    },
  );

  it('reads an id next to an arrow, a class, a shape and an edge label', () => {
    const body = [
      'flowchart TD',
      '  节点一-->节点二',
      '  节点二:::hot -- 文本 --> 节点三',
      '  节点三 -.钥匙.-> 节点四@{ shape: rect, label: "四" }',
      '  节点四 -->|标签| 节点一 & 节点二',
      '  节点一-->节点二',
      '  classDef hot fill:#f96',
    ].join('\n');
    expect(ruleLines(body, 'flowchart', 'no-duplicate-edges')).toEqual([6]);
    expect(ruleLines(body, 'flowchart', 'no-self-loop')).toEqual([]);
    expect(ruleLines(body, 'flowchart', 'no-orphan-nodes')).toEqual([]);
  });

  it('takes an ideographic space for a blank, as mermaid does', () => {
    // Typed with a CJK input method on: U+3000 between the id and the arrow.
    const body =
      'flowchart TD\n  甲[one]\u3000-->\u3000乙\n  甲[two]\u3000-->\u3000乙';
    expect(ruleLines(body, 'flowchart', 'duplicate-ids')).toEqual([3]);
    expect(ruleLines(body, 'flowchart', 'no-duplicate-edges')).toEqual([3]);
  });

  it('reads them in swimlane-beta and agentflow too', () => {
    expect(
      ruleLines(
        'swimlane-beta\n  subgraph L1\n    甲[Alpha]\n  end\n  subgraph L2\n    甲[Other] --> 乙\n  end',
        'swimlane-beta',
        'duplicate-ids',
      ),
    ).toEqual([6]);
    expect(
      ruleLines(
        'agentflow\n  A世界["Alpha"] --> A["Beta"]\n  A世界["Other"] --> A',
        'agentflow',
        'duplicate-ids',
      ),
    ).toEqual([3]);
    expect(
      ruleLines(
        'agentflow\n  flow 流程["Team"]\n    a["A"]\n  end\n  流程["Node"] --> a',
        'agentflow',
        'agentflow-node-shares-flow-id',
      ),
    ).toEqual([5]);
  });
});

describe('direction-ignored rule', () => {
  const rule = 'direction-ignored';
  const at = (body: string) => ruleLines(body, body.split(/\s/)[0], rule);

  it('reports a direction outside every subgraph', () => {
    expect(
      ruleMessages(
        'flowchart TD\n  direction LR\n  A --> B',
        'flowchart',
        rule,
      ),
    ).toEqual([
      "`direction LR` outside a subgraph does nothing: mermaid takes the diagram's direction from its header, so it is drawn `TB`. Write `flowchart LR` as the header, or move the line into a subgraph.",
    ]);
    for (const [body, lines] of [
      ['graph LR\n  A --> B\n  direction RL;', [3]],
      ['flowchart\n  direction LR %% wide\n  A --> B', [2]],
      ['swimlane-beta TB\n  direction BT\n  A --> B', [2]],
      ['flowchart-elk LR\n  direction TB\n  A --> B', [2]],
      ['flowchart TB\n  subgraph S\n    A\n  end\n  direction LR', [5]],
      ['flowchart > \n  direction TB\n  A', [2]],
    ] as const) {
      expect(at(body), body).toEqual(lines);
    }
    expect(
      ruleMessages(
        'agentflow-beta TB\n  direction LR\n  A["x"]',
        'agentflow-beta',
        rule,
      )[0],
    ).toContain('outside a flow');
  });

  it("leaves the header's own direction, subgraphs and text alone", () => {
    for (const body of [
      'flowchart TD\n  direction TB\n  A --> B',
      'flowchart\n  direction TD\n  A --> B',
      'flowchart v\n  direction TB\n  A',
      'flowchart TD\n  subgraph S\n    direction LR\n    A\n  end',
      'flowchart TD\n  subgraph S\n    subgraph T\n      A\n    end\n    direction LR\n  end',
      'agentflow-beta TB\n  flow S\n    direction LR\n    A["x"]\n  end',
      'flowchart TD\n  accDescr {\n    direction LR\n  }\n  A',
      'flowchart TD\n  A["one\n  direction LR\n  two"]',
      'flowchart TD\n  %% direction LR\n  A',
      'flowchart TD\n  accTitle:\n  direction LR\n  A',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });
});
