import { describe, expect, it } from 'vitest';
import { type ResolvedRules, RULE_DEFAULTS } from '../../src/rules.js';
import { findEmbeddedDiagrams } from '../../src/semantic/embedded.js';
import { checkSemantics } from '../../src/semantic/index.js';
import { block, only, superlinearGrowth, timeGrowth } from './helpers.js';

/**
 * A flowchart with `depth` blocks nested one in another and a pie with a
 * duplicate slice in the innermost: the duplicate is on line `2 * depth + 3`.
 */
function nested(depth: number, indent = '  '): string {
  const lines = ['flowchart LR'];
  for (let k = 1; k <= depth; k++) {
    lines.push(`${indent.repeat(k)}mermaid b${k} {`);
    if (k < depth) lines.push(`${indent.repeat(k + 1)}flowchart LR`);
  }
  const pie = indent.repeat(depth + 1);
  lines.push(`${pie}pie`, `${pie}  "x" : 1`, `${pie}  "x" : 2`);
  for (let k = depth; k >= 1; k--) lines.push(`${indent.repeat(k)}}`);
  return lines.join('\n');
}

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

  // mermaid 13.0.0 reads a block opened after a `;` in a flowchart (and
  // graph and swimlane-beta), not in a state diagram, which rejects it.
  it('reads a block opened after a `;` in a flowchart', () => {
    const body = [
      'flowchart LR',
      '  A --> B; mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
    ].join('\n');
    expect(only(block(body), 'pie-duplicate-label').map((w) => w.line)).toEqual(
      [5],
    );
    // The host keeps what precedes the `;`, and reads the block as `chart`.
    expect(findEmbeddedDiagrams(body.split('\n'), true)).toMatchObject([
      { id: 'chart', opener: 2, close: 6, hostLine: '  A --> B; chart' },
    ]);
    expect(findEmbeddedDiagrams(body.split('\n'))).toEqual([]);
    // A `;` in a quoted label opens nothing; one after it does.
    expect(findEmbeddedDiagrams(['  A["x; mermaid c {', '  }'], true)).toEqual(
      [],
    );
    expect(
      findEmbeddedDiagrams(['  A["x; mermaid c {"]; mermaid d {', '  }'], true),
    ).toMatchObject([{ id: 'd', hostLine: '  A["x; mermaid c {"]; d' }]);
  });

  it('reads a long line of `;` in linear time', () => {
    const line = `  A${';'.repeat(50_000)} {`;
    const started = performance.now();
    expect(findEmbeddedDiagrams([line, '  }'], true)).toEqual([]);
    only(block(`flowchart LR\n${line}\n  }`), 'pie-duplicate-label');
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("puts an inner diagram's findings among the host's, in line order", () => {
    const body = `${pieInFlowchart}\n  A --> A`;
    expect(
      checkSemantics(block(body), rulesWith({ 'no-self-loop': 'warn' })).map(
        (w) => [w.line, w.rule],
      ),
    ).toEqual([
      [6, 'pie-duplicate-label'],
      [8, 'no-self-loop'],
    ]);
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

  it('skips a fold whose shape data runs over several lines', () => {
    const body = `${pieInFlowchart}\n  chart@{\n    shape: rect,\n    view: collapsed\n  }`;
    expect(only(block(body), 'pie-duplicate-label')).toEqual([]);
    // A `}` on the closing line ends that data; a fold after it is read too.
    const two = [
      pieInFlowchart,
      '  mermaid other {',
      '    pie',
      '      "y" : 1',
      '      "y" : 2',
      '  }',
      '  chart@{',
      '    view: collapsed',
      '  } --> other@{ view: collapsed }',
    ].join('\n');
    expect(only(block(two), 'pie-duplicate-label')).toEqual([]);
  });

  it('reads no shape data from a `@{` inside a quoted label', () => {
    // The label's `@{` has no `}` on its line; read as shape data, it would
    // run on to the fold's `}` and hide the fold.
    const body = [
      'flowchart LR',
      '  A["mail@{x"] --> B',
      ...pieInFlowchart.split('\n').slice(1),
      '  chart@{ view: collapsed }',
    ].join('\n');
    expect(only(block(body), 'pie-duplicate-label')).toEqual([]);
  });

  it('reads a folded node id as mermaid does: whole, past a link', () => {
    const blocks = (id: string) =>
      [
        'flowchart LR',
        `  mermaid ${id} {`,
        '    pie',
        '      "x" : 1',
        '      "x" : 2',
        '  }',
        '  mermaid chart {',
        '    pie',
        '      "y" : 1',
        '      "y" : 2',
        '  }',
      ].join('\n');
    // `my-chart` is one id: folding it leaves `chart` checked.
    expect(
      only(
        block(`${blocks('my-chart')}\n  my-chart@{ view: collapsed }`),
        'pie-duplicate-label',
      ).map((w) => w.line),
    ).toEqual([10]);
    // A link before the id is not part of it.
    for (const edge of [
      'A---',
      'A-->',
      'A-.-',
      'A-.->',
      'A===',
      'A==>',
      'A --> ',
    ]) {
      expect(
        only(
          block(`${blocks('x')}\n  ${edge}chart@{ view: collapsed }`),
          'pie-duplicate-label',
        ).map((w) => w.line),
        edge,
      ).toEqual([5]);
    }
  });

  it("checks a block at mermaid's deepest level, 4, and none below it", () => {
    expect(
      only(block(nested(4)), 'pie-duplicate-label').map((w) => w.line),
    ).toEqual([11]);
    // mermaid rejects a fifth level (`EMBED_DEPTH`), so it gets no finding.
    expect(checkSemantics(block(nested(5)), RULE_DEFAULTS)).toEqual([]);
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

  // mermaid 13.0.0 reads a directive split over lines, and warns
  // EMBED_CONFIG_IGNORED for it as for a one-line directive.
  it('reads an init directive split over lines, at its first line', () => {
    for (const directive of [
      '%%{init: {\n  "theme": "dark"\n}}%%',
      '%%{\n  init: {"theme": "dark", "pie": {"textPosition": 0.5}}\n}%%',
    ]) {
      const warnings = only(
        host(`${directive}\npie\n  "x" : 1`),
        'embedded-config-ignored',
      );
      expect(
        warnings.map((w) => [w.line, w.message.includes('"theme"')]),
        directive,
      ).toEqual([[4, true]]);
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

  it('does not run outside an embedded diagram', () => {
    expect(
      only(
        block('%%{init: {"theme": "dark"}}%%\npie\n  "x" : 1', 'pie'),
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
  // Without the depth cap, each of many nested levels would rescan the
  // levels inside it: quadratic. This asserts how the time grows with the
  // depth, not the time: a CI runner once took 1,650 ms against a 1,500 ms
  // limit for 6,000 levels, on code that had not changed.
  it('reads many nested blocks in linear time', {
    timeout: 60_000,
  }, () => {
    const growth = timeGrowth(
      (depth) => block(nested(depth, '')),
      (b) => checkSemantics(b, RULE_DEFAULTS),
      200,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
  });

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
