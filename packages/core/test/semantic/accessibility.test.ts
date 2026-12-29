import { describe, expect, it } from 'vitest';
import { type ResolvedRules, RULE_DEFAULTS } from '../../src/rules.js';
import {
  contrastRatio,
  parseColor,
} from '../../src/semantic/rules/accessibility.js';
import { block, only } from './helpers.js';

describe('require-acc-title rule', () => {
  // Off by default, so every case here opts in.
  const ON: ResolvedRules = { ...RULE_DEFAULTS, 'require-acc-title': 'warn' };
  const find = (body: string, type: string) =>
    only(block(body, type), 'require-acc-title', ON);

  it('is off by default', () => {
    expect(RULE_DEFAULTS['require-acc-title']).toBe('off');
    expect(only(block('flowchart LR\n  A --> B'), 'require-acc-title')).toEqual(
      [],
    );
  });

  it('flags a diagram with no accTitle, on the header line', () => {
    const warnings = find('flowchart LR\n  A --> B', 'flowchart');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(1);
    expect(warnings[0].message).toContain('accTitle');
    expect(warnings[0].message).toContain('accDescr');
  });

  it('reports the header line below frontmatter', () => {
    const warnings = find(
      '---\nconfig:\n  theme: dark\n---\nflowchart LR\n  A --> B',
      'flowchart',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(5);
  });

  it('accepts an accTitle, with or without space before the colon', () => {
    expect(
      find('flowchart LR\n  accTitle: Flow\n  A --> B', 'flowchart'),
    ).toEqual([]);
    expect(find('pie\n  accTitle : Pets\n  "A" : 40', 'pie')).toEqual([]);
  });

  it('accepts an accTitle after a `;` on a shared line', () => {
    expect(
      find('flowchart LR\n  A --> B; accTitle: Flow', 'flowchart'),
    ).toEqual([]);
  });

  it('is not satisfied by a visible title', () => {
    // Probed on mermaid 12.4.1: neither form produces an SVG `<title>`.
    expect(find('pie title Pets\n  "A" : 40', 'pie')).toHaveLength(1);
    expect(
      find('---\ntitle: Visible\n---\nflowchart LR\n  A --> B', 'flowchart'),
    ).toHaveLength(1);
  });

  it('is not satisfied by accDescr alone', () => {
    expect(
      find(
        'flowchart LR\n  accDescr: Just a description\n  A --> B',
        'flowchart',
      ),
    ).toHaveLength(1);
  });

  it('is not satisfied by accTitle without a colon or inside a comment', () => {
    // treeView-beta reads `accTitle foo` as a node.
    expect(find('treeView-beta\n  accTitle foo', 'treeView-beta')).toHaveLength(
      1,
    );
    expect(
      find('flowchart LR\n  %% accTitle: not really\n  A --> B', 'flowchart'),
    ).toHaveLength(1);
  });

  it('skips types where accTitle cannot render a title', () => {
    for (const [type, body] of [
      ['mindmap', 'mindmap\n  root((r))'],
      ['block-beta', 'block-beta\n  columns 1\n  A'],
      ['sankey-beta', 'sankey-beta\nA,B,10'],
      ['eventmodeling', 'eventmodeling\n  tf 1\n  ui Screen ->> 1'],
      ['venn-beta', 'venn-beta\n  set A\n  set B'],
      ['ishikawa-beta', 'ishikawa-beta\n  Problem\n    Cause A'],
    ]) {
      expect(find(body, type), type).toEqual([]);
    }
  });

  it('applies to the types that render accTitle since mermaid 13', () => {
    for (const [type, row] of [
      ['timeline', '2002 : Item'],
      ['kanban', 'Todo\n    task[A]'],
      ['C4Container', 'Person(a, "A")'],
      ['C4Component', 'Person(a, "A")'],
      ['C4Dynamic', 'Person(a, "A")'],
      ['C4Deployment', 'Node(n, "N") {\n    Container(a, "A")\n  }'],
      ['zenuml', 'A.b()'],
    ]) {
      expect(find(`${type}\n  ${row}`, type), type).toHaveLength(1);
      expect(find(`${type}\n  accTitle: T\n  ${row}`, type), type).toEqual([]);
    }
  });

  it('accepts accTitle in any case where mermaid does', () => {
    for (const [body, type] of [
      ['timeline\n  ACCTITLE: T\n  2002 : Item', 'timeline'],
      ['kanban\n  acctitle: T\n  Todo', 'kanban'],
      ['sequenceDiagram\n  AccTitle: T\n  A->>B: x', 'sequenceDiagram'],
    ]) {
      expect(find(body, type), type).toEqual([]);
    }
    // Drawn as a participant here, so it names nothing.
    expect(find('zenuml\n  ACCTITLE: T\n  A.b()', 'zenuml')).toHaveLength(1);
  });

  it('applies to the beta types that render accTitle', () => {
    for (const [type, body] of [
      ['wardley-beta', 'wardley-beta\n  component User [0.9, 0.5]'],
      ['railroad-ebnf-beta', 'railroad-ebnf-beta\n  digit = "0" | "1" ;'],
      ['agentflow', 'agentflow TB\n  a["A"] --> b["B"]'],
      ['packet', 'packet\n  0-15: "Src"'],
    ]) {
      expect(find(body, type), type).toHaveLength(1);
    }
  });

  it('is suppressed by %% mermaid-lint-disable-diagram require-acc-title', () => {
    expect(
      find(
        'flowchart LR\n  %% mermaid-lint-disable-diagram require-acc-title: decorative\n  A --> B',
        'flowchart',
      ),
    ).toEqual([]);
  });
});

describe('low-contrast-style rule', () => {
  const find = (body: string, type = 'flowchart') =>
    only(block(body, type), 'low-contrast-style');

  it('defaults to warn', () => {
    expect(RULE_DEFAULTS['low-contrast-style']).toBe('warn');
  });

  it('flags a classDef whose text and fill are too close', () => {
    const warnings = find(
      'flowchart LR\n  A:::hot --> B\n  classDef hot fill:#ffeb3b,color:#ffffff',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(3);
    expect(warnings[0].message).toContain('`classDef hot`');
    expect(warnings[0].message).toContain('1.22:1');
    expect(warnings[0].message).toContain('4.5:1');
  });

  it('flags a style statement', () => {
    const warnings = find(
      'flowchart LR\n  A --> B\n  style A fill:#777,stroke:#333,color:#888',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`style A`');
  });

  it('passes a readable pair', () => {
    expect(
      find('flowchart LR\n  A --> B\n  classDef ok fill:#ffeb3b,color:#000000'),
    ).toEqual([]);
  });

  it('floors the ratio rather than rounding it', () => {
    // #777777 on white is 4.478:1. Flooring means a ratio just under the bar
    // can never print as the bar itself.
    const warnings = find(
      'flowchart LR\n  A --> B\n  classDef c fill:#ffffff,color:#777777',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('4.47:1');
  });

  it('stays quiet when only one of fill and color is set', () => {
    expect(find('flowchart LR\n  A --> B\n  classDef c fill:#ffffff')).toEqual(
      [],
    );
    expect(find('flowchart LR\n  A --> B\n  style A color:#eeeeee')).toEqual(
      [],
    );
  });

  it('stays quiet on colors it cannot judge', () => {
    for (const pair of [
      'fill:hsl(0,0%,100%),color:#eee',
      'fill:transparent,color:#eee',
      'fill:#ffffff80,color:#eee',
      'fill:rgba(255,255,255,0.5),color:#eee',
      'fill:var(--bg),color:#eee',
    ]) {
      expect(
        find(
          `stateDiagram-v2\n  [*] --> S\n  classDef c ${pair}`,
          'stateDiagram-v2',
        ),
        pair,
      ).toEqual([]);
    }
  });

  it('reads rgb(), named colors, !important and a trailing semicolon', () => {
    expect(
      find(
        'stateDiagram-v2\n  [*] --> S\n  classDef c fill:rgb(255, 255, 255),color:rgb(238,238,238)',
        'stateDiagram-v2',
      ),
    ).toHaveLength(1);
    expect(
      find(
        'classDiagram\n  class A\n  style A fill:white,color:ivory;',
        'classDiagram',
      ),
    ).toHaveLength(1);
    expect(
      find(
        'flowchart LR\n  A --> B\n  style A fill:#fff,color:#eee !important',
      ),
    ).toHaveLength(1);
  });

  it('uses the last fill and color a statement sets', () => {
    expect(
      find(
        'flowchart LR\n  A --> B\n  classDef c fill:#000,color:#fff,fill:#fff',
      ),
    ).toHaveLength(1);
  });

  it('skips commented-out statements and types that read classDef as text', () => {
    expect(
      find('flowchart LR\n  A --> B\n  %% classDef c fill:#fff,color:#eee'),
    ).toEqual([]);
    expect(
      find(
        'kanban\n  Todo\n    task[A]\n  classDef c fill:#fff,color:#eee',
        'kanban',
      ),
    ).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-next-line', () => {
    expect(
      find(
        'flowchart LR\n  A --> B\n  %% mermaid-lint-disable-next-line low-contrast-style: brand colors\n  classDef c fill:#fff,color:#eee',
      ),
    ).toEqual([]);
  });
});

describe('color helpers', () => {
  it('parses hex, rgb() and named colors', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('#FFFF')).toEqual([255, 255, 255]);
    expect(parseColor('#1a2b3c')).toEqual([26, 43, 60]);
    expect(parseColor('#1a2b3cff')).toEqual([26, 43, 60]);
    expect(parseColor('rgb(1 2 3)')).toEqual([1, 2, 3]);
    expect(parseColor('rgb(100%, 0%, 0%)')).toEqual([255, 0, 0]);
    expect(parseColor('rgba(1,2,3,1)')).toEqual([1, 2, 3]);
    expect(parseColor('RebeccaPurple')).toEqual([0x66, 0x33, 0x99]);
  });

  it('returns null for a malformed or oversized rgb()', () => {
    expect(parseColor('rgb(1, 2)')).toBeNull();
    expect(parseColor('rgb(1, 2, 3, 4, 5)')).toBeNull();
    expect(parseColor('rgb(a, b, c)')).toBeNull();
    expect(parseColor('rgb(1, 2, 3')).toBeNull();
    expect(parseColor(`rgb(1${' '.repeat(10_000)}x)`)).toBeNull();
  });

  it('stays fast on a long run of whitespace inside rgb()', () => {
    // A regex with adjacent optional-whitespace groups backtracks
    // polynomially here; the split does not.
    const hostile = `classDef c fill:rgb(1${' '.repeat(50_000)}!,color:#000`;
    const start = performance.now();
    only(
      block(`stateDiagram-v2\n  [*] --> S\n  ${hostile}`, 'stateDiagram-v2'),
      'low-contrast-style',
    );
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('returns null for translucent or unknown colors', () => {
    expect(parseColor('#fff8')).toBeNull();
    expect(parseColor('rgb(1 2 3 / 50%)')).toBeNull();
    expect(parseColor('currentColor')).toBeNull();
    expect(parseColor('notacolor')).toBeNull();
  });

  it('computes WCAG contrast ratios', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBe(1);
    // The pair the docs quote.
    expect(contrastRatio([0xff, 0xeb, 0x3b], [0, 0, 0])).toBeCloseTo(17.2, 1);
    expect(contrastRatio([0xff, 0xeb, 0x3b], [255, 255, 255])).toBeCloseTo(
      1.22,
      2,
    );
  });
});

describe('unclosed-acc-descr rule', () => {
  const rule = 'unclosed-acc-descr';
  const typed = (body: string) => block(body, body.split(/\s/)[0]);
  const found = (body: string) =>
    only(typed(body), rule).map((w) => [w.line, w.message]);

  it('reports an accDescr block that is never closed (error)', () => {
    const w = only(
      typed('flowchart LR\n  A --> B\n  accDescr { Order flow\n  B --> C'),
      rule,
    );
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'error']]);
    expect(w[0].message).toContain('never closed');
    expect(w[0].message).toContain('every line below is dropped');
  });

  it('reports a requirement or radar description closed by a later block', () => {
    for (const body of [
      'radar-beta\n  axis x, y, z\n  accDescr { Scores\n  curve b{3, 2, 1}',
      'requirementDiagram\n  accDescr { Specs\n  element e {\n  type: x\n  }',
    ]) {
      const [[line, message]] = found(body);
      expect(line, body).toBe(body.startsWith('radar') ? 3 : 2);
      expect(message, body).toContain('as description text');
      expect(message, body).toContain(
        body.startsWith('radar') ? 'a `{` on that line' : 'the `{` on line 3',
      );
    }
    // Never closed: mermaid rejects it in these.
    expect(
      found(
        'radar-beta\n  axis x, y\n  curve a{1, 2}\n  accDescr { x\n  max 10',
      ),
    ).toEqual([]);
  });

  it('reports one that a class, entity or boundary closes', () => {
    for (const body of [
      'classDiagram\n  accDescr { Shop\n  class A {\n    +int id\n  }\n  class B',
      'erDiagram\n  accDescr {\n  Shop\n  A {\n    int id\n  }\n  B',
      'C4Context\n  accDescr { Shop\n  Boundary(b, "B") {\n    Person(a, "A")\n  }',
      'C4Deployment\n  accDescr { Shop\n  Deployment_Node(n, "N") {\n    Container(a, "A")\n  }',
      'wardley-beta\n  accDescr { Shop\n  pipeline K {\n    component P [0.4]\n  }',
      'zenuml\n  accDescr { Shop\n  A.b() {\n    C.d()\n  }',
    ]) {
      expect(
        found(body).map(([l]) => l),
        body,
      ).toEqual([2]);
    }
    expect(
      found(
        'classDiagram\n  accDescr {\n    Shop\n  }\n  class A {\n    +int id\n  }',
      ),
    ).toEqual([]);
  });

  it('reports a description that a later block closes, naming both lines', () => {
    const [[line, message]] = found(
      'stateDiagram-v2\n  accDescr { Order flow\n  A --> B\n  state X {\n    C --> D\n  }\n  X --> Y',
    );
    expect(line).toBe(2);
    expect(message).toContain('closed by the `}` on line 6');
    expect(message).toContain('the `{` on line 4');
  });

  it('reads the bare `accDescr` with its brace on a later line', () => {
    expect(
      found(
        'sequenceDiagram\n  A->>B: hi\n  accDescr\n  {\n    Order flow\n  B->>C: yo',
      ).map(([l]) => l),
    ).toEqual([3]);
  });

  it('leaves closed blocks, comments and other types alone', () => {
    for (const body of [
      'flowchart LR\n  accDescr { Order flow }\n  A --> B',
      'flowchart LR\n  accDescr {\n    Order flow\n  }\n  A{Pay?} --> B',
      'stateDiagram-v2\n  accDescr {\n    Order\n  }\n  state X {\n    A\n  }',
      'flowchart LR\n  %% accDescr { not a block\n  A --> B',
      'flowchart LR\n  accDescr: Order flow {\n  A --> B',
      // mermaid rejects an unclosed block in these.
      'classDiagram\n  A --> B\n  accDescr { Order flow\n  B --> C',
      'pie\n  "A" : 1\n  accDescr { x\n  "B" : 2',
    ]) {
      expect(found(body), body).toEqual([]);
    }
  });

  it('leaves xychart to mermaid, which warns itself', () => {
    const body =
      'xychart\n  x-axis [a, b]\n  bar [1, 2]\n  accDescr { Sales\n  line [2, 3]';
    expect(found(body)).toEqual([]);
  });

  it('reads CRLF and frontmatter', () => {
    expect(
      found('flowchart LR\r\n  accDescr\r\n  {\r\n  A --> B').map(([l]) => l),
    ).toEqual([2]);
    expect(
      only(
        block('---\ntitle: x\n---\nflowchart LR\n  accDescr { Flow\n  A --> B'),
        rule,
      ).map((w) => w.line),
    ).toEqual([5]);
  });
});
