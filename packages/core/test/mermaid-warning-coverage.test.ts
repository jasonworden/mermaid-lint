// How each rule in MERMAID_WARNING_OVERLAPS, and each rule NARROWED below,
// compares with the mermaid 13 warnings mapped to it (#439). Every case in
// the fixture is a diagram mermaid accepts; it records every occurrence of
// the mapped warnings mermaid-lint reports (`mermaid/<CODE>`, one per defect,
// the `related` ones included) with every rule of ours off, and the lines the
// rule reports on mermaid 13 with every rule turned on and `mermaid-warnings`
// off. The table below is derived from the cases, so a mermaid bump or a rule
// change that moves a rule from one column to another fails here.
//
// The last block checks what a user sees under the default rules, where the
// rules mermaid 13 fully covers are off (`offByDefaultOn` in rules.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMermaidBlocks } from '../src/extract.js';
import { lintMarkdown } from '../src/markdown-adapter.js';
import {
  ALL_RULE_IDS,
  type RuleId,
  defaultSeverityOn,
  resolveRules,
} from '../src/rules.js';
import { checkSemantics } from '../src/semantic/index.js';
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

/**
 * Rules that report a defect mermaid 13 warns about on mermaid 12, and on 13
 * report only what mermaid accepts silently (a zero), with the code that
 * covers the rest. Neither code is in MERMAID_WARNING_OVERLAPS, since on 13
 * the rule and the code never report the same defect.
 */
const NARROWED: Readonly<Partial<Record<RuleId, string>>> = {
  'sankey-non-positive-value': 'SANKEY_INVALID_VALUE',
  'venn-non-positive-size': 'VENN_INVALID_SIZE',
};

/** Every rule the fixture has cases for. */
const RULES = [
  ...new Set([
    ...Object.values(MERMAID_WARNING_OVERLAPS),
    ...(Object.keys(NARROWED) as RuleId[]),
  ]),
].sort();

/** The mermaid codes mapped to `rule`. */
const codesOf = (rule: RuleId) =>
  new Set([
    ...Object.entries(MERMAID_WARNING_OVERLAPS)
      .filter(([, mapped]) => mapped === rule)
      .map(([key]) => key.split(' ')[0]),
    ...(NARROWED[rule] === undefined ? [] : [NARROWED[rule]]),
  ]);

/** The body lines `rule` reports on mermaid 12, where no rule is narrowed. */
function oursOn12(c: Case): number[] {
  const [block] = extractMermaidBlocks('a.mmd', c.body);
  return checkSemantics(block, ONLY_OURS, undefined, 12)
    .filter((w) => w.rule === c.rule)
    .map((w) => w.line ?? 0);
}

