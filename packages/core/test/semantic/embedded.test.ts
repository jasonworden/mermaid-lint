import { describe, expect, it } from 'vitest';
import { RULE_DEFAULTS, type ResolvedRules } from '../../src/rules.js';
import { findEmbeddedDiagrams } from '../../src/semantic/embedded.js';
import { checkSemantics } from '../../src/semantic/index.js';
import { block, only, only12 } from './helpers.js';

const rulesWith = (on: Record<string, 'warn' | 'error'>): ResolvedRules => ({
  ...RULE_DEFAULTS,
  ...on,
});

// mermaid 13 draws a `mermaid <id> { ... }` block of a flowchart or state
// diagram as the node `<id>`, with a whole diagram of its own inside
// (mermaid-behavior.test.ts pins what it draws). The semantic pass reads the
// host without the inner lines and each inner diagram as its own type.
describe('embedded diagrams in the semantic pass', () => {
  const pieInFlowchart = [
    'flowchart LR',
    '  A --> chart',
    '  mermaid chart {',
    '    pie',
    '      "x" : 1',
    '      "x" : 2',
    '  }',
  ].join('\n');

  it("runs an inner diagram's own rules, on the host's lines", () => {
    const [warning, ...rest] = only(
      block(pieInFlowchart),
      'pie-duplicate-label',
    );
    expect(rest).toEqual([]);
    expect(warning.line).toBe(6);
    expect(warning.message).toContain('first on line 5');
  });

  it('runs them in a state diagram and in a block nested in another', () => {
    const inState = [
      'stateDiagram-v2',
      '  [*] --> chart',
      '  mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
    ].join('\n');
    expect(
      only(block(inState, 'stateDiagram-v2'), 'pie-duplicate-label').map(
        (w) => w.line,
      ),
    ).toEqual([6]);
    const nested = [
      'flowchart LR',
      '  mermaid outer {',
      '    flowchart TB',
      '      mermaid chart {',
      '        pie',
      '          "x" : 1',
      '          "x" : 2',
      '      }',
      '  }',
    ].join('\n');
    const [warning] = only(block(nested), 'pie-duplicate-label');
    expect(warning.line).toBe(7);
    expect(warning.message).toContain('first on line 6');
  });

  it("keeps an inner diagram's ids apart from the host's", () => {
    const body = [
      'flowchart LR',
      '  A[Host] --> blk',
      '  mermaid blk {',
      '    flowchart LR',
      '      A[Inner] --> B',
      '  }',
    ].join('\n');
    expect(only(block(body), 'duplicate-ids')).toEqual([]);
    expect(only(block(body), 'no-duplicate-node-declarations')).toEqual([]);
  });

  it('still finds a defect inside one inner flowchart', () => {
    const body = [
      'flowchart LR',
      '  mermaid blk {',
      '    flowchart LR',
      '      A[One] --> B',
      '      A[Two] --> C',
      '  }',
    ].join('\n');
    expect(only(block(body), 'duplicate-ids').map((w) => w.line)).toEqual([5]);
  });

  it('reads the block as the node it is drawn as, not as its inner lines', () => {
    // Before, the host's rules read `mermaid c {` and the pie's rows as
    // flowchart lines.
    const body =
      'flowchart LR\n  A --> c\n  mermaid c {\n    flowchart LR\n      x[X]\n  }';
    const rules = rulesWith({ 'no-orphan-nodes': 'warn' });
    expect(
      only(block(body), 'no-orphan-nodes', rules).map((w) => w.line),
    ).toEqual([5]);
  });

  it('honors a directive written inside the block', () => {
    const body = [
      'flowchart LR',
      '  mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      %% mermaid-lint-disable-next-line pie-duplicate-label: on purpose',
      '      "x" : 2',
      '  }',
    ].join('\n');
    expect(only(block(body), 'pie-duplicate-label')).toEqual([]);
  });

  it('skips a folded block, whose inner diagram mermaid never parses', () => {
    for (const fold of [
      '  chart@{ view: collapsed }',
      '  A --> chart@{ "view": "collapsed" }',
      '  chart@{ shape: rect, view: collapsed }',
    ]) {
      expect(
        only(block(`${pieInFlowchart}\n${fold}`), 'pie-duplicate-label'),
        fold,
      ).toEqual([]);
    }
    expect(
      only(
        block(`${pieInFlowchart}\n  chart@{ view: expanded }`),
        'pie-duplicate-label',
      ),
    ).toHaveLength(1);
  });

  it('leaves out `%%` comment lines when finding the close, as mermaid does', () => {
    const body = [
      'flowchart LR',
      '  mermaid chart {',
      '    pie',
      '      %% open question {',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
      '  A[One] --> B',
      '  A[Two] --> C',
    ].join('\n');
    expect(only(block(body), 'pie-duplicate-label').map((w) => w.line)).toEqual(
      [6],
    );
    expect(only(block(body), 'duplicate-ids').map((w) => w.line)).toEqual([9]);
  });

  it('stops at an unclosed block, as mermaid does', () => {
    const found = findEmbeddedDiagrams([
      'flowchart LR',
      '  mermaid a {',
      '    pie',
      '  }',
      '  mermaid b {',
      '    pie',
      '  mermaid c {',
      '    pie',
      '  }',
    ]);
    // `mermaid c {` ends in `{`, so it nests inside b, which never closes.
    expect(found.map((e) => e.id)).toEqual(['a']);
    expect(found[0].close).toBe(4);
    expect(findEmbeddedDiagrams(['  mermaid a {', '    pie'])).toEqual([]);
  });

  it('leaves the accessible title to the host', () => {
    const body = 'flowchart LR\n  mermaid chart {\n    pie\n      "x" : 1\n  }';
    const rules = rulesWith({ 'require-acc-title': 'warn' });
    expect(
      only(block(body), 'require-acc-title', rules).map((w) => w.line),
    ).toEqual([1]);
  });

  it('leaves a host that is not a flowchart or state diagram alone', () => {
    const body = 'mindmap\n  root\n    mermaid a {\n      pie\n    }';
    expect(
      checkSemantics(block(body, 'mindmap'), RULE_DEFAULTS).map((w) => w.rule),
    ).not.toContain('pie-no-data');
  });
});

