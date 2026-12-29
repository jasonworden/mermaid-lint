import { describe, expect, it } from 'vitest';
import {
  block,
  LOOKALIKE_NAMES,
  only,
  ruleLines,
  SCRIPT_NAMES,
} from './helpers.js';

describe('C4 rules', () => {
  function c4Block(body: string): Block {
    return block(body, 'C4Context');
  }

  it('returns [] for a valid C4Context model', () => {
    const b = c4Block(
      'C4Context\n  Person(customer, "Customer")\n  System(banking, "Banking")\n  Rel(customer, banking, "Uses")\n  UpdateElementStyle(customer, $fontColor="green")\n  UpdateRelStyle(customer, banking, $textColor="green")',
    );
    expect(only(b, 'c4-duplicate-id')).toEqual([]);
    expect(only(b, 'c4-undefined-element-style')).toEqual([]);
    expect(only(b, 'c4-undefined-relationship-style-endpoint')).toEqual([]);
  });

  it('flags duplicate element and boundary ids', () => {
    const b = c4Block(
      'C4Context\n  Person(customer, "Customer")\n  Enterprise_Boundary(customer, "Enterprise") {\n    System(banking, "Banking")\n  }',
    );
    const warnings = only(b, 'c4-duplicate-id');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`customer`');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('tracks nested boundary element ids', () => {
    const b = c4Block(
      'C4Context\n  Enterprise_Boundary(e, "Enterprise") {\n    System(app, "App")\n    System_Boundary(scope, "Scope") {\n      System(app, "Duplicate App")\n    }\n  }',
    );
    expect(only(b, 'c4-duplicate-id')).toHaveLength(1);
  });

  it('flags UpdateElementStyle targets that are not declared', () => {
    const b = c4Block(
      'C4Context\n  Person(customer, "Customer")\n  UpdateElementStyle(banking, $fontColor="red")',
    );
    const warnings = only(b, 'c4-undefined-element-style');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`banking`');
    expect(warnings[0].line).toBe(3);
  });

  it('flags UpdateRelStyle endpoints that are not declared', () => {
    const b = c4Block(
      'C4Context\n  Person(customer, "Customer")\n  System(banking, "Banking")\n  UpdateRelStyle(visitor, banking, $textColor="red")\n  UpdateRelStyle(customer, admin, $textColor="red")',
    );
    const warnings = only(b, 'c4-undefined-relationship-style-endpoint');
    expect(warnings).toHaveLength(2);
    expect(warnings[0].message).toContain('`visitor`');
    expect(warnings[0].line).toBe(4);
    expect(warnings[1].message).toContain('`admin`');
    expect(warnings[1].line).toBe(5);
  });

  const people = '  Person(a, "A")\n  Person(b, "B")\n';
  const messages = (body: string, rule: string) =>
    only(block(body, body.split('\n')[0]), rule).map((w) => [
      w.line,
      w.message,
    ]);

  it('reports a style that stands above what it styles', () => {
    expect(
      messages(
        `C4Context\n  UpdateElementStyle(a, $bgColor="red")\n${people}`,
        'c4-undefined-element-style',
      ),
    ).toEqual([
      [
        2,
        'C4 UpdateElementStyle styles `a` before it is declared (on line 3): mermaid applies a style only to what is already there, so this one does nothing. Move it below the declaration.',
      ],
    ]);
    expect(
      messages(
        `C4Context\n${people}  UpdateRelStyle(a, b, $textColor="red")\n  Rel(a, b, "x")`,
        'c4-undefined-relationship-style-endpoint',
      ),
    ).toEqual([
      [
        4,
        'C4 UpdateRelStyle styles the relationship from `a` to `b` before it is declared (on line 5): mermaid applies a style only to what is already there, so this one does nothing. Move it below the relationship.',
      ],
    ]);
  });

  it('reports a relationship style that matches no relationship', () => {
    const rule = 'c4-undefined-relationship-style-endpoint';
    for (const rel of ['Rel', 'BiRel', 'Rel_Back', 'Rel_U']) {
      const w = messages(
        `C4Context\n${people}  ${rel}(a, b, "x")\n  UpdateRelStyle(b, a, $textColor="red")`,
        rule,
      );
      expect(w, rel).toEqual([
        [
          5,
          'C4 UpdateRelStyle names no relationship: none runs from `b` to `a`, so it is applied to nothing. The one there is runs from `a` to `b`: name the ids in that order.',
        ],
      ]);
      expect(
        messages(
          `C4Context\n${people}  ${rel}(a, b, "x")\n  UpdateRelStyle(a, b, $textColor="red")`,
          rule,
        ),
        rel,
      ).toEqual([]);
    }
    expect(
      messages(
        `C4Context\n${people}  UpdateRelStyle(a, b, $textColor="red")`,
        rule,
      )[0][1],
    ).toContain('Check the ids, or declare the relationship.');
    expect(
      messages(
        `C4Dynamic\n${people}  RelIndex(1, a, b, "x")\n  UpdateRelStyle(a, b, $textColor="red")`,
        rule,
      ),
    ).toEqual([]);
  });

  it('reads every C4 type, its nodes and queues, and an element without a label', () => {
    for (const type of [
      'C4Container',
      'C4Component',
      'C4Dynamic',
      'C4Deployment',
    ]) {
      const body = `${type}\n  Person(a, "A")\n  Person(a, "B")\n  UpdateElementStyle(z, $bgColor="red")\n  UpdateRelStyle(a, z, $textColor="red")`;
      expect(ruleLines(body, type, 'c4-duplicate-id'), type).toEqual([3]);
      expect(ruleLines(body, type, 'c4-undefined-element-style')).toEqual([4]);
      expect(
        ruleLines(body, type, 'c4-undefined-relationship-style-endpoint'),
      ).toEqual([5]);
    }
    for (const element of [
      'Deployment_Node(n, "N") {\n    Person(a, "A")\n  }',
      'Node_L(n, "N") {\n    Person(a, "A")\n  }',
      'Boundary(n) {\n    Person(a, "A")\n  }',
      'SystemQueue_Ext(n, "N")',
      'Person(n)',
    ]) {
      expect(
        messages(
          `C4Deployment\n  ${element}\n  UpdateElementStyle(n, $bgColor="red")`,
          'c4-undefined-element-style',
        ),
        element,
      ).toEqual([]);
    }
  });

  it('follows an id that `$alias` gives, and leaves renamed ends alone', () => {
    expect(
      messages(
        'C4Context\n  Person(a, "A", $alias="b")\n  UpdateElementStyle(b, $bgColor="red")',
        'c4-undefined-element-style',
      ),
    ).toEqual([]);
    expect(
      messages(
        `C4Context\n${people}  Person(c, "C")\n  Rel(a, b, "x", $from="c")\n  UpdateRelStyle(c, b, $textColor="red")`,
        'c4-undefined-relationship-style-endpoint',
      ),
    ).toEqual([]);
  });

  it('is suppressed by a targeted Mermaid comment', () => {
    const b = c4Block(
      'C4Context\n  %% mermaid-lint-disable-diagram c4-undefined-element-style: legacy suppression test\n  Person(customer, "Customer")\n  UpdateElementStyle(banking, $fontColor="red")',
    );
    expect(only(b, 'c4-undefined-element-style')).toEqual([]);
  });
});

