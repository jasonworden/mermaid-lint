// How each rule in MERMAID_WARNING_OVERLAPS, and each rule NARROWED below,
// compares with the mermaid 13 warnings mapped to it (#439). Every case in
// the fixture is a diagram mermaid accepts; it records every occurrence of
// the mapped warnings mermaid-lint reports (`mermaid/<CODE>`, one per defect,
// the `related` ones included) with every rule of ours off, and the lines the
// rule reports with every rule turned on and `mermaid-warnings` off. The
// table below is derived from the cases, so a mermaid bump or a rule change
// that moves a rule from one column to another fails here.
//
// Seven rules were removed in 0.84.0 because mermaid's warning covers every
// line they reported (`REMOVED_RULES` in rules.ts). Their cases stay in the
// fixture, with `ours` as the lines the rule reported before it went: the
// last block holds mermaid's warnings to them, so the reason each rule was
// removed for stays true on every mermaid bump.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import { MERMAID_WARNING_OVERLAPS } from '../src/mermaid-backend.js';
import {
  ALL_RULE_IDS,
  REMOVED_RULES,
  type RuleId,
  isRuleId,
  resolveRules,
} from '../src/rules.js';

interface Case {
  /** A rule, or one removed because mermaid reports its defect. */
  rule: string;
  name: string;
  body: string;
  /** Each occurrence of a mapped warning reported: code and body line. */
  mermaid: [code: string, line: number][];
  /** The body lines the rule reports. */
  ours: number[];
}

const ALL_CASES: Case[] = JSON.parse(
  readFileSync(
    join(import.meta.dirname, 'fixtures', 'mermaid-warning-coverage.json'),
    'utf8',
  ),
);

type LiveCase = Case & { rule: RuleId };
const CASES = ALL_CASES.filter((c): c is LiveCase => isRuleId(c.rule));
const REMOVED_CASES = ALL_CASES.filter((c) => !isRuleId(c.rule));

/**
 * The codes that report what each removed rule reported: the entries
 * MERMAID_WARNING_OVERLAPS held for it.
 */
const REMOVED_CODES: Readonly<Record<string, readonly string[]>> = {
  'eventmodeling-undefined-frame': ['EVENTMODELING_UNKNOWN_SOURCE'],
  'railroad-duplicate-rule': ['RAILROAD_DUPLICATE_RULE'],
  'requirement-undefined-reference': ['REQUIREMENT_UNKNOWN_NODE'],
  'venn-duplicate-set': ['VENN_DUPLICATE'],
  'venn-duplicate-union': ['VENN_DUPLICATE'],
  'venn-no-sets': ['VENN_EMPTY'],
  'wardley-undefined-component': [
    'WARDLEY_EVOLVE_PIPELINE_COMPONENT',
    'WARDLEY_LINK_DROPPED',
    'WARDLEY_UNKNOWN_TARGET',
  ],
};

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
 * Rules that report only what mermaid accepts silently (a zero), with the
 * code that covers the rest of what they once reported. Neither code is in
 * MERMAID_WARNING_OVERLAPS, since the rule and the code never report the
 * same defect.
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

/** The mermaid codes mapped to `rule`, live or removed. */
const codesOf = (rule: string) =>
  new Set([
    ...Object.entries(MERMAID_WARNING_OVERLAPS)
      .filter(([, mapped]) => mapped === rule)
      .map(([code]) => code),
    ...(REMOVED_CODES[rule] ?? []),
    ...(isRuleId(rule) && NARROWED[rule] !== undefined ? [NARROWED[rule]] : []),
  ]);