describe('embedded-config-ignored rule', () => {
  const host = (inner: string) =>
    block(
      `flowchart LR\n  A --> blk\n  mermaid blk {\n${inner
        .split('\n')
        .map((l) => (l === '' ? '' : `    ${l}`))
        .join('\n')}\n  }`,
    );

  it('flags each key of the inner frontmatter config that is not a section', () => {
    const b = host(
      '---\nconfig:\n  theme: dark\n  pie:\n    textPosition: 0.6\n  look: handDrawn\n---\npie\n  "x" : 1',
    );
    const warnings = only(b, 'embedded-config-ignored');
    expect(warnings.map((w) => w.line)).toEqual([6, 9]);
    expect(warnings[0].message).toContain('"theme"');
    expect(warnings[1].message).toContain('"look"');
    expect(warnings[0].severity).toBe('warn');
  });

  it('reads flow-style config and an init directive', () => {
    expect(
      only(
        host(
          '---\nconfig: { theme: dark, pie: { textPosition: 0.6 } }\n---\npie\n  "x" : 1',
        ),
        'embedded-config-ignored',
      ).map((w) => [w.line, w.message.includes('"theme"')]),
    ).toEqual([[5, true]]);
    for (const directive of [
      `%%{init: {"theme": "dark", "pie": {"textPosition": 0.6}}}%%`,
      `%%{initialize: { 'look': 'handDrawn' }}%%`,
    ]) {
      const warnings = only(
        host(`${directive}\npie\n  "x" : 1`),
        'embedded-config-ignored',
      );
      expect(
        warnings.map((w) => w.line),
        directive,
      ).toEqual([4]);
    }
  });

  it('stays quiet for sections, a title and the host config', () => {
    for (const b of [
      host(
        '---\ntitle: Share\nconfig:\n  pie:\n    textPosition: 0.6\n---\npie\n  "x" : 1',
      ),
      host('%%{init: {"pie": {"textPosition": 0.6}}}%%\npie\n  "x" : 1'),
      block(
        '---\nconfig:\n  theme: dark\n---\nflowchart LR\n  A --> blk\n  mermaid blk {\n    pie\n      "x" : 1\n  }',
      ),
    ]) {
      expect(only(b, 'embedded-config-ignored'), b.body).toEqual([]);
    }
  });

  it('does not run outside an embedded diagram, nor on mermaid 12', () => {
    expect(
      only(
        block('%%{init: {"theme": "dark"}}%%\npie\n  "x" : 1', 'pie'),
        'embedded-config-ignored',
      ),
    ).toEqual([]);
    expect(
      only12(
        host('%%{init: {"theme": "dark"}}%%\npie\n  "x" : 1'),
        'embedded-config-ignored',
      ),
    ).toEqual([]);
  });
});

// Each scanner parses a line by hand, in linear time: a regex with
// overlapping quantifiers would take seconds on these lines (CodeQL's
// polynomial-backtracking check flags that shape).
describe('the embedded scanners on long adversarial lines', () => {
  const spaces = ' '.repeat(50_000);
  const fast = (run: () => unknown) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(1500);
  };

  it('finds no opener in a long line that is not one, quickly', () => {
    for (const line of [
      `mermaid ${spaces}`,
      `mermaid ${spaces}x`,
      `${spaces}{`,
    ]) {
      fast(() => expect(findEmbeddedDiagrams([line, '}'])).toEqual([]));
    }
  });

  // In the dimension that was superlinear: many unclosed openers (each
  // scanned to the end: 8,000 took 1.8 s) and a long flow-style config
  // (re-split on every line). Linear, both take milliseconds.
  it('reads many unclosed openers in linear time', () => {
    const lines = Array.from({ length: 64_000 }, () => '  mermaid a {');
    fast(() => expect(findEmbeddedDiagrams(lines)).toEqual([]));
  });

  it('reads a long flow-style config in linear time', () => {
    const config = Array.from(
      { length: 40_000 },
      (_, i) => `      k${i}: {`,
    ).join('\n');
    const b = block(
      `flowchart LR\n  mermaid blk {\n    ---\n    config: {\n${config}\n    ---\n    pie\n      "x" : 1\n  }`,
    );
    fast(() => only(b, 'embedded-config-ignored'));
  });

  it('reads a long config, key and directive line quickly', () => {
    for (const inner of [
      `---\nconfig${spaces}x\n---\npie\n  "x" : 1`,
      `---\nconfig:\n  a${spaces}b\n  "a${spaces}\n---\npie\n  "x" : 1`,
      `%%{init${spaces}x}%%\n%%{init: {${spaces}x}%%\npie\n  "x" : 1`,
    ]) {
      const b = block(
        `flowchart LR\n  mermaid blk {\n${inner
          .split('\n')
          .map((l) => `    ${l}`)
          .join('\n')}\n  }`,
      );
      fast(() => expect(only(b, 'embedded-config-ignored')).toEqual([]));
    }
  });
});
