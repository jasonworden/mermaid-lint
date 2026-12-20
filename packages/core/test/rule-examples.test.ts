import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { type Diagnostic, lintDocument } from '../src/markdown-adapter.js';
import {
  ALL_RULE_IDS,
  RULE_GROUPS,
  type ResolvedRules,
  type RuleId,
  defaultSeverityOn,
  explainRule,
  resolveRules,
} from '../src/rules.js';
import { SYNTAX_RULE_ID } from '../src/suppress.js';
import { validateWithMermaidJS } from '../src/validate.js';
import { overlappingMermaidWarnings } from '../src/validate13.js';
import {
  MERMAID_12,
  validateWithMermaidJS as validateWithMermaid12,
} from './helpers/legacy.js';

const rulesDir = resolve(import.meta.dirname, '../src/semantic/rules');

/**
 * Every rule off but one, at its default severity on mermaid 13, which lints
 * the examples (`warn` when that is `off`): what an example is run under, here
 * and on the docs site's rule pages. Configured through `resolveRules`, as a
 * user's `rules` would turn the rule on.
 */
function onlyRule(ruleId: RuleId): ResolvedRules {
  const severity = defaultSeverityOn(ruleId, 13);
  return resolveRules({
    rules: Object.fromEntries(
      ALL_RULE_IDS.map((id) => [
        id,
        id !== ruleId ? 'off' : severity === 'off' ? 'warn' : severity,
      ]),
    ),
  });
}

// Examples are linted as a real file: `click-target-not-found` resolves its
// targets beside the linted file, and stays quiet when that file is not on disk.
const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-rule-examples-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;

async function lint(
  source: string,
  rules?: ResolvedRules,
  major: 12 | 13 = 13,
): Promise<Diagnostic[]> {
  const path = join(dir, `example-${files++}.mmd`);
  writeFileSync(path, `${source}\n`);
  const { blocks, document } = await lintDocument(
    path,
    `${source}\n`,
    major === 12 ? { mermaid: MERMAID_12 } : {},
    rules,
  );
  return [...blocks.flatMap((b) => b.diagnostics), ...document];
}

/**
 * Rules whose incorrect example mermaid 13 itself rejects: the defect the rule
 * names is one mermaid 13 refuses to parse, so there is no diagram it accepts
 * that shows it.
 *
 * These three were written for mermaid 12, which draws each of them. They
 * run on mermaid 12 only (`majors` in `rules.ts`), so on the default pipeline
 * the syntax error is the one report, and for a project that lints with
 * mermaid 12 the rule is.
 */
const INCORRECT_DOES_NOT_PARSE: readonly RuleId[] = [
  'c4-undefined-relationship-endpoint',
  'sankey-self-loop',
  'xychart-no-series',
];

/**
 * Rules for mermaid 12 alone because mermaid 13 draws their `incorrect`
 * correctly: 13 accepts the diagram and the rule stays quiet there.
 */
const DRAWN_RIGHT_BY_13: readonly RuleId[] = ['quadrant-color-without-hash'];

describe('rule groups', () => {
  it('put every rule in exactly one group', () => {
    const grouped = RULE_GROUPS.flatMap((group) => group.ruleIds);
    expect([...grouped].sort()).toEqual([...ALL_RULE_IDS].sort());
  });

  it('have no empty group', () => {
    for (const group of RULE_GROUPS) {
      expect(group.ruleIds.length, group.id).toBeGreaterThan(0);
    }
  });

  it("hold the rules of the semantic/rules module they're named after", () => {
    for (const group of RULE_GROUPS) {
      const file = resolve(rulesDir, `${group.id}.ts`);
      // Two groups have no module: suppress.ts raises the three
      // `suppressions` rules, and validate13.ts raises `mermaid-warnings` from
      // what mermaid 13 returns.
      if (!existsSync(file)) {
        expect(['suppressions', 'mermaid']).toContain(group.id);
        continue;
      }
      const ids = [
        ...readFileSync(file, 'utf8').matchAll(/^ {2}id: '([^']+)'/gm),
      ]
        .map((match) => match[1])
        .sort();
      expect([...group.ruleIds].sort(), group.id).toEqual(ids);
    }
  });
});

