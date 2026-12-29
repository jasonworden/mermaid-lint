import { describe, expect, it } from 'vitest';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS } from '../../src/rules.js';
import {
  alone,
  block,
  LOOKALIKE_NAMES,
  only,
  ruleLines,
  ruleMessages,
  SCRIPT_NAMES,
  superlinearGrowth,
  timeGrowth,
} from './helpers.js';

describe('no-duplicate-methods rule', () => {
  function classBlock(body: string): Block {
    return block(body, 'classDiagram');
  }

  it('returns [] when no duplicate methods exist', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar() int\n    +baz() string\n  }',
    );
    expect(only(b, 'no-duplicate-methods')).toEqual([]);
  });

  it('fires when a method is declared twice in a class block (warn)', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar() int\n    +bar() int\n  }',
    );
    const warnings = only(b, 'no-duplicate-methods');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`bar()`');
    expect(warnings[0].message).toContain('`Foo`');
    expect(warnings[0].message).toContain('first on line 3');
  });

  it('fires when a method is declared twice via inline syntax', () => {
    const b = classBlock('classDiagram\n  Foo : +bar()\n  Foo : +bar()');
    const warnings = only(b, 'no-duplicate-methods');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`bar()`');
    expect(warnings[0].message).toContain('`Foo`');
  });

  it('returns [] for distinct overloads (different param signatures)', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar(int x) string\n    +bar(String s) string\n  }',
    );
    expect(only(b, 'no-duplicate-methods')).toEqual([]);
  });

  it('returns [] when same method name appears on two different classes', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar()\n  }\n  class Baz {\n    +bar()\n  }',
    );
    expect(only(b, 'no-duplicate-methods')).toEqual([]);
  });

  it('returns [] for repeated attribute (no parens) — not a method', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +int count\n    +int count\n  }',
    );
    expect(only(b, 'no-duplicate-methods')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-duplicate-methods', () => {
    const b = classBlock(
      'classDiagram\n  %% mermaid-lint-disable-diagram no-duplicate-methods: legacy suppression test\n  class Foo {\n    +bar()\n    +bar()\n  }',
    );
    expect(only(b, 'no-duplicate-methods')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar()\n    +bar()\n  }',
    );
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-duplicate-methods': 'off',
    };
    expect(only(b, 'no-duplicate-methods', rules)).toEqual([]);
  });

  it('severity defaults to warn', () => {
    const b = classBlock(
      'classDiagram\n  class Foo {\n    +bar()\n    +bar()\n  }',
    );
    const warnings = only(b, 'no-duplicate-methods');
    expect(warnings[0].severity).toBe('warn');
  });
});

describe('class-duplicate-class rule', () => {
  function classBlock(body: string): Block {
    return block(body, 'classDiagram');
  }

  it('returns [] when class declarations are unique', () => {
    const b = classBlock('classDiagram\n  class User\n  class Account');
    expect(only(b, 'class-duplicate-class')).toEqual([]);
  });

  it('flags duplicate class declarations', () => {
    const b = classBlock('classDiagram\n  class User\n  class User');
    const warnings = only(b, 'class-duplicate-class');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`User`');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('does not treat classDef as a class declaration', () => {
    const b = classBlock(
      'classDiagram\n  class User\n  classDef active fill:#fff',
    );
    expect(only(b, 'class-duplicate-class')).toEqual([]);
  });
});

describe('class names outside ASCII', () => {
  const type = 'classDiagram';

  it.each(LOOKALIKE_NAMES)('keeps %s apart from %s', (name, ascii) => {
    expect(
      ruleLines(
        `${type}\n  class ${name}\n  class ${ascii}`,
        type,
        'class-duplicate-class',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `${type}\n  class ${name} {\n  }\n  class ${ascii} {\n  }`,
        type,
        'class-duplicate-class',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `${type}\n  ${name} : +run()\n  ${ascii} : +run()`,
        type,
        'no-duplicate-methods',
      ),
    ).toEqual([]);
  });

  it.each(SCRIPT_NAMES)(
    'still reports what repeats under the name %s',
    (name) => {
      expect(
        ruleMessages(
          `${type}\n  class ${name}\n  class ${name}`,
          type,
          'class-duplicate-class',
        ),
      ).toEqual([
        expect.stringContaining(`class \`${name}\` is declared more than once`),
      ]);
      expect(
        ruleLines(
          `${type}\n  class ${name} {\n    +run()\n    +run()\n  }`,
          type,
          'no-duplicate-methods',
        ),
      ).toEqual([4]);
      expect(
        ruleLines(
          `${type}\n  ${name} : +run()\n  ${name} : +run()`,
          type,
          'no-duplicate-methods',
        ),
      ).toEqual([3]);
      // A method named in another script, too.
      expect(
        ruleLines(
          `${type}\n  class K {\n    +${name}()\n    +${name}()\n  }`,
          type,
          'no-duplicate-methods',
        ),
      ).toEqual([4]);
    },
  );
});

