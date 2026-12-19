import { describe, expect, it } from 'vitest';
import { RULE_DEFAULTS } from '../../src/rules.js';
import { checkSemantics } from '../../src/semantic/index.js';
import { block, only, only12 } from './helpers.js';

const zen = (body: string) => block(body, 'zenuml');

// Render probes, mermaid 13.0.0 (see "mermaid 13 behavior behind the semantic
// rules" in mermaid-behavior.test.ts): an aliased participant declared below
// the first message keeps its own name on the lifeline, and the name and the
// alias are each drawn as one more numbered message; a group with no
// participant is not drawn at all. Neither gets a warning from mermaid.
describe('zenuml-late-alias rule', () => {
  it('flags an alias declared below the first message, naming that line', () => {
    const warnings = only(
      zen('zenuml\n  A->B: hi\n  B as Bob\n  B->A: ok'),
      'zenuml-late-alias',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(3);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('"B"');
    expect(warnings[0].message).toContain('"Bob"');
    expect(warnings[0].message).toContain('line 2');
  });

  it('flags a quoted alias, an annotated participant and a quoted name', () => {
    for (const decl of [
      'B as "Bob B"',
      '@Actor B as Bob',
      '<<svc>> B as Bob',
      '"B" as Bob',
    ]) {
      const warnings = only(
        zen(`zenuml\n  A.call()\n  ${decl}`),
        'zenuml-late-alias',
      );
      expect(warnings, decl).toHaveLength(1);
      expect(warnings[0].line, decl).toBe(3);
    }
  });

  it('counts every kind of statement as the first one', () => {
    for (const first of [
      'A.call()',
      'A->B: hi',
      'new C()',
      'x = A.get()',
      'return x',
      '== Phase ==',
      'if(x) {\n    A.call()\n  }',
      'ref(Other)',
    ]) {
      expect(
        only(zen(`zenuml\n  ${first}\n  B as Bob`), 'zenuml-late-alias'),
        first,
      ).toHaveLength(1);
    }
  });

  it('stays quiet for declarations above the first message', () => {
    const body = [
      'zenuml',
      '  title Checkout',
      '  accTitle: Checkout flow',
      '  // participants',
      '  D',
      '  @Starter(A)',
      '  group G { C }',
      '  @Actor E',
      '  F #f00',
      '  A as Alice',
      '  B as Bob',
      '  A->B: hi',
    ].join('\n');
    expect(only(zen(body), 'zenuml-late-alias')).toEqual([]);
  });

  it('reads a bare name below `@Starter(...)` as the first message', () => {
    // mermaid 13 declares a bare name only before the starter call; after
    // it, the name is a self call, so the head ends there.
    for (const [lines, line] of [
      [['@Starter(A)', 'B', 'C as Carol'], 4],
      [['@starter(A)', 'A B', 'C as Carol'], 4],
      [['@Starter(A) B', 'C as Carol'], 3],
      [['@Starter(A)', '"B"', 'C as Carol'], 4],
    ] as const) {
      const warnings = only(
        zen(`zenuml\n  ${lines.join('\n  ')}\n  A->C: hi`),
        'zenuml-late-alias',
      );
      expect(
        warnings.map((w) => w.line),
        lines.join(' / '),
      ).toEqual([line]);
    }
    // The rest of the line holding that message is read after it.
    expect(
      only(
        zen('zenuml\n  @Starter(A)\n  B C as Carol\n  A->C: hi'),
        'zenuml-late-alias',
      ).map((w) => w.line),
    ).toEqual([3]);
  });

  it('reads several declarations on one line as the head, as ZenUML does', () => {
    // upstream's `participant-line.spec.ts`: the head is a list of
    // declarations, and a line break between two is optional.
    for (const head of [
      'A B',
      '@Actor A @Database B',
      'A as X Y',
      '@Actor A <<svc>> B #fff C 120 D',
    ]) {
      expect(
        only(
          zen(`zenuml\n  ${head}\n  C as Carol\n  A->C: hi`),
          'zenuml-late-alias',
        ),
        head,
      ).toEqual([]);
    }
  });

  it('flags each plain alias on a late line of several declarations', () => {
    const warnings = only(
      zen('zenuml\n  A->B: hi\n  B as Bob C D as Dan #f00 E as Eve'),
      'zenuml-late-alias',
    );
    expect(
      warnings.map((w) => w.message.match(/"(\w+)" is given/)?.[1]),
    ).toEqual(['B', 'E']);
  });

  it('stays quiet where mermaid applies the late declaration', () => {
    for (const decl of [
      'B as Bob #f00',
      'B as Bob 200',
      '@Actor B',
      'B',
      '// B as Bob',
    ]) {
      expect(
        only(zen(`zenuml\n  A.call()\n  ${decl}`), 'zenuml-late-alias'),
        decl,
      ).toEqual([]);
    }
  });

  it('stays quiet for an alias inside a block or a group', () => {
    for (const body of [
      'zenuml\n  A.call() {\n    B as Bob\n  }',
      'zenuml\n  if(x) {\n    B as Bob\n  }',
      'zenuml\n  A.call()\n  group G {\n    B as Bob\n  }',
    ]) {
      expect(only(zen(body), 'zenuml-late-alias'), body).toEqual([]);
    }
  });

  it('ignores braces and `as` inside strings and comments', () => {
    const body =
      'zenuml\n  A->B: "{ not a block"\n  A->B: x as y\n  /* B as Bob */\n  B as Bob';
    const warnings = only(zen(body), 'zenuml-late-alias');
    expect(warnings.map((w) => w.line)).toEqual([5]);
  });

  it('does not run on mermaid 12, which does not bundle zenuml', () => {
    expect(
      only12(zen('zenuml\n  A->B: hi\n  B as Bob'), 'zenuml-late-alias'),
    ).toEqual([]);
  });
});

describe('zenuml-empty-group rule', () => {
  it('flags a group with no participants, named or not', () => {
    for (const [decl, name] of [
      ['group Backend { }', '"Backend"'],
      ['group "Back end" {}', '"Back end"'],
      ['group { }', 'a group'],
    ] as const) {
      const warnings = only(
        zen(`zenuml\n  ${decl}\n  A->B: hi`),
        'zenuml-empty-group',
      );
      expect(warnings, decl).toHaveLength(1);
      expect(warnings[0].line, decl).toBe(2);
      expect(warnings[0].message, decl).toContain(name);
      expect(warnings[0].severity).toBe('warn');
    }
  });

  it('flags a multi-line group holding only blank lines and comments', () => {
    const warnings = only(
      zen('zenuml\n  group Backend {\n\n    // todo\n  }\n  A->B: hi'),
      'zenuml-empty-group',
    );
    expect(warnings.map((w) => w.line)).toEqual([2]);
  });

  it('stays quiet for a group with a participant', () => {
    for (const body of [
      'zenuml\n  group Backend { A }\n  A->B: hi',
      'zenuml\n  group Backend {\n    @Database A as Db\n  }\n  A->B: hi',
    ]) {
      expect(only(zen(body), 'zenuml-empty-group'), body).toEqual([]);
    }
  });

  it('does not run on mermaid 12', () => {
    expect(
      only12(zen('zenuml\n  group G { }\n  A->B: hi'), 'zenuml-empty-group'),
    ).toEqual([]);
  });
});

describe('the ZenUML scanners on long adversarial lines', () => {
  const time = (body: string) => {
    const start = performance.now();
    checkSemantics(zen(body), RULE_DEFAULTS);
    return performance.now() - start;
  };

  it('reads a long group, declaration and message line quickly', () => {
    const spaces = ' '.repeat(50_000);
    const body = [
      'zenuml',
      `  group${spaces}x`,
      `  A${spaces}as${spaces}`,
      '  A->B: hi',
      `  B${spaces}as${spaces}x${spaces}#`,
      `  group ${spaces}{${spaces}`,
    ].join('\n');
    expect(time(body)).toBeLessThan(500);
  });

  // Each in the dimension that was superlinear: many unclosed groups (each
  // rescanned the rest: 7,000 took 14 s), and one line of colons (each
  // rescanned the line: 100,000 took 2.4 s). Linear, both take milliseconds.
  it('reads many unclosed groups in linear time', () => {
    expect(time(`zenuml\n${'  group{\n'.repeat(28_000)}`)).toBeLessThan(1500);
  });

  it('reads a line of many colons in linear time', () => {
    expect(time(`zenuml\n  ${':'.repeat(400_000)}`)).toBeLessThan(1500);
  });
});