async function probe(c: LiveCase): Promise<Pick<Case, 'mermaid' | 'ours'>> {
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
 *   the rule does not flag: a sankey value that is not a number.
 * - `differentLines`: both report, each on a line the other does not: two
 *   defects, each reported once (sankey `0` and `abc` in one diagram).
 *
 * The NARROWED rules report a zero alone and mermaid reports
 * every other value they once reported, so they fall in `oursOnly` (a zero),
 * `mermaidOnly` (anything else) and `differentLines` (both in one diagram).
 *
 * Since each occurrence is its own finding, a defect the rule reports is
 * never reported twice: every line in a `mermaid...` outcome is one the rule
 * does not report.
 */
const EXPECTED: Record<string, Partial<Record<Outcome, number>>> = {
  'eventmodeling-invalid-flow': { oursOnly: 1 },
  'gitgraph-duplicate-commit-id': { mermaidOnly: 1, oursOnly: 1 },
  'pie-duplicate-label': { mermaidOnly: 3, oursOnly: 1 },
  'radar-curve-length-mismatch': { mermaidOnly: 5, oursOnMoreLines: 2 },
  'requirement-duplicate-name': { oursOnly: 1 },
  'sankey-non-positive-value': {
    mermaidOnly: 14,
    oursOnly: 4,
    differentLines: 2,
  },
  'venn-non-positive-size': { mermaidOnly: 9, oursOnly: 6 },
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

describe('mermaid 13 warnings under the default rules', () => {
  const DEFAULTS = resolveRules();
  /** What `rule` or one of its codes reports, in report order. */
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

  for (const rule of Object.keys(NARROWED) as RuleId[]) {
    it(`${rule}: it and mermaid report each defect once, and no line twice`, async () => {
      for (const c of CASES.filter((x) => x.rule === rule)) {
        const found = await reported(c);
        const ours = found.filter((d) => d.ruleId === rule).map((d) => d.line);
        const theirs = found
          .filter((d) => d.ruleId !== rule)
          .map((d) => d.line);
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

  describe('the rules removed because mermaid reports their defect', () => {
    const WITH_A_CODE = Object.keys(REMOVED_RULES).filter(
      (id) => REMOVED_RULES[id].replacedBy !== undefined,
    );

    it('has cases for each, and names the code that replaced it', () => {
      expect(Object.keys(REMOVED_CODES).sort()).toEqual(WITH_A_CODE.sort());
      expect([...new Set(REMOVED_CASES.map((c) => c.rule))].sort()).toEqual(
        WITH_A_CODE.sort(),
      );
      for (const id of WITH_A_CODE) {
        const codes = REMOVED_CODES[id].map((code) => `mermaid/${code}`);
        // One code: the registry names it. Several: the rule for all codes.
        expect(REMOVED_RULES[id].replacedBy, id).toBe(
          codes.length === 1 ? codes[0] : 'mermaid-warnings',
        );
      }
    });

    for (const rule of Object.keys(REMOVED_CODES)) {
      it(`${rule}: mermaid reports every line it reported, each defect once`, async () => {
        for (const c of REMOVED_CASES.filter((x) => x.rule === rule)) {
          const found = await reported(c);
          expect(
            found.filter((d) => d.ruleId === 'mermaid'),
            `${c.name}: mermaid accepts the diagram`,
          ).toEqual([]);
          const lines = found.map((d) => d.line);
          // Every line the rule reported is reported...
          expect(
            c.ours.filter((line) => !lines.includes(line)),
            c.name,
          ).toEqual([]);
          // ...once per occurrence mermaid lists: a line twice only where it
          // holds two defects (`->> 08 ->> 09`).
          expect(each(lines), c.name).toEqual(each(linesOf(c.mermaid)));
          expect(
            found.map((d) => d.ruleId.slice('mermaid/'.length)),
            c.name,
          ).toEqual(c.mermaid.map(([code]) => code));
        }
      });
    }

    it('keeps the severity of the two that were errors', async () => {
      // `eventmodeling-undefined-frame` and `venn-no-sets` were `error`, so
      // their codes fail a run without `strict`, as the rules did.
      for (const [rule, code] of [
        ['eventmodeling-undefined-frame', 'EVENTMODELING_UNKNOWN_SOURCE'],
        ['venn-no-sets', 'VENN_EMPTY'],
      ]) {
        const cases = REMOVED_CASES.filter(
          (c) => c.rule === rule && c.mermaid.length > 0,
        );
        expect(cases.length, rule).toBeGreaterThan(0);
        for (const c of cases) {
          const found = (await reported(c)).filter(
            (d) => d.ruleId === `mermaid/${code}`,
          );
          expect(found.length, c.name).toBeGreaterThan(0);
          expect(
            found.map((d) => d.severity),
            c.name,
          ).toEqual(found.map(() => 'error'));
          // A setting for the code wins, and the group switch turns it off.
          const asWarn = await lintMarkdown(
            'a.mmd',
            c.body,
            {},
            resolveRules({ rules: { [`mermaid/${code}`]: 'warn' } }),
          );
          expect(
            asWarn
              .filter((d) => d.ruleId === `mermaid/${code}`)
              .map((d) => d.severity),
            c.name,
          ).toEqual(found.map(() => 'warning'));
          const off = await lintMarkdown(
            'a.mmd',
            c.body,
            {},
            resolveRules({ rules: { 'mermaid-warnings': 'off' } }),
          );
          expect(
            off.filter((d) => d.ruleId.startsWith('mermaid/')),
            c.name,
          ).toEqual([]);
        }
      }
      // Every other code a removed rule's cases draw is a warning.
      for (const c of REMOVED_CASES) {
        for (const d of await reported(c)) {
          const isError = ['EVENTMODELING_UNKNOWN_SOURCE', 'VENN_EMPTY'].some(
            (code) => d.ruleId === `mermaid/${code}`,
          );
          expect(d.severity, `${c.name}: ${d.ruleId}`).toBe(
            isError ? 'error' : 'warning',
          );
        }
      }
    });
  });
});
