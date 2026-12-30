import { describe, expect, it } from 'vitest';
import type { RuleId } from '../../src/rules.js';
import { checkSemantics } from '../../src/semantic/index.js';
import { alone, block, superlinearGrowth, timeGrowth } from './helpers.js';

/**
 * One long line that a rule's pattern once took quadratic time or worse on:
 * `start`, a run of `run`, then `end`. Most end in a character that keeps the
 * pattern from matching, since a failed match is what makes it try again from
 * every place in the run. A lone `\r` does that too, because `.` stops there.
 */
interface SlowLine {
  rules: RuleId[];
  type: string;
  /** The lines above, when the slow line needs more than the header. */
  above?: string;
  start: string;
  run: string;
  /** Closes each `run`: the line then holds half as many, each one closed. */
  close?: string;
  end: string;
}

const EDGE_RULES: RuleId[] = [
  'no-duplicate-edges',
  'no-self-loop',
  'no-orphan-nodes',
];
const NODE_RULES: RuleId[] = [
  'duplicate-ids',
  'no-duplicate-node-declarations',
  'no-empty-labels',
  'no-orphan-nodes',
];
const MINDMAP_RULES: RuleId[] = [
  'mindmap-duplicate-sibling',
  'mindmap-no-nodes',
  'mindmap-deep-nesting',
];
const RADAR_RULES: RuleId[] = [
  'radar-no-curves',
  'radar-curve-length-mismatch',
  'radar-duplicate-axis',
  'radar-min-above-max',
];
const REQUIREMENT_RULES: RuleId[] = [
  'requirement-duplicate-name',
  'requirement-duplicate-id',
];
const TREEVIEW_RULES: RuleId[] = [
  'treeview-duplicate-sibling',
  'treeview-no-nodes',
];
const WARDLEY_RULES: RuleId[] = [
  'wardley-orphan-component',
  'wardley-no-components',
  'wardley-duplicate-component',
  'wardley-mixed-coordinate-scale',
];
const XYCHART_RULES: RuleId[] = [
  'xychart-missing-x-axis',
  'xychart-missing-y-axis',
  'xychart-series-length-mismatch',
];

const flowchart = { type: 'flowchart', above: 'flowchart LR' };

