import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import {
  ALL_RULE_IDS,
  REMOVED_RULES,
  type RemovedRule,
  removedRuleMessage,
  removedRulesIn,
  resolveRules,
} from '../src/rules.js';
import { parseBodyDirectives } from '../src/suppress.js';

// The registry is empty until a rule is removed, so these tests add two
// entries of their own for the run.
const registry = REMOVED_RULES as Record<string, RemovedRule>;
const GONE = 'test-removed-rule';
const MOVED = 'test-replaced-rule';

beforeAll(() => {
  registry[GONE] = { since: '9.0.0', reason: 'mermaid rejects it itself' };
  registry[MOVED] = {
    since: '9.0.0',
    reason: 'mermaid reports it',
    replacedBy: 'mermaid-warnings',
  };
});
afterAll(() => {
  delete registry[GONE];
  delete registry[MOVED];
});

const lint = (text: string) =>
  lintMarkdown('a.mmd', text, {}, resolveRules({}));

describe('the registry', () => {
  it('never lists a rule that still exists', () => {
    for (const id of Object.keys(REMOVED_RULES)) {
      if (id === GONE || id === MOVED) continue;
      expect(ALL_RULE_IDS as readonly string[]).not.toContain(id);
    }
  });

  it('says when and why, and what reports the defect now', () => {
    expect(removedRuleMessage(GONE, registry[GONE])).toBe(
      `rule "${GONE}" was removed in 9.0.0 because mermaid rejects it itself`,
    );
    expect(removedRuleMessage(MOVED, registry[MOVED])).toBe(
      `rule "${MOVED}" was removed in 9.0.0 because mermaid reports it; \`mermaid-warnings\` reports it now`,
    );
  });
});

describe('a removed rule in a config', () => {
  it('is listed, with what to do', () => {
    expect(removedRulesIn({ 'duplicate-ids': 'off', [GONE]: 'error' })).toEqual(
      [
        `rules names "${GONE}": rule "${GONE}" was removed in 9.0.0 because mermaid rejects it itself; delete the entry`,
      ],
    );
  });

  it('is nothing for a config with none, or no rules at all', () => {
    expect(removedRulesIn({ 'duplicate-ids': 'off' })).toEqual([]);
    expect(removedRulesIn(undefined)).toEqual([]);
    expect(removedRulesIn('x')).toEqual([]);
    // An inherited name is not an entry.
    expect(removedRulesIn({ toString: 'off' })).toEqual([]);
  });
});

describe('a removed rule in a suppression directive', () => {
  const DUPLICATE = 'flowchart TD\n  A[one]\n  A[two]\n';

  it('is recorded apart from the problems', () => {
    const [d] = parseBodyDirectives([
      `%% mermaid-lint-disable-next-line ${GONE} duplicate-ids: why`,
    ]);
    expect(d.problems).toEqual([]);
    expect(d.removed).toEqual([GONE]);
  });

  it('leaves `removed` off a directive that names none', () => {
    const [d] = parseBodyDirectives([
      '%% mermaid-lint-disable-next-line duplicate-ids: why',
    ]);
    expect(d).not.toHaveProperty('removed');
  });

  it('still suppresses the other ids it names', async () => {
    const body = `flowchart TD\n  A[one]\n  %% mermaid-lint-disable-next-line ${GONE} duplicate-ids: why\n  A[two]\n`;
    expect((await lint(DUPLICATE)).map((d) => d.ruleId)).toContain(
      'duplicate-ids',
    );
    expect(await lint(body)).toEqual([
      {
        line: 3,
        column: 1,
        ruleId: 'suppression-unknown-rule',
        severity: 'warning',
        message: `rule "${GONE}" was removed in 9.0.0 because mermaid rejects it itself; delete it from this directive`,
      },
    ]);
  });

  it('is not also reported as unused when it names nothing else', async () => {
    const body = `flowchart TD\n  %% mermaid-lint-disable-next-line ${GONE}: why\n  A --> B\n`;
    expect((await lint(body)).map((d) => d.ruleId)).toEqual([
      'suppression-unknown-rule',
    ]);
  });

  it('is reported once in a file-scope directive, with the rest working', async () => {
    const text = `<!-- mermaid-lint-disable-file ${MOVED} duplicate-ids: why -->\n\n\`\`\`mermaid\n${DUPLICATE}\`\`\`\n`;
    const found = await lintMarkdown('a.md', text, {}, resolveRules({}));
    expect(found.map((d) => [d.ruleId, d.line])).toEqual([
      ['suppression-unknown-rule', 1],
    ]);
    expect(found[0].message).toContain('`mermaid-warnings` reports it now');
  });

  it('keeps a mistyped id inert, as before', async () => {
    const body =
      'flowchart TD\n  A[one]\n  %% mermaid-lint-disable-next-line no-such-rule duplicate-ids: why\n  A[two]\n';
    expect((await lint(body)).map((d) => d.ruleId).sort()).toEqual([
      'duplicate-ids',
      'suppression-unknown-rule',
    ]);
  });
});
