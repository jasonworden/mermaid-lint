import { describe, expect, it } from 'vitest';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS } from '../../src/rules.js';
import {
  block,
  LOOKALIKE_NAMES,
  only,
  ruleLines,
  ruleMessages,
  SCRIPT_NAMES,
} from './helpers.js';

describe('state-duplicate-transition rule', () => {
  function stateBlock(body: string): Block {
    return block(body, 'stateDiagram-v2');
  }

  it('returns [] when every transition is distinct', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Running\n  Running --> [*]',
    );
    expect(only(b, 'state-duplicate-transition')).toEqual([]);
  });

  it('fires when an identical transition is repeated (warn)', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  Idle --> Running\n  Idle --> Running',
    );
    const warnings = only(b, 'state-duplicate-transition');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Idle`');
    expect(warnings[0].message).toContain('`Running`');
    expect(warnings[0].message).toContain('first on line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('treats transitions with different labels as distinct', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  Idle --> Running : start\n  Idle --> Running : resume',
    );
    expect(only(b, 'state-duplicate-transition')).toEqual([]);
  });

  it('flags a repeated transition carrying the same label', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  Idle --> Running : start\n  Idle --> Running : start',
    );
    expect(only(b, 'state-duplicate-transition')).toHaveLength(1);
  });

  it('also applies to the v1 stateDiagram keyword', () => {
    const b = block('stateDiagram\n  A --> B\n  A --> B', 'stateDiagram');
    expect(only(b, 'state-duplicate-transition')).toHaveLength(1);
  });

  it('returns [] for non-state diagrams', () => {
    const b = block('flowchart LR\n  A --> B\n  A --> B');
    expect(only(b, 'state-duplicate-transition')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram state-duplicate-transition', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  %% mermaid-lint-disable-diagram state-duplicate-transition: legacy suppression test\n  A --> B\n  A --> B',
    );
    expect(only(b, 'state-duplicate-transition')).toEqual([]);
  });
});

describe('state-duplicate-state rule', () => {
  function stateBlock(body: string): Block {
    return block(body, 'stateDiagram-v2');
  }

  it('returns [] when state declarations are unique', () => {
    const b = stateBlock('stateDiagram-v2\n  state A\n  state B');
    expect(only(b, 'state-duplicate-state')).toEqual([]);
  });

  it('flags duplicate state declarations', () => {
    const b = stateBlock('stateDiagram-v2\n  state A\n  state A');
    const warnings = only(b, 'state-duplicate-state');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`A`');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('handles aliased state declarations', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  state "Ready" as A\n  state "Waiting" as A',
    );
    expect(only(b, 'state-duplicate-state')).toHaveLength(1);
  });

  it('does not treat transition-only implicit states as declarations', () => {
    const b = stateBlock('stateDiagram-v2\n  A --> B\n  A --> C');
    expect(only(b, 'state-duplicate-state')).toEqual([]);
  });
});

describe('state-empty-composite rule', () => {
  function stateBlock(body: string): Block {
    return block(body, 'stateDiagram-v2');
  }

  it('returns [] when a composite state has a body', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  state Configuring {\n    [*] --> Idle\n  }',
    );
    expect(only(b, 'state-empty-composite')).toEqual([]);
  });

  it('fires for an empty composite body (warn)', () => {
    const b = stateBlock('stateDiagram-v2\n  state Configuring {\n  }');
    const warnings = only(b, 'state-empty-composite');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Configuring`');
    expect(warnings[0].line).toBe(2);
  });

  it('treats a comment-only composite body as empty', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  state Configuring {\n    %% TODO\n  }',
    );
    expect(only(b, 'state-empty-composite')).toHaveLength(1);
  });

  it('counts a nested composite as content for its parent', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  state Outer {\n    state Inner {\n      [*] --> X\n    }\n  }',
    );
    // Only Outer is non-empty; Inner has a body too — zero findings.
    expect(only(b, 'state-empty-composite')).toEqual([]);
  });

  it('uses the `as` alias for the name when present', () => {
    const b = stateBlock('stateDiagram-v2\n  state "Long Name" as ln {\n  }');
    const warnings = only(b, 'state-empty-composite');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`ln`');
  });

  it('returns [] when configured off', () => {
    const b = stateBlock('stateDiagram-v2\n  state Configuring {\n  }');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'state-empty-composite': 'off',
    };
    expect(only(b, 'state-empty-composite', rules)).toEqual([]);
  });
});

