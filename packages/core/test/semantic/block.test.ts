import { describe, expect, it } from 'vitest';
import {
  block,
  only,
  ruleLines,
  SCRIPT_NAMES,
  superlinearGrowth,
  timeGrowth,
} from './helpers.js';

describe('experimental diagram-specific rules', () => {
  it('flags block-beta with no block declarations', () => {
    const b = block('block-beta\n  columns 2', 'block-beta');
    const warnings = only(b, 'block-no-blocks');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('no blocks');
  });

  it('does not flag block-beta with a block declaration', () => {
    const b = block('block-beta\n  columns 2\n  a["A"]:1', 'block-beta');
    expect(only(b, 'block-no-blocks')).toEqual([]);
  });

  it('does not flag block-beta with a bare block declaration', () => {
    const b = block('block-beta\n  a["A"]', 'block-beta');
    expect(only(b, 'block-no-blocks')).toEqual([]);
  });

  // #337: every body here parses in mermaid and yields at least one leaf block.
  it.each([
    ['several blocks on one line', 'block-beta\n  columns 3\n  a b c'],
    ['a round shape', 'block-beta\n  a("rounded")'],
    ['a circle shape', 'block-beta\n  b(("circle"))'],
    ['a diamond shape', 'block-beta\n  c{"diamond"}'],
    [
      'other shapes',
      'block-beta\n  a(["s"]) b[["sub"]] c[("db")] d>"flag"] e{{"hex"}} f[/"p"/]',
    ],
    [
      'labeled blocks with an edge',
      'block-beta\n  a["one"] b["two"]\n  a --> b',
    ],
    ['edge endpoints only', 'block-beta\n  a --> b'],
    ['an edge with a label', 'block-beta\n  a -- "x" --> b'],
    ['a block arrow', 'block-beta\n  blockArrowId<["Label"]>(right)'],
    ['widths', 'block-beta\n  a:2 b["B"]:1'],
    ['blocks beside spaces', 'block-beta\n  a space b'],
    ['numeric ids', 'block-beta\n  1 2'],
    ['a block inside a group', 'block-beta\n  block:g:2\n    x\n  end'],
    ['a block on the group line', 'block-beta\n  block:g x end'],
    ['a block on the header line', 'block-beta columns 1 a'],
  ])('does not flag block-beta with %s', (_, body) => {
    expect(only(block(body, 'block-beta'), 'block-no-blocks')).toEqual([]);
  });

  // Each of these parses in mermaid and yields no leaf block at all.
  it.each([
    ['only columns and spaces', 'block-beta\n  columns 3\n  space\n  space:2'],
    ['columns auto', 'block-beta\n  columns auto'],
    ['an empty group', 'block-beta\n  block:g:2\n    columns 2\n  end'],
    [
      'nested empty groups',
      'block-beta\n  block:g\n    block:h\n      columns 1\n    end\n  end',
    ],
    ['an anonymous empty group', 'block-beta\n  block\n    columns 1\n  end'],
    ['only a classDef', 'block-beta\n  columns 1\n  classDef c fill:#f00'],
    ['only a comment', 'block-beta\n  %% a b c\n  columns 1'],
    [
      'words in frontmatter above the header',
      '---\ntitle: a b\n---\nblock-beta\n  columns 1',
    ],
  ])('flags block-beta with %s', (_, body) => {
    expect(only(block(body, 'block-beta'), 'block-no-blocks')).toHaveLength(1);
  });
});

