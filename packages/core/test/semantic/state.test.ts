import { describe, expect, it } from 'vitest';
import { RULE_DEFAULTS } from '../../src/rules.js';
import type { ResolvedRules } from '../../src/rules.js';
import {
  LOOKALIKE_NAMES,
  SCRIPT_NAMES,
  block,
  only,
  ruleLines,
  ruleMessages,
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