describe('state-self-transition rule', () => {
  function stateBlock(body: string): Block {
    return block(body, 'stateDiagram-v2');
  }

  const enabled: ResolvedRules = {
    ...RULE_DEFAULTS,
    'state-self-transition': 'warn',
  };

  it('is off by default', () => {
    const b = stateBlock('stateDiagram-v2\n  A --> A');
    expect(only(b, 'state-self-transition')).toEqual([]);
  });

  it('fires for a self-transition when enabled', () => {
    const b = stateBlock(
      'stateDiagram-v2\n  Idle --> Running\n  Idle --> Idle',
    );
    const warnings = only(b, 'state-self-transition', enabled);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Idle`');
    expect(warnings[0].line).toBe(3);
  });

  it('does not flag the [*] pseudostate', () => {
    const b = stateBlock('stateDiagram-v2\n  [*] --> A\n  A --> [*]');
    expect(only(b, 'state-self-transition', enabled)).toEqual([]);
  });
});

describe('state-truncated-text rule', () => {
  const rule = 'state-truncated-text';
  const lines = (body: string, type = 'stateDiagram-v2') =>
    only(block(body, type), rule);

  it('reports a note whose first character mermaid drops (error)', () => {
    const w = lines('stateDiagram-v2\n  A --> B\n  note left of A:hello');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'error']]);
    expect(w[0].message).toContain('reads "ello" instead of "hello"');
    const one = lines('stateDiagram-v2\n  A --> B\n  note right of A:h');
    expect(one[0].message).toContain('reads nothing instead of "h"');
  });

  it('reports text after a second colon in a described alias', () => {
    const w = lines('stateDiagram-v2\n  state "d" as A : x : y\n  A --> B');
    expect(w.map((x) => x.line)).toEqual([2]);
    expect(w[0].message).toContain('draws "x" and drops `: y`');
  });

  it('leaves the fixed forms and similar lines alone', () => {
    for (const body of [
      'stateDiagram-v2\n  A --> B\n  note left of A: hello',
      'stateDiagram-v2\n  A --> B\n  note left of A :hello',
      'stateDiagram-v2\n  A --> B\n  %% note left of A:hello',
      'stateDiagram-v2\n  A --> B\n  note left of A\n    a:b\n  end note',
      'stateDiagram-v2\n  state "d" as A : x #58; y\n  A --> B',
      'stateDiagram-v2\n  state "a:b" as A : x\n  A --> B',
      'stateDiagram-v2\n  A : x : y\n  A --> B : go : now',
      // A second `:` is a syntax error, spaced or not: that covers it.
      'stateDiagram-v2\n  A --> B\n  note right of A:12:30',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('reads stateDiagram, CRLF and frontmatter', () => {
    expect(
      lines('stateDiagram\n  A --> B\n  note left of A:hi', 'stateDiagram'),
    ).toHaveLength(1);
    expect(
      lines('stateDiagram-v2\r\n  A --> B\r\n  note left of A:hi\r\n')[0]
        .message,
    ).toContain('"i" instead of "hi"');
    expect(
      lines(
        '---\ntitle: note left of A:x\n---\nstateDiagram-v2\n  note left of A:hi',
      ).map((x) => x.line),
    ).toEqual([5]);
  });
});

describe('state ids outside ASCII', () => {
  const type = 'stateDiagram-v2';

  it.each(LOOKALIKE_NAMES)('keeps %s apart from %s', (name, ascii) => {
    expect(
      ruleLines(
        `${type}\n  ${ascii} --> ${name}`,
        type,
        'state-self-transition',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `${type}\n  ${name} --> Z\n  ${ascii} --> Z`,
        type,
        'state-duplicate-transition',
      ),
    ).toEqual([]);
    expect(
      ruleLines(
        `${type}\n  state "one" as ${name}\n  state "two" as ${ascii}\n  ${name} --> ${ascii}`,
        type,
        'state-duplicate-state',
      ),
    ).toEqual([]);
  });

  it.each(SCRIPT_NAMES)(
    'still reports what repeats under the id %s',
    (name) => {
      expect(
        ruleMessages(
          `${type}\n  ${name} --> ${name}`,
          type,
          'state-self-transition',
        ),
      ).toEqual([expect.stringContaining(`\`${name} --> ${name}\``)]);
      expect(
        ruleLines(
          `${type}\n  ${name} --> Z\n  ${name} --> Z`,
          type,
          'state-duplicate-transition',
        ),
      ).toEqual([3]);
      expect(
        ruleLines(
          `${type}\n  state "one" as ${name}\n  state "two" as ${name}\n  ${name} --> Z`,
          type,
          'state-duplicate-state',
        ),
      ).toEqual([3]);
      expect(
        ruleLines(
          `${type}\n  state ${name} {\n  }\n  ${name} --> Z`,
          type,
          'state-empty-composite',
        ),
      ).toEqual([2]);
      expect(
        ruleLines(
          `${type}\n  state "a" as ${name}:one:two\n  ${name} --> Z`,
          type,
          'state-truncated-text',
        ),
      ).toEqual([2]);
    },
  );
});

