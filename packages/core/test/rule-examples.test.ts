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
  RULE_DEFAULTS,
  RULE_GROUPS,
  type ResolvedRules,
  type RuleId,
  explainRule,
  resolveRules,
} from '../src/rules.js';
import { SYNTAX_RULE_ID } from '../src/suppress.js';
import { validateWithMermaidJS } from '../src/validate.js';
import { validateWithMermaidJS as validateWithMermaid12 } from './helpers/legacy.js';

const rulesDir = resolve(import.meta.dirname, '../src/semantic/rules');

/**
 * Every rule off but one, at its default severity (`warn` when that is `off`):
 * what an example is run under, here and on the docs site's rule pages.
 */
function onlyRule(ruleId: RuleId): ResolvedRules {
  const severity = RULE_DEFAULTS[ruleId];
  return {
    ...resolveRules({ semantic: false }),
    [ruleId]: severity === 'off' ? 'warn' : severity,
  };
}

// Examples are linted as a real file: `click-target-not-found` resolves its
// targets beside the linted file, and stays quiet when that file is not on disk.
const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-rule-examples-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;

async function lint(
  source: string,
  rules?: ResolvedRules,
): Promise<Diagnostic[]> {
  const path = join(dir, `example-${files++}.mmd`);
  writeFileSync(path, `${source}\n`);
  const { blocks, document } = await lintDocument(
    path,
    `${source}\n`,
    {},
    rules,
  );
  return [...blocks.flatMap((b) => b.diagnostics), ...document];
}

/**
 * Rules whose incorrect example mermaid.js itself rejects: the defect the rule
 * names is one mermaid refuses to parse, so there is no accepted diagram that
 * shows it.
 *
 * These three were written for mermaid 12, which draws each of them. mermaid
 * 13 reports the defect itself, so on the default pipeline the syntax error
 * and the rule's finding come together. The rules stay for a project that
 * lints with mermaid 12, where the rule is the only report.
 */
const INCORRECT_DOES_NOT_PARSE: readonly RuleId[] = [
  'c4-undefined-relationship-endpoint',
  'sankey-self-loop',
  'xychart-no-series',
];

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

      it('incorrect: the rule reports it, and nothing else does', async () => {
        const diagnostics = await lint(examples.incorrect, onlyRule(ruleId));
        expect(diagnostics.length).toBeGreaterThan(0);
        const rejected = INCORRECT_DOES_NOT_PARSE.includes(ruleId);
        expect([...new Set(diagnostics.map((d) => d.ruleId))].sort()).toEqual(
          rejected ? [SYNTAX_RULE_ID, ruleId].sort() : [ruleId],
        );
        const parses = (await validateWithMermaidJS(examples.incorrect)).ok;
        expect(parses).toBe(!rejected);
      });

      it('incorrect: mermaid 12 accepts it, so there the rule is the only report', async () => {
        expect((await validateWithMermaid12(examples.incorrect)).ok).toBe(true);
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