async function probe(c: Case): Promise<Pick<Case, 'mermaid' | 'ours'>> {
  const codes = codesOf(c.rule);
  const fromMermaid = await lintMarkdown('a.mmd', c.body, {}, ONLY_MERMAID);
  const fromOurs = await lintMarkdown('a.mmd', c.body, {}, ONLY_OURS);
  expect(
    [...fromMermaid, ...fromOurs].filter((d) => d.ruleId === 'mermaid'),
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
 * The NARROWED rules report a zero alone on mermaid 13 and mermaid reports
 * every other value they reported, so they fall in `oursOnly` (a zero),
 * `mermaidOnly` (anything else) and `differentLines` (both in one diagram).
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
  'railroad-duplicate-rule': { mermaidOnly: 1 },
  'requirement-duplicate-name': { oursOnly: 1 },
  'requirement-undefined-reference': { mermaidOnly: 1 },
  'sankey-non-positive-value': {
    mermaidOnly: 14,
    oursOnly: 4,
    differentLines: 2,
  },
  'venn-duplicate-set': {},
  'venn-duplicate-union': { mermaidOnMoreLines: 2 },
  'venn-no-sets': {},
  'venn-non-positive-size': { mermaidOnly: 9, oursOnly: 6 },
  'wardley-undefined-component': { mermaidOnly: 2, mermaidOnMoreLines: 2 },
};

describe('mermaid 13 warnings against the rules they overlap', () => {
  it('has cases for every mapped rule, and only for those', () => {
    expect([...new Set(CASES.map((c) => c.rule))].sort()).toEqual(RULES);
    expect(Object.keys(EXPECTED).sort()).toEqual(RULES);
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

/**
 * The rules `off` by default on mermaid 13: those whose every reported line
 * mermaid also reports, by the table above (no `oursOnly`, `oursOnMoreLines`
 * or `differentLines`), and `frontmatter-must-be-first`, which no code
 * overlaps.
 */
const OFF_ON_13 = RULES.filter((rule) => defaultSeverityOn(rule, 13) === 'off');

describe('mermaid 13 warnings under the default rules', () => {
  const DEFAULTS = resolveRules();
  /** The lines `rule` or one of its codes reports, in report order. */
  async function reported(c: Case) {
    const codes = codesOf(c.rule);
    return (await lintMarkdown('a.mmd', c.body, {}, DEFAULTS)).filter(
      (d) =>
        d.ruleId === c.rule ||
        (d.ruleId.startsWith('mermaid/') &&
          codes.has(d.ruleId.slice('mermaid/'.length))),
    );
  }
  const linesOf = (pairs: [string, number][]) => pairs.map(([, l]) => l);
  /** The distinct lines, in order. */
  const distinct = (lines: number[]) =>
    [...new Set(lines)].sort((a, b) => a - b);
  /** Every line, once per finding, in order. */
  const each = (lines: number[]) => [...lines].sort((a, b) => a - b);

  it('turns off exactly the rules mermaid reports on every line of', () => {
    expect(OFF_ON_13).toEqual([
      'eventmodeling-undefined-frame',
      'railroad-duplicate-rule',
      'requirement-undefined-reference',
      'venn-duplicate-set',
      'venn-duplicate-union',
      'venn-no-sets',
      'wardley-undefined-component',
    ]);
    for (const rule of RULES) {
      const covered = !['oursOnly', 'oursOnMoreLines', 'differentLines'].some(
        (o) => o in EXPECTED[rule],
      );
      // A narrowed rule is covered on the lines it no longer reports only.
      if (NARROWED[rule] !== undefined) continue;
      expect(OFF_ON_13.includes(rule), rule).toBe(
        covered && rule !== 'radar-curve-length-mismatch',
      );
    }
  });

  for (const rule of OFF_ON_13) {
    it(`${rule}: mermaid reports each defect's lines, and no defect twice`, async () => {
      for (const c of CASES.filter((x) => x.rule === rule)) {
        const found = await reported(c);
        // Only mermaid's ids, so the rule never doubles one of them.
        expect(
          found.filter((d) => !d.ruleId.startsWith('mermaid/')),
          c.name,
        ).toEqual([]);
        const lines = found.map((d) => d.line);
        // Every line the rule reports when turned on is reported...
        expect(distinct(lines), c.name).toEqual(
          distinct([...c.ours, ...linesOf(c.mermaid)]),
        );
        // ...once per occurrence mermaid lists: a line twice only where it
        // holds two defects (`->> 08 ->> 09`).
        expect(each(lines), c.name).toEqual(each(linesOf(c.mermaid)));
      }
    });
  }

  it('reports none of those defects with mermaid-warnings off and the rule left at its default', async () => {
    // Documented in docs/mermaid-13.md: turn the rule on to see them.
    const quiet = resolveRules({ rules: { 'mermaid-warnings': 'off' } });
    for (const c of CASES.filter((x) => OFF_ON_13.includes(x.rule))) {
      const codes = codesOf(c.rule);
      const found = (await lintMarkdown('a.mmd', c.body, {}, quiet)).filter(
        (d) =>
          d.ruleId === c.rule || codes.has(d.ruleId.slice('mermaid/'.length)),
      );
      expect(found, c.name).toEqual([]);
    }
  });

  for (const rule of Object.keys(NARROWED) as RuleId[]) {
    it(`${rule}: reports what it and mermaid reported before, and no line twice`, async () => {
      for (const c of CASES.filter((x) => x.rule === rule)) {
        const before = oursOn12(c);
        // Narrowing only takes lines away from the rule.
        expect(
          c.ours.every((line) => before.includes(line)),
          c.name,
        ).toBe(true);
        const found = await reported(c);
        const ours = found.filter((d) => d.ruleId === rule).map((d) => d.line);
        const theirs = found
          .filter((d) => d.ruleId !== rule)
          .map((d) => d.line);
        expect(distinct([...ours, ...theirs]), c.name).toEqual(
          distinct([...before, ...linesOf(c.mermaid)]),
        );
        // No line is reported by both: each finding is its own defect.
        expect(
          ours.filter((line) => theirs.includes(line)),
          c.name,
        ).toEqual([]);
        expect(each(ours), c.name).toEqual(each(c.ours));
        expect(each(theirs), c.name).toEqual(each(linesOf(c.mermaid)));
      }
    });
  }
});