describe('C4 ids outside ASCII', () => {
  const type = 'C4Context';

  it.each(LOOKALIKE_NAMES)('keeps %s apart from %s', (name, ascii) => {
    expect(
      ruleLines(
        `${type}\n  Person(${name}, "one")\n  Person(${ascii}, "two")`,
        type,
        'c4-duplicate-id',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `${type}\n  Person(${ascii}, "one")\n  UpdateElementStyle(${name}, $bgColor="red")`,
        type,
        'c4-undefined-element-style',
      ),
    ).toEqual([3]);
  });

  it.each(SCRIPT_NAMES)(
    'still reports what goes wrong under the id %s',
    (name) => {
      expect(
        ruleLines(
          `${type}\n  Person(${name}, "one")\n  Person(${name}, "two")`,
          type,
          'c4-duplicate-id',
        ),
      ).toEqual([3]);
      const styled = `${type}\n  Person(${name}, "one")\n  Person(Z, "two")\n  Rel(${name}, Z, "uses")\n  UpdateElementStyle(${name}, $bgColor="red")\n  UpdateRelStyle(${name}, Z, $textColor="red")`;
      expect(ruleLines(styled, type, 'c4-undefined-element-style')).toEqual([]);
      expect(
        ruleLines(styled, type, 'c4-undefined-relationship-style-endpoint'),
      ).toEqual([]);
      expect(
        ruleLines(
          `${type}\n  Person(Y, "one")\n  Person(Z, "two")\n  Rel(Y, Z, "uses")\n  UpdateRelStyle(${name}, Z, $textColor="red")`,
          type,
          'c4-undefined-relationship-style-endpoint',
        ),
      ).toEqual([5]);
    },
  );
});