describe('state-semicolon rule', () => {
  const rule = 'state-semicolon';
  const found = (line: string, type = 'stateDiagram-v2') =>
    only(block(`${type}\n  A --> B\n  ${line}`, type), rule);

  it('reports text cut at a `;` (error)', () => {
    for (const line of [
      'A --> B: ordinary error; retry same identity',
      'A : ordinary error; retry same identity',
      'note right of A: ordinary error; retry same identity',
      'A:::hot --> B:::hot : ordinary error; retry same identity',
      '[*] --> A: ordinary error; retry same identity',
    ]) {
      const w = found(line);
      expect(
        w.map((x) => [x.line, x.severity]),
        line,
      ).toEqual([[3, 'error']]);
      expect(w[0].message, line).toBe(
        'mermaid ends this text at the `;`: it draws "ordinary error" and reads `; retry same identity` as new states. Write the semicolon as `#59;` to draw it.',
      );
    }
  });

  it('offers a line of its own where a statement follows the `;`', () => {
    expect(found('A --> B: x; C --> D: y')[0].message).toContain(
      'Write the semicolon as `#59;` to draw it, or put the next statement on its own line.',
    );
  });

  it('says what is left of a text that a `;` starts, or a tight note', () => {
    expect(found('A --> B: ;x')[0].message).toContain('it draws nothing and');
    expect(found('note right of A:xy; z')[0].message).toContain(
      'it draws "y" and',
    );
  });

  it('names the mermaid form of an HTML entity', () => {
    expect(found('A --> B: a &amp; b')[0].message).toBe(
      'mermaid ends this text at the `;`: it draws "a &amp" and reads `; b` as new states. Write `&amp;` as `#amp;` to draw it.',
    );
  });

  it('reports a `;` that ends a text', () => {
    for (const line of [
      'A --> B: ok;',
      'A : ok;  ',
      'note left of A: ok;',
      'A --> B: ok; %% why',
    ]) {
      const w = found(line);
      expect(
        w.map((x) => x.line),
        line,
      ).toEqual([3]);
      expect(w[0].message, line).toBe(
        'mermaid does not end a statement at a `;`: it draws a state named `;` after this one. Remove the `;`, or write `#59;` to draw it in the text.',
      );
    }
  });

  it('reports a `;` between statements, by the state it names', () => {
    for (const [line, state] of [
      ['[*] --> A; A --> B', 'A;'],
      ['A --> B;', 'B;'],
      ['A --> B ;', ';'],
      ['A --> [*];', ';'],
      ['A;', 'A;'],
      ['state C <<choice>>;', ';'],
      ['state "Sea" as C;', 'C;'],
      ['hide empty description;', ';'],
      ['B:::hot; A --> B;', 'B;'],
    ]) {
      const w = found(line);
      expect(w, line).toHaveLength(1);
      expect(w[0].message, line).toBe(
        `mermaid does not end a statement at a \`;\`: it draws a state named \`${state}\`. Remove the \`;\` and put each statement on its own line.`,
      );
    }
    expect(
      ruleLines(
        'stateDiagram-v2\n  state F {\n    A --> B\n  };',
        'stateDiagram-v2',
        rule,
      ),
    ).toEqual([4]);
  });

  it('leaves a `;` mermaid reads as written alone', () => {
    for (const line of [
      'A --> B: ordinary error#59; retry',
      'A --> B: a #lt;b#gt; #amp; #35;1',
      'state "a; b" as C',
      'state "a" as C : x; y',
      'note right of A\n    x: y; z\n  end note',
      'note right of A:\n    x: y; z\n  end note',
      'note right of A hello\n    x --> y; z\n  End Note',
      'classDef hot fill:red;',
      'classDef hot fill:red;stroke:blue',
      'class A hot;',
      'style A fill:red; stroke:blue',
      'direction LR;',
      'accTitle: a; b',
      'accDescr: a; b',
      'accDescr {\n    A : a; b\n  }',
      'click A "u; v" "t"',
      '%% A --> B: x; y',
      'A --> B %% x; y',
      'A --> B # x; y',
      '# A : x; y',
      'A%% x; y',
      'A --> B%% x : a; b',
      'A --> [*]# x; y',
      'A --> B:::hot;',
    ]) {
      expect(found(line), line).toEqual([]);
    }
  });

  it('reads on after a note or a description closes', () => {
    expect(
      ruleLines(
        'stateDiagram-v2\n  note right of A\n    x; y\n  end note\n  accDescr {\n    a; b\n  }\n  A --> B: x; y',
        'stateDiagram-v2',
        rule,
      ),
    ).toEqual([8]);
  });

  it('reads stateDiagram, CRLF and ids in any script', () => {
    expect(found('A --> B: x; y', 'stateDiagram')).toHaveLength(1);
    const crlf = only(
      block('stateDiagram-v2\r\n  A --> B: x; y\r\n', 'stateDiagram-v2'),
      rule,
    );
    expect(crlf[0].message).toContain('reads `; y` as');
    for (const name of SCRIPT_NAMES) {
      expect(found(`${name} --> B: x; y`), name).toHaveLength(1);
    }
    expect(only(block('flowchart LR\n  A --> B; B --> C'), rule)).toEqual([]);
  });
});