describe('block-labelled-edge-start rule', () => {
  const rule = 'block-labelled-edge-start';
  const find = (body: string, type = 'block-beta') =>
    only(block(body, type), rule);

  it('reports a start arrowhead before a quoted label (warn)', () => {
    const w = find('block-beta\n  A B\n  A <-- "x" --> B');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toBe(
      '`<--` before a quoted label draws no arrowhead: a labeled edge in a block diagram gets only its end arrowhead, so this edge points one way. Drop the `<`, or the label for a two-headed `<-->`.',
    );
    for (const edge of [
      'A <== "x" ==> B',
      'A <-. "x" .-> B',
      'A <--"x"--> B',
    ]) {
      expect(find(`block-beta\n  A B\n  ${edge}`), edge).toHaveLength(1);
    }
    expect(find('block\n  A B\n  A <-- "x" --> B', 'block')).toHaveLength(1);
  });

  it('reads an opening with no blank before it', () => {
    for (const edge of ['A<--"x"-->B', 'A<=="x"==>B', 'A;A<-."x".->B']) {
      expect(find(`block-beta\n  A B\n  ${edge}`), edge).toHaveLength(1);
    }
  });

  it('says a labeled edge with no end arrowhead is drawn with none', () => {
    for (const edge of ['A <-- "x" --- B', 'A <== "x" === B', 'A<-."x".-B']) {
      const w = find(`block-beta\n  A B\n  ${edge}`);
      expect(
        w.map((x) => x.message),
        edge,
      ).toEqual([
        `\`${edge.match(/<[-=.]+/)?.[0]}\` before a quoted label draws no arrowhead: a labeled edge in a block diagram gets no start arrowhead, and this one has no end arrowhead either, so it is drawn with none. Drop the \`<\`, or end the edge with \`-->\` for one arrowhead.`,
      ]);
    }
  });

  it('leaves unlabeled two-headed edges, comments and labels alone', () => {
    for (const body of [
      'block-beta\n  A B\n  A <--> B',
      'block-beta\n  A B\n  A -- "x" --> B',
      'block-beta\n  A B\n  %% A <-- "x" --> B',
      'block-beta\n  A B\n  A -- "a <-- \\"b" --> B',
      'block-beta\n  A["<-- \\"x"] B',
      'block-beta\n  A["a <-- "] B',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('reads CRLF and frontmatter', () => {
    const body = 'block-beta\n  A B\n  A <-- "x" --> B';
    expect(find(body.replaceAll('\n', '\r\n'))).toHaveLength(1);
    expect(find(`---\ntitle: x\n---\n${body}`).map((x) => x.line)).toEqual([6]);
  });
});

describe('block ids outside ASCII', () => {
  it.each(SCRIPT_NAMES)('counts %s as a block', (name) => {
    expect(
      ruleLines(`block-beta\n  ${name}`, 'block-beta', 'block-no-blocks'),
    ).toEqual([]);
    expect(
      ruleLines(
        `block-beta\n  ${name}["标签"]`,
        'block-beta',
        'block-no-blocks',
      ),
    ).toEqual([]);
  });

  it('still reports a diagram of groups and settings alone', () => {
    expect(
      ruleLines(
        'block-beta\n  columns 2\n  space',
        'block-beta',
        'block-no-blocks',
      ),
    ).toEqual([1]);
  });
});

describe('block-duplicate-block rule', () => {
  const find = (body: string) =>
    only(block(body, body.split(/\s/)[0]), 'block-duplicate-block');
  const at = (body: string) => find(body).map((w) => w.line);

  it('reports a bare id that has a place already (warn)', () => {
    const w = find('block\n  columns 3\n  A B A');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toBe(
      'block `A` already has a place (on this line): mermaid draws a block once, so this one is not drawn. Give the second block an id of its own, or delete it.',
    );
    expect(find('block\n  A B\n  C A')[0].message).toContain('(on line 2)');
  });

  it('reads groups, shapes, widths and the header line', () => {
    for (const [body, lines] of [
      ['block\n  A\n  block:g\n    A\n    B\n  end', [4]],
      ['block\n  block:g\n    A\n  end\n  g', [5]],
      ['block\n  A["one"] B\n  A:2', [3]],
      ['block columns 2 A B A', [1]],
      [
        'block\n  A(("x")) B{{"y"}} C>"z"] D[/"w"/] E<["go"]>(right) A E',
        [2, 2],
      ],
      ['block-beta\n  A B %% A\n  %% A\n  A %% again', [4]],
    ] as const) {
      expect(at(body), body).toEqual(lines);
    }
  });

  it('leaves labels, edges, styles and other ids alone', () => {
    for (const body of [
      'block\n  A B\n  A["Start"]',
      'block\n  A B\n  A --> B\n  B -- "x" --> A',
      'block\n  A --> B\n  A\n  B',
      'block\n  A space B space:2 C\n  space',
      'block\n  A B\n  classDef hot fill:#f00\n  class A,\n  B hot\n  style A fill:#f00',
      'block\n  A B class A hot',
      'block\n  A["B"] B["A"]',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });

  it.each(SCRIPT_NAMES)('reads the id %s whole', (name) => {
    expect(at(`block\n  ${name} A B`.replace('A B', 'Q R'))).toEqual([]);
    expect(at(`block\n  ${name} Q ${name}`)).toEqual([2]);
  });
});

describe('block-stray-node rule', () => {
  const find = (body: string) =>
    only(block(body, body.split(/\s/)[0]), 'block-stray-node');
  const at = (body: string) => find(body).map((w) => w.line);

  it('reports a pipe label, with the way to write it (warn)', () => {
    const w = find('block\n  A B\n  A -->|two words| B');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toBe(
      '`|two words|` is not an edge label in a block diagram: mermaid draws it as a block and joins the edge to that. Write the label inside the edge: `-- "two words" -->`.',
    );
    for (const [edge, fixed] of [
      ['---|x|', '-- "x" ---'],
      ['==>|x|', '== "x" ==>'],
      ['-.->|x|', '-. "x" -.->'],
      ['--x|x|', '-- "x" --x'],
      ['--> |"x"|', '-- "x" -->'],
      ['---->|x|', '-- "x" ---->'],
    ]) {
      const [found] = find(`block\n  A ${edge} B`);
      expect(found?.message, edge).toContain(`\`${fixed}\``);
    }
  });

  it('says a labeled two-headed edge loses its start arrowhead', () => {
    expect(find('block\n  A <-->|x| B')[0].message).toContain(
      'Write the label inside the edge: `-- "x" -->` (a labeled edge gets no start arrowhead).',
    );
  });

  it('reports an x or o before an edge, and ~~~', () => {
    expect(find('block\n  A x--x B')[0].message).toBe(
      'the `x` before `--x` is not an edge end in a block diagram: mermaid draws it as a block of its own and starts the edge there. Only the far end takes one: drop this `x`.',
    );
    expect(find('block\n  A ~~~ B')[0].message).toBe(
      '`~~~` is not an edge in a block diagram: mermaid draws it as a block. Use `space` for a gap, or delete it.',
    );
  });

  it('reads shapes, groups, labels and the header line', () => {
    for (const [body, lines] of [
      ['block A -->|x| B', [1]],
      ['block-beta columns 2 A o--o B', [1]],
      ['block\n  A["a (1)"] x-- "l" --x B(("b"))', [2]],
      ['block\n  A["a"]x--x B', [2]],
      ['block\n  block:g\n    A o==o B\n  end', [3]],
      ['block\n  A -->|x|B', [2]],
      ['block\n  A --> B -->|x| C', [2]],
      ['block\n  A -->|x| B -->|y| C\n  C x-.-x D', [2, 3]],
      ['block\n  A x--x B\n  C x--x D', [2, 3]],
    ] as const) {
      expect(at(body), body).toEqual(lines);
    }
  });

  it('leaves drawn edges, real x and o blocks and other text alone', () => {
    for (const body of [
      'block\n  A --> B --x C --o D <--> E\n  A -- "x" --> B',
      'block\n  x--x B',
      'block\n  A --> x--x B',
      'block\n  x["X"] A\n  A x--x B',
      'block\n  A x --> B',
      'block\n  Ax--xB\n  box--o B',
      'block\n  A["a -->|x| b"] B\n  A -- "|x| x--x" --> B',
      'block\n  A B %% A -->|x| B\n  %% A x--x B',
      'block\n  accDescr {\n    A -->|x| B\n  }\n  A B',
      'block\n  accTitle: A -->|x| B\n  A B',
      'block\n  A B\n  classDef x fill:#f00\n  class A x',
      // mermaid rejects these itself.
      'block\n  A -->|a-b| B',
      'block\n  A -->|a (b)| B',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });

  it.each(SCRIPT_NAMES)('reads the id %s whole', (name) => {
    expect(at(`block\n  ${name} -->|x| B`)).toEqual([2]);
    expect(at(`block\n  ${name} --> B`)).toEqual([]);
  });

  it('stays linear on long lines', () => {
    for (const run of [
      'A -->|x| ',
      'x--x ',
      '|',
      '-',
      '=',
      '.',
      '~',
      '"',
      '<',
    ]) {
      const growth = timeGrowth(
        (n) => `block\n  A ${run.repeat(n)}`,
        find,
        4_000,
      );
      expect(growth, run).toBeLessThan(superlinearGrowth());
    }
  });
});
