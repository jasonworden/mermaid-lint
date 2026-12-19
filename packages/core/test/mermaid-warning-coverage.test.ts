// How each rule in MERMAID_WARNING_OVERLAPS compares with the mermaid 13
// warnings mapped to it (#439). Every case in the fixture is a diagram mermaid
// accepts; it records every occurrence of the mapped warnings mermaid-lint
// reports (`mermaid/<CODE>`, one per defect, the `related` ones included) with
// every rule of ours off, and the lines the rule reports with
// `mermaid-warnings` off. The table below is derived from the cases, so a
// mermaid bump or a rule change that moves a rule from one column to another
// fails here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import { ALL_RULE_IDS, type RuleId, resolveRules } from '../src/rules.js';
import { MERMAID_WARNING_OVERLAPS } from '../src/validate13.js';

interface Case {
  rule: RuleId;
  name: string;
  body: string;
  /** Each occurrence of a mapped warning reported: code and body line. */
  mermaid: [code: string, line: number][];
  /** The body lines the rule reports. */
  ours: number[];
}

const CASES: Case[] = JSON.parse(
  readFileSync(
    join(import.meta.dirname, 'fixtures', 'mermaid-warning-coverage.json'),
    'utf8',
  ),
);

const only = (keep: (id: RuleId) => boolean) =>
  resolveRules({
    rules: Object.fromEntries(
      ALL_RULE_IDS.map((id) => [id, keep(id) ? 'warn' : 'off']),
    ),
  });
const ONLY_MERMAID = only((id) => id === 'mermaid-warnings');
const ONLY_OURS = only((id) => id !== 'mermaid-warnings');
const ALL_ON = only(() => true);

/** The mermaid codes mapped to `rule`. */
const codesOf = (rule: RuleId) =>
  new Set(
    Object.entries(MERMAID_WARNING_OVERLAPS)
      .filter(([, mapped]) => mapped === rule)
      .map(([key]) => key.split(' ')[0]),
  );

async function probe(c: Case): Promise<Pick<Case, 'mermaid' | 'ours'>> {
  const codes = codesOf(c.rule);
  const fromMermaid = await lintMarkdown('a.mmd', c.body, {}, ONLY_MERMAID);
  const fromOurs = await lintMarkdown('a.mmd', c.body, {}, ONLY_OURS);
  expect(
    [...fromMermaid, ...fromOurs].filter((d) => d.severity === 'error'),
    'mermaid accepts the diagram',
  ).toEqual([]);
  return {
    mermaid: fromMermaid
      .filter((d) => d.ruleId.startsWith('mermaid/'))
      .map((d): [string, number] => [d.ruleId.slice('mermaid/'.length), d.line])
      .filter(([code]) => codes.has(code)),
    ours: fromOurs.filter((d) => d.ruleId === c.rule).map((d) => d.line),
  };
}

/** Where a case falls: which side reports, and on which lines. */
type Outcome =
  | 'sameLines'
  | 'mermaidOnly'
  | 'oursOnly'
  | 'oursOnMoreLines'
  | 'mermaidOnMoreLines'
  | 'differentLines';

function outcome(c: Pick<Case, 'mermaid' | 'ours'>): Outcome {
  const mermaid = [...new Set(c.mermaid.map(([, line]) => line))].sort();
  const ours = [...new Set(c.ours)].sort();
  if (mermaid.join() === ours.join()) return 'sameLines';
  if (ours.length === 0) return 'mermaidOnly';
  if (mermaid.length === 0) return 'oursOnly';
  if (mermaid.every((line) => ours.includes(line))) return 'oursOnMoreLines';
  if (ours.every((line) => mermaid.includes(line))) {
    return 'mermaidOnMoreLines';
  }
  return 'differentLines';
}

/**
 * Per rule, how many cases fall in each outcome other than `sameLines`.
 *
 * - `mermaidOnly`: mermaid warns and the rule is silent.
 * - `oursOnly`: the rule reports and mermaid does not warn.
 * - `oursOnMoreLines`: both report, and the rule also flags a line mermaid
 *   accepts (a sankey value of 0, which mermaid draws).
 * - `mermaidOnMoreLines`: both report, and mermaid also warns about a line
 *   the rule does not flag: a sankey value that is not a number, a wardley
 *   link from a component to itself, or a repeated `set` counted under the
 *   union rule because `VENN_DUPLICATE` maps to both venn rules.
 * - `differentLines`: both report, each on a line the other does not: two
 *   defects, each reported once (sankey `0` and `abc` in one diagram).
 *
 * Since each occurrence is its own finding, a defect the rule reports is
 * never reported twice: every line in a `mermaid...` outcome is one the rule
 * does not report.
 */
const EXPECTED: Record<string, Partial<Record<Outcome, number>>> = {
  'eventmodeling-invalid-flow': { oursOnly: 1 },
  'eventmodeling-undefined-frame': { mermaidOnly: 3 },
  'gitgraph-duplicate-commit-id': { mermaidOnly: 1, oursOnly: 1 },
  'pie-duplicate-label': { mermaidOnly: 3, oursOnly: 1 },
  'radar-curve-length-mismatch': { mermaidOnly: 5, oursOnMoreLines: 2 },
  'railroad-duplicate-rule': { mermaidOnly: 3 },
  'requirement-duplicate-name': { oursOnly: 1 },
  'requirement-undefined-reference': { mermaidOnly: 1 },
  'sankey-non-positive-value': {
    mermaidOnly: 5,
    oursOnly: 4,
    oursOnMoreLines: 1,
    mermaidOnMoreLines: 3,
    differentLines: 1,
  },
  'venn-duplicate-set': {},
  'venn-duplicate-union': { mermaidOnMoreLines: 2 },
  'venn-no-sets': {},
  'venn-non-positive-size': { mermaidOnly: 2, oursOnly: 6 },
  'wardley-undefined-component': { mermaidOnly: 2, mermaidOnMoreLines: 2 },
};

describe('mermaid 13 warnings against the rules they overlap', () => {
  it('has cases for every mapped rule, and only for those', () => {
    expect([...new Set(CASES.map((c) => c.rule))].sort()).toEqual(
      [...new Set(Object.values(MERMAID_WARNING_OVERLAPS))].sort(),
    );
    expect(Object.keys(EXPECTED).sort()).toEqual(
      [...new Set(Object.values(MERMAID_WARNING_OVERLAPS))].sort(),
    );
  });

  for (const rule of Object.keys(EXPECTED) as RuleId[]) {
    describe(rule, () => {
      const cases = CASES.filter((c) => c.rule === rule);
      for (const c of cases) {
        it(c.name, async () => {
          expect(await probe(c)).toEqual({ mermaid: c.mermaid, ours: c.ours });
        });
      }
      it('reports no line twice with both on', async () => {
        const codes = codesOf(rule);
        for (const c of cases) {
          const found = await lintMarkdown('a.mmd', c.body, {}, ALL_ON);
          const ours = found
            .filter((d) => d.ruleId === rule)
            .map((d) => d.line);
          const twice = found.filter(
            (d) =>
              d.ruleId.startsWith('mermaid/') &&
              codes.has(d.ruleId.slice('mermaid/'.length)) &&
              ours.includes(d.line),
          );
          expect(twice, c.name).toEqual([]);
        }
      });
      it('falls where the table says', () => {
        const counts: Partial<Record<Outcome, number>> = {};
        for (const c of cases) {
          const o = outcome(c);
          if (o !== 'sameLines') counts[o] = (counts[o] ?? 0) + 1;
        }
        expect(counts).toEqual(EXPECTED[rule]);
      });
    });
  }
});
