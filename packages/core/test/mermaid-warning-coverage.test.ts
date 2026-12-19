// How each rule in MERMAID_WARNING_OVERLAPS compares with the mermaid 13
// warnings mapped to it (#439). Every case in the fixture is a diagram mermaid
// accepts; it records the lines of the mapped warnings mermaid returns with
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
  /** The mapped warnings mermaid returns: code and body line. */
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
      .map((d): [string, number] => [
        d.message.match(/\(([A-Z0-9_]+)\)$/)?.[1] ?? '',
        d.line,
      ])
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
  | 'differentLines';

function outcome(c: Pick<Case, 'mermaid' | 'ours'>): Outcome {
  const mermaid = [...new Set(c.mermaid.map(([, line]) => line))].sort();
  const ours = [...new Set(c.ours)].sort();
  if (mermaid.join() === ours.join()) return 'sameLines';
  if (ours.length === 0) return 'mermaidOnly';
  if (mermaid.length === 0) return 'oursOnly';
  return mermaid.every((line) => ours.includes(line))
    ? 'oursOnMoreLines'
    : 'differentLines';
}

/**
 * Per rule, how many cases fall in each outcome other than `sameLines`.
 *
 * - `mermaidOnly`: mermaid warns and the rule is silent.
 * - `oursOnly`: the rule reports and mermaid does not warn.
 * - `oursOnMoreLines`: mermaid raises one warning for several defects (the
 *   others are in its `related` ranges, which are not reported yet) and the
 *   rule reports each on its own line.
 * - `differentLines`: both report, and mermaid's line is not one of the
 *   rule's, so the warning is not dropped and the defect is reported twice.
 */
const EXPECTED: Record<string, Partial<Record<Outcome, number>>> = {
  'eventmodeling-invalid-flow': { oursOnly: 1, oursOnMoreLines: 2 },
  'eventmodeling-undefined-frame': { mermaidOnly: 3, oursOnMoreLines: 2 },
  'gitgraph-duplicate-commit-id': { mermaidOnly: 1, oursOnly: 1 },
  'pie-duplicate-label': { mermaidOnly: 3, oursOnly: 1 },
  'radar-curve-length-mismatch': { mermaidOnly: 5, oursOnMoreLines: 2 },
  'railroad-duplicate-rule': { mermaidOnly: 3 },
  'requirement-duplicate-name': { oursOnly: 1, oursOnMoreLines: 3 },
  'requirement-undefined-reference': { mermaidOnly: 1, oursOnMoreLines: 2 },
  'sankey-non-positive-value': {
    mermaidOnly: 5,
    oursOnly: 4,
    oursOnMoreLines: 3,
    differentLines: 3,
  },
  'venn-duplicate-set': { oursOnMoreLines: 2 },
  'venn-duplicate-union': { oursOnMoreLines: 2, differentLines: 1 },
  'venn-no-sets': {},
  'venn-non-positive-size': { mermaidOnly: 2, oursOnly: 6, oursOnMoreLines: 3 },
  'wardley-undefined-component': { mermaidOnly: 2, oursOnMoreLines: 10 },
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
