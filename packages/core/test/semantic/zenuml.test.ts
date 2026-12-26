import { describe, expect, it } from 'vitest';
import { RULE_DEFAULTS } from '../../src/rules.js';
import { checkSemantics } from '../../src/semantic/index.js';
import { block, only, superlinearGrowth, timeGrowth } from './helpers.js';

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
    // The rest of the line holding that message is read after it, and the
    // message says the alias is on that line, not below it.
    const sameLine = only(
      zen('zenuml\n  @Starter(A)\n  B C as Carol\n  A->C: hi'),
      'zenuml-late-alias',
    );
    expect(sameLine.map((w) => w.line)).toEqual([3]);
    expect(sameLine[0].message).toContain(
      'after the first message, on its line (line 3)',
    );
    expect(sameLine[0].message).not.toContain('below');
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
});

describe('zenuml-empty-group rule', () => {
  // mermaid 13.0.0 draws `group "a{b" { C }` with its name, and draws nothing
  // for `group "a{b" { }`: the brace in the quoted name opens no block.
  it('reads a brace inside a quoted group name as part of the name', () => {
    const warnings = only(
      zen('zenuml\n  group "a{b" { }\n  A->B: hi'),
      'zenuml-empty-group',
    );
    expect(warnings.map((w) => w.line)).toEqual([2]);
    expect(warnings[0].message).toContain('group "a{b"');
    expect(
      only(
        zen('zenuml\n  group "a{b" { C }\n  A->B: hi'),
        'zenuml-empty-group',
      ),
    ).toEqual([]);
  });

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

  it('reads `group` run on into a name in another script as a participant', () => {
    // mermaid's model has the participant `group世` and no group, as it has
    // `groupX` and none; `group 世 { }` is the empty group.
    for (const decl of ['group世 { }', 'groupX { }']) {
      expect(
        only(zen(`zenuml\n  ${decl}\n  A->B: hi`), 'zenuml-empty-group'),
        decl,
      ).toEqual([]);
    }
    const named = only(
      zen('zenuml\n  group 世 { }\n  A->B: hi'),
      'zenuml-empty-group',
    );
    expect(named.map((w) => w.line)).toEqual([2]);
    expect(named[0].message).toContain('"世"');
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
  // Each asserts how the time grows with the input, not the time: a limit
  // in milliseconds is a measure of the runner too.
  const scan = (body: string) => {
    checkSemantics(zen(body), RULE_DEFAULTS);
  };

  it('reads many unclosed groups in linear time', { timeout: 60_000 }, () => {
    const growth = timeGrowth(
      (groups) => `zenuml\n${'  group{\n'.repeat(groups)}`,
      scan,
      3_000,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
  });

  it('reads a line of many colons in linear time', { timeout: 60_000 }, () => {
    const growth = timeGrowth(
      (colons) => `zenuml\n  ${':'.repeat(colons)}`,
      scan,
      50_000,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
  });
});

// Render probes, mermaid 13.0.0: a participant declared twice keeps one of
// each attribute, the later; and a participant listed in two groups is drawn
// inside both group boxes, which overlap. mermaid warns about neither.
describe('zenuml-redeclared-participant rule', () => {
  const RULE = 'zenuml-redeclared-participant';
  const lines = (body: string) => only(zen(body), RULE).map((w) => w.line);

  it('flags each attribute declared again with another value, naming the earlier line', () => {
    const [finding] = only(
      zen('zenuml\n  A as Alice\n  A as Alicia\n  A->B: hi'),
      RULE,
    );
    expect(finding.line).toBe(3);
    expect(finding.severity).toBe('warn');
    expect(finding.message).toContain(
      'alias "Alicia" here and "Alice" on line 2',
    );
    for (const [first, again] of [
      ['@Actor A', '@Database A'],
      ['<<db>> A', '<<svc>> A'],
      ['A #f00', 'A #0f0'],
      ['A 200', 'A 300'],
    ]) {
      expect(
        lines(`zenuml\n  ${first}\n  ${again}\n  A->B: hi`),
        again,
      ).toEqual([3]);
    }
  });

  it('names every attribute that changed in one finding', () => {
    const [finding] = only(
      zen('zenuml\n  @Actor A as Alice\n  @Database A as Alicia\n  A->B: hi'),
      RULE,
    );
    expect(finding.message).toContain(
      'annotator `@Database` here and `@Actor`',
    );
    expect(finding.message).toContain('alias "Alicia" here and "Alice"');
  });

  it('reads a group, one line of several, a late styled line, and CRLF', () => {
    expect(
      lines('zenuml\n  group G { A as Alice }\n  A as Alicia\n  A->B: hi'),
    ).toEqual([3]);
    expect(
      lines(
        'zenuml\n  group G {\n    A as Alice\n  }\n  A as Alicia\n  A->B: hi',
      ),
    ).toEqual([5]);
    expect(lines('zenuml\n  A as Alice A as Alicia\n  A->B: hi')).toEqual([2]);
    expect(
      lines('zenuml\n  A as Alice\n  A->B: hi\n  A as Alicia #f00'),
    ).toEqual([4]);
    expect(
      lines('zenuml\r\n  A as Alice\r\n  A as Alicia\r\n  A->B: hi\r\n'),
    ).toEqual([3]);
  });

  it('reads a declaration inside a block, and statements split at `;`', () => {
    // mermaid applies a declaration in a block that has more than a bare
    // name: it draws "Alicia", and an `@Actor` or `<<svc>>` there too.
    expect(
      lines(
        'zenuml\n  A as Alice\n  B\n  A.m()\n  if(x) {\n    A as Alicia #f00\n  }',
      ),
    ).toEqual([6]);
    expect(
      lines('zenuml\n  A as Alice\n  A.m() {\n    A as Alicia\n  }'),
    ).toEqual([4]);
    expect(
      lines('zenuml\n  <<db>> A\n  A.m()\n  while(x) {\n    <<svc>> A\n  }'),
    ).toEqual([5]);
    expect(lines('zenuml\n  A as Alice; A as Alicia\n  A.m()')).toEqual([2]);
    expect(lines('zenuml\n  A as Alice\n  B; A as Alicia\n  A.m()')).toEqual([
      3,
    ]);
    // A bare name in a block is a message.
    expect(
      lines('zenuml\n  A as Alice\n  A.m()\n  if(x) {\n    A\n  }'),
    ).toEqual([]);
  });

  it('stays quiet where mermaid draws one participant as written', () => {
    for (const body of [
      // The fixed form, and a bare or partial redeclaration, which merges.
      'zenuml\n  A as Alicia\n  A->B: hi',
      'zenuml\n  @Actor A\n  A\n  A->B: hi',
      'zenuml\n  A as Alice\n  A #f00\n  A->B: hi',
      'zenuml\n  @Actor A\n  <<svc>> A\n  A->B: hi',
      // The same value, written another way.
      'zenuml\n  @Actor A\n  @actor A\n  A->B: hi',
      'zenuml\n  A #0f0\n  A #0F0\n  A->B: hi',
      'zenuml\n  A as "Alice"\n  A as Alice\n  A->B: hi',
      'zenuml\n  @Starter A\n  @Actor A\n  A->B: hi',
      // A comment, a string, or a plain late line (a message, not a declaration).
      'zenuml\n  A as Alice\n  // A as Alicia\n  A->B: "A as Alicia"',
      'zenuml\n  A as Alice\n  A->B: hi\n  A as Alicia',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });
});

describe('zenuml-participant-in-two-groups rule', () => {
  const RULE = 'zenuml-participant-in-two-groups';
  const lines = (body: string) => only(zen(body), RULE).map((w) => w.line);

  it('flags a participant in a second group, naming the first', () => {
    const [finding] = only(
      zen('zenuml\n  group G1 { A B }\n  group G2 { B C }\n  A->B: hi'),
      RULE,
    );
    expect(finding.line).toBe(3);
    expect(finding.severity).toBe('warn');
    expect(finding.message).toContain('group "G1" (line 2) and in group "G2"');
  });

  it('flags multi-line, unnamed and same-named groups, and CRLF', () => {
    expect(
      lines(
        'zenuml\n  group G1 {\n    A\n    B\n  }\n  group G2 {\n    B\n  }\n  A->B: hi',
      ),
    ).toEqual([7]);
    const [unnamed] = only(
      zen('zenuml\n  group { A B }\n  group { B C }\n  A->B: hi'),
      RULE,
    );
    expect(unnamed.message).toContain(
      'an unnamed group (line 2) and in another unnamed group',
    );
    expect(
      lines('zenuml\n  group G { A B }\n  group G { B }\n  A->B: hi'),
    ).toEqual([3]);
    expect(
      lines(
        'zenuml\r\n  group G1 { A B }\r\n  group G2 { B }\r\n  A->B: hi\r\n',
      ),
    ).toEqual([3]);
  });

  it('reads past a `}` in a string, and a group inside a block', () => {
    expect(
      lines('zenuml\n  group G1 { "A}" B }\n  group G2 { B }\n  B.m()'),
    ).toEqual([3]);
    expect(
      lines(
        'zenuml\n  group G1 { A }\n  A.m()\n  if(x) {\n    group G2 { A }\n  }',
      ),
    ).toEqual([5]);
  });

  it('stays quiet for a participant in one group', () => {
    for (const body of [
      // The fixed form.
      'zenuml\n  group G1 { A B }\n  group G2 { C }\n  A->B: hi',
      // Named twice in one group, or again outside any group.
      'zenuml\n  group G1 { A B B }\n  A->B: hi',
      'zenuml\n  group G1 { A B }\n  B\n  A->B: hi',
      // In a comment.
      'zenuml\n  group G1 { A B }\n  // group G2 { B }\n  A->B: hi',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });
});