const SLOW_LINES: SlowLine[] = [
  // Brackets that never close, for the edges and for the declarations.
  ...['[', '(', '{', '([', '{{'].map((run) => ({
    ...flowchart,
    rules: EDGE_RULES,
    start: 'A --> ',
    run,
    end: '!',
  })),
  // Brackets nested in brackets.
  {
    ...flowchart,
    rules: EDGE_RULES,
    start: 'A --> ',
    run: '({',
    close: '})',
    end: '',
  },
  ...['a[', 'a(', 'a{', 'a([b)', 'a-', '-a'].map((run) => ({
    ...flowchart,
    rules: NODE_RULES,
    start: '',
    run,
    end: '!',
  })),
  // Links with inline text that no link closes, and a link's long text.
  ...['-- a ', '-.a', '-. a ', '== a '].map((run) => ({
    ...flowchart,
    rules: EDGE_RULES,
    start: 'A ',
    run,
    end: '!',
  })),
  ...['--', '-.', '=='].map((open) => ({
    ...flowchart,
    rules: EDGE_RULES,
    start: `A ${open} a`,
    run: ' ',
    end: `b ${open === '-.' ? '.->' : `${open}>`} B`,
  })),
  {
    rules: ['agentflow-node-shares-flow-id'],
    type: 'agentflow',
    above: 'agentflow\nflow a',
    start: '',
    run: 'a@{',
    end: '!',
  },
  {
    rules: ['node-in-two-containers'],
    type: 'flowchart',
    above: 'flowchart LR\nsubgraph S\na',
    start: '',
    run: 'a@{',
    end: '!',
  },
  {
    rules: ['low-contrast-style'],
    type: 'flowchart',
    start: 'style A fill:#fff',
    run: ';',
    end: '!',
  },
  {
    rules: ['low-contrast-style'],
    type: 'flowchart',
    start: 'style A',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: ['er-standalone-entity'],
    type: 'erDiagram',
    start: 'A',
    run: ' ',
    end: '!',
  },
  {
    rules: ['er-standalone-entity'],
    type: 'erDiagram',
    start: 'A',
    run: ' to',
    end: '!',
  },
  {
    rules: ['no-duplicate-methods'],
    type: 'classDiagram',
    start: 'A:',
    run: 'a',
    end: '!',
  },
  {
    rules: ['no-duplicate-methods'],
    type: 'classDiagram',
    start: 'A:',
    run: 'a(',
    end: '!',
  },
  {
    rules: ['trailing-comment-drawn'],
    type: 'classDiagram',
    start: 'A',
    run: '--',
    end: '\r! %% c',
  },
  {
    rules: ['no-activate-without-deactivate', 'prefer-explicit-participants'],
    type: 'sequenceDiagram',
    start: 'A->>',
    run: ' ',
    end: '!',
  },
  {
    rules: ['state-semicolon'],
    type: 'stateDiagram-v2',
    start: 'A --> B: x',
    run: '; ',
    end: '!',
  },
  {
    rules: ['state-semicolon'],
    type: 'stateDiagram-v2',
    start: 'A',
    run: ' ',
    end: ';',
  },
  {
    rules: ['sequence-link-label-cut'],
    type: 'sequenceDiagram',
    start: 'link A:',
    run: ' ',
    end: '\r!',
  },
  {
    rules: ['direction-text-drops-line'],
    type: 'stateDiagram-v2',
    start: 'state',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: ['direction-text-drops-line'],
    type: 'stateDiagram-v2',
    start: 'state a',
    run: '{%%',
    end: '\r!',
  },
  {
    rules: ['direction-text-drops-line'],
    type: 'erDiagram',
    start: 'a ',
    run: '%%',
    end: '\r!',
  },
  {
    rules: ['block-duplicate-block', 'block-stray-node'],
    type: 'block-beta',
    start: 'a ',
    run: '%%',
    end: '\r!',
  },
  {
    rules: ['gantt-empty-section'],
    type: 'gantt',
    start: 'section a',
    run: ' ',
    end: '!',
  },
  {
    rules: ['gantt-ignored-exclude'],
    type: 'gantt',
    start: 'excludes',
    run: ' ',
    end: '\r!',
  },
  {
    rules: ['gantt-ignored-exclude'],
    type: 'gantt',
    start: 'excludes ',
    run: '%',
    end: '\r!',
  },
  {
    rules: ['gantt-undefined-dependency'],
    type: 'gantt',
    start: 'a: after',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: ['journey-empty-section'],
    type: 'journey',
    start: 'section a',
    run: ' ',
    end: '!',
  },
  {
    rules: ['journey-empty-section'],
    type: 'journey',
    above: 'journey\nsection s',
    start: 'a:1:',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: ['journey-empty-section'],
    type: 'journey',
    above: 'journey\nsection s',
    start: 'a',
    run: ':1',
    end: ':\r!\r!',
  },
  {
    rules: ['timeline-empty-section', 'timeline-no-entries'],
    type: 'timeline',
    start: 'section a',
    run: ' ',
    end: '!',
  },
  {
    rules: MINDMAP_RULES,
    type: 'mindmap',
    start: 'A',
    run: ' ',
    end: '!',
  },
  {
    rules: RADAR_RULES,
    type: 'radar-beta',
    start: 'curve a{b',
    run: ' ',
    end: '!}',
  },
  {
    rules: RADAR_RULES,
    type: 'radar-beta',
    start: 'axis',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: REQUIREMENT_RULES,
    type: 'requirementDiagram',
    start: 'requirement r',
    run: ' ',
    end: '!',
  },
  {
    rules: REQUIREMENT_RULES,
    type: 'requirementDiagram',
    start: 'requirement r',
    run: ' ',
    end: '! {',
  },
  {
    rules: REQUIREMENT_RULES,
    type: 'requirementDiagram',
    above: 'requirementDiagram\nrequirement r {',
    start: 'id: a',
    run: ' ',
    end: '!',
  },
  {
    rules: TREEVIEW_RULES,
    type: 'treeView-beta',
    start: 'a',
    run: ' ',
    end: '!',
  },
  ...['component a', 'pipeline a', 'anchor a', 'evolve a', 'note a'].map(
    (start) => ({
      rules: WARDLEY_RULES,
      type: 'wardley-beta',
      start,
      run: ' ',
      end: '!',
    }),
  ),
  {
    rules: WARDLEY_RULES,
    type: 'wardley-beta',
    above: 'wardley-beta\npipeline a {',
    start: 'component a',
    run: ' ',
    end: '!',
  },
  {
    rules: ['state-duplicate-transition', 'state-self-transition'],
    type: 'stateDiagram-v2',
    start: 'A --> B',
    run: ' ',
    end: '!',
  },
  {
    rules: ['state-duplicate-transition', 'state-self-transition'],
    type: 'stateDiagram-v2',
    start: 'A --> B:',
    run: ' ',
    end: '!\r!',
  },
  {
    rules: ['eventmodeling-invalid-flow'],
    type: 'eventmodeling',
    start: '',
    run: '/*',
    end: '!',
  },
  {
    rules: [
      'zenuml-late-alias',
      'zenuml-empty-group',
      'zenuml-redeclared-participant',
      'zenuml-participant-in-two-groups',
    ],
    type: 'zenuml',
    start: '',
    run: '>',
    end: '!',
  },
  {
    rules: ['blank-text-takes-line', 'direction-text-drops-line'],
    type: 'stateDiagram-v2',
    start: 'note left of',
    run: ' ',
    end: 'A: b',
  },
  {
    rules: XYCHART_RULES,
    type: 'xychart-beta',
    start: 'x-axis a',
    run: ' ',
    end: '!',
  },
];

describe('rules stay linear on one long line', () => {
  const cases = SLOW_LINES.flatMap(({ rules, ...line }) =>
    rules.map((rule) => ({ rule, ...line })),
  );
  it.each(cases)('$rule: $start + a run of $run + $end', (slow) => {
    const growth = timeGrowth(
      (n) => {
        const { start, run, close = '', end } = slow;
        const runs = n / (run + close).length;
        const line = start + run.repeat(runs) + close.repeat(runs) + end;
        // Several, so that a run takes long enough to time.
        const lines = Array<string>(8).fill(line).join('\n');
        return block(`${slow.above ?? slow.type}\n${lines}`, slow.type);
      },
      (b) => checkSemantics(b, alone(slow.rule)),
      2_000,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
  });
});