describe('class-bare-name rule', () => {
  const at = (body: string) =>
    ruleLines(body, body.split('\n')[0], 'class-bare-name');

  it('reports a class name alone on its line', () => {
    expect(at('classDiagram\n  class A\n  Foo')).toEqual([3]);
    expect(
      ruleMessages(
        'classDiagram\n  class A\n  Foo',
        'classDiagram',
        'class-bare-name',
      ),
    ).toEqual([
      '`Foo` on its own declares no class, so mermaid draws nothing for this line. Write `class Foo`.',
    ]);
    for (const name of ['`Foo Bar`', 'List~int~', 'a.Foo', 'Foo %% later']) {
      expect(at(`classDiagram-v2\n  A <|-- B\n  ${name}`), name).toEqual([3]);
    }
  });

  it('reports a line of words with no colon', () => {
    const say = (line: string) =>
      ruleMessages(
        `classDiagram\n  class A\n  ${line}`,
        'classDiagram',
        'class-bare-name',
      );
    expect(say('A int x')).toEqual([
      '`A int x` is no statement mermaid knows, so it draws nothing for this line. Write a class as `class Name`, and a member as `Name : member`.',
    ]);
    expect(say('Class Foo')).toEqual([
      '`Class Foo` is no statement mermaid knows, so it draws nothing for this line. Keywords are case-sensitive: write `class`.',
    ]);
    expect(say('title My Diagram')).toEqual([
      '`title My Diagram` is no statement mermaid knows, so it draws nothing for this line. A class diagram takes its title from the front matter: `title: My Diagram`.',
    ]);
    expect(say('accTitle My Diagram')).toEqual([
      '`accTitle My Diagram` is no statement mermaid knows, so it draws nothing for this line. Put a colon after the keyword: `accTitle: My Diagram`.',
    ]);
    for (const line of [
      'interface Foo',
      'Foo\tBar',
      'Foo Bar  ',
      'Foo Bar %% later',
      'Foo Bar~int~',
      'A B C D',
      'Direction LR',
    ]) {
      expect(at(`classDiagram\n  class A\n  ${line}`), line).toEqual([3]);
    }
  });

  it('leaves a line another rule or mermaid itself reports alone', () => {
    for (const line of [
      'direction LR x',
      'foo direction LR',
      'Adirection LR',
      // Goes on to a value on the next line.
      'LR direction',
      'Foo Bar : x',
      // Links written tight: mermaid draws each one.
      'A--B',
      'A..B',
      'A x--B',
      'A--o B',
    ]) {
      expect(at(`classDiagram\n  class A\n  ${line}`), line).toEqual([]);
    }
    expect(at('classDiagram\n  A <|-- %% ducks\n  Foo Bar')).toEqual([]);
    expect(at('classDiagram\n  class A {\n    int x\n  }')).toEqual([]);
  });

  it('stays linear on a long line of words', () => {
    for (const unit of ['a ', 'a', 'a-', ' ', 'a~']) {
      const growth = timeGrowth(
        (n) => `classDiagram\n  class A\n  Foo ${unit.repeat(n)}!`,
        (body) =>
          only(
            block(body, 'classDiagram'),
            'class-bare-name',
            alone('class-bare-name'),
          ),
        5_000,
      );
      expect(growth, unit).toBeLessThan(superlinearGrowth());
    }
  });

  it('leaves every statement, a body and a keyword alone', () => {
    for (const body of [
      'classDiagram\n  class A\n  A : +int x\n  <<interface>> A\n  A <|-- B',
      'classDiagram\n  class A {\n    Foo\n    bar\n  }',
      'classDiagram\n  namespace N {\n    class A {\n      Foo\n    }\n  }',
      'classDiagram\n  accDescr {\n    Foo\n  }\n  class A',
      'classDiagram\n  class A\n  %% Foo',
      'classDiagram\n  class\n  direction\n  end',
      // The text of the blank title, and a line joined by a comment.
      'classDiagram\n  class A\n  accTitle:\n\n  %% x\n  Foo',
      'classDiagram\n  Animal <|-- %% ducks\n\n  Duck',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });

  it.each(SCRIPT_NAMES)('reads the name %s', (name) => {
    expect(at(`classDiagram\n  class A\n  ${name}`)).toEqual([3]);
  });
});