describe.each(RULE_GROUPS.map((group) => [group.title, group] as const))(
  'rule examples: %s',
  (_title, group) => {
    describe.each(group.ruleIds)('%s', (ruleId) => {
      const { examples } = explainRule(ruleId);

      it('has two different, tidy examples', () => {
        for (const source of [examples.incorrect, examples.correct]) {
          expect(source).toBe(source.trim());
          expect(source).not.toContain('\t');
          expect(source).not.toMatch(/[ \t]$/m);
        }
        expect(examples.incorrect).not.toBe(examples.correct);
      });

      const { majors } = explainRule(ruleId);
      const on13 = majors === undefined || majors.includes(13);

      it('incorrect: the rule reports it, and nothing else does', async () => {
        const diagnostics = await lint(examples.incorrect, onlyRule(ruleId));
        const rejected = INCORRECT_DOES_NOT_PARSE.includes(ruleId);
        // A mermaid 13 warning's id (`mermaid/<CODE>`) is mermaid-warnings'.
        const ids = [
          ...new Set(
            diagnostics.map((d) =>
              d.ruleId.startsWith('mermaid/') ? 'mermaid-warnings' : d.ruleId,
            ),
          ),
        ];
        // A rule for mermaid 12 alone has nothing to report on 13: the
        // diagram is a syntax error there, or 13 draws it correctly.
        if (on13) expect(ids).toEqual([ruleId]);
        else expect(ids).toEqual(rejected ? [SYNTAX_RULE_ID] : []);
        const parses = (await validateWithMermaidJS(examples.incorrect)).ok;
        expect(parses).toBe(!rejected);
      });

      // A rule `off` by default on mermaid 13 because mermaid 13 reports the
      // defect itself: there the default rules report the example as
      // mermaid's code alone, never as the rule.
      const codes = overlappingMermaidWarnings(ruleId);
      const givesWay =
        on13 && defaultSeverityOn(ruleId, 13) === 'off' && codes.length > 0;

      if (givesWay) {
        it("incorrect: the default rules report it as mermaid's code alone", async () => {
          const ids = new Set(
            (await lint(examples.incorrect))
              .map((d) => d.ruleId)
              .filter((id) => id === ruleId || id.startsWith('mermaid/')),
          );
          expect(ids.size).toBeGreaterThan(0);
          for (const id of ids) expect(codes).toContain(id);
        });
      }

      const on12 = majors === undefined || majors.includes(12);

      it('incorrect: mermaid 12 accepts it unless the rule is for 13 alone, and there it reports only a rule that runs on 12', async () => {
        const accepted = (await validateWithMermaid12(examples.incorrect)).ok;
        // A rule for mermaid 13 alone need only be reported on 13 (above):
        // its example may use what only 13 draws (ZenUML, an embedded
        // diagram), which mermaid 12 rejects, or what 12 draws another way.
        if (on12) expect(accepted).toBe(true);
        if (!accepted) return;
        const ids = new Set(
          (await lint(examples.incorrect, onlyRule(ruleId), 12)).map(
            (d) => d.ruleId,
          ),
        );
        if (!on13) expect([...ids]).toEqual([ruleId]);
        if (!on12) expect(ids.has(ruleId)).toBe(false);
      });

      it('runs on mermaid 13 unless it is one of the rules 13 made moot', () => {
        expect(on13).toBe(
          !INCORRECT_DOES_NOT_PARSE.includes(ruleId) &&
            !DRAWN_RIGHT_BY_13.includes(ruleId),
        );
      });

      it('correct: parses and the rule stays quiet', async () => {
        expect(await lint(examples.correct, onlyRule(ruleId))).toEqual([]);
        expect((await validateWithMermaidJS(examples.correct)).ok).toBe(true);
      });

      it('correct: clean under the default rules, bar no-experimental', async () => {
        const others = (await lint(examples.correct))
          .map((d) => d.ruleId)
          .filter((id) => id !== 'no-experimental');
        expect(others).toEqual([]);
      });
    });
  },
);
