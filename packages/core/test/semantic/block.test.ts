import { describe, expect, it } from 'vitest';
import { SCRIPT_NAMES, block, only, ruleLines } from './helpers.js';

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
      'labelled blocks with an edge',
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
      '`<--` before a quoted label draws no arrowhead: a labelled edge in a block diagram gets only its end arrowhead, so this edge points one way. Drop the `<`, or the label for a two-headed `<-->`.',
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

  it('says a labelled edge with no end arrowhead is drawn with none', () => {
    for (const edge of ['A <-- "x" --- B', 'A <== "x" === B', 'A<-."x".-B']) {
      const w = find(`block-beta\n  A B\n  ${edge}`);
      expect(
        w.map((x) => x.message),
        edge,
      ).toEqual([
        `\`${edge.match(/<[-=.]+/)?.[0]}\` before a quoted label draws no arrowhead: a labelled edge in a block diagram gets no start arrowhead, and this one has no end arrowhead either, so it is drawn with none. Drop the \`<\`, or end the edge with \`-->\` for one arrowhead.`,
      ]);
    }
  });

  it('leaves unlabelled two-headed edges, comments and labels alone', () => {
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
