import { describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import {
  ALL_RULE_IDS,
  REMOVED_RULES,
  isMermaidWarningId,
  isRuleId,
  removedRuleMessage,
  removedRulesIn,
  resolveRules,
} from '../src/rules.js';
import { parseBodyDirectives } from '../src/suppress.js';

/** Removed with nothing in its place: mermaid rejects the diagram itself. */
const GONE = 'sankey-self-loop';
/** Removed because one mermaid warning reports the defect. */
const MOVED = 'venn-duplicate-set';
/** Removed because several mermaid warnings report it. */
const MOVED_TO_GROUP = 'wardley-undefined-component';

const lint = (text: string) =>
  lintMarkdown('a.mmd', text, {}, resolveRules({}));

describe('the registry', () => {
  it('lists the twelve rules 0.84.0 removed', () => {
    expect(Object.keys(REMOVED_RULES).sort()).toEqual([
      'c4-undefined-relationship-endpoint',
      'eventmodeling-undefined-frame',
      'frontmatter-must-be-first',
      'quadrant-color-without-hash',
      'railroad-duplicate-rule',
      'requirement-undefined-reference',
      'sankey-self-loop',
      'venn-duplicate-set',
      'venn-duplicate-union',
      'venn-no-sets',
      'wardley-undefined-component',
      'xychart-no-series',
    ]);
  });

  it('never lists a rule that still exists', () => {
    for (const id of Object.keys(REMOVED_RULES)) {
      expect(ALL_RULE_IDS as readonly string[], id).not.toContain(id);
      expect(isRuleId(id), id).toBe(false);
    }
  });

  it('gives each a release and a reason that completes the sentence', () => {
    for (const [id, removed] of Object.entries(REMOVED_RULES)) {
      expect(removed.since, id).toMatch(/^\d+\.\d+\.\d+$/);
      // "rule "x" was removed in 0.84.0 because <reason>": no capital, no
      // full stop, and not the word it follows.
      expect(removed.reason, id).toMatch(/^[a-z]/);
      expect(removed.reason, id).not.toMatch(/\.$|^because\b/);
    }
  });

  it('names a replacement that exists: a rule, or a mermaid warning id', () => {
    for (const [id, { replacedBy }] of Object.entries(REMOVED_RULES)) {
      if (replacedBy === undefined) continue;
      expect(isRuleId(replacedBy) || isMermaidWarningId(replacedBy), id).toBe(
        true,
      );
    }
    expect(REMOVED_RULES[GONE]).not.toHaveProperty('replacedBy');
    expect(REMOVED_RULES[MOVED].replacedBy).toBe('mermaid/VENN_DUPLICATE');
    expect(REMOVED_RULES[MOVED_TO_GROUP].replacedBy).toBe('mermaid-warnings');
  });

  it('says when and why, and what reports the defect now', () => {
    expect(removedRuleMessage(GONE, REMOVED_RULES[GONE])).toBe(
      'rule "sankey-self-loop" was removed in 0.84.0 because mermaid rejects a link from a node to itself',
    );
    expect(removedRuleMessage(MOVED, REMOVED_RULES[MOVED])).toBe(
      'rule "venn-duplicate-set" was removed in 0.84.0 because mermaid warns about a set declared twice itself; `mermaid/VENN_DUPLICATE` reports it now',
    );
    expect(
      removedRuleMessage(MOVED_TO_GROUP, REMOVED_RULES[MOVED_TO_GROUP]),
    ).toContain('; `mermaid-warnings` reports it now');
  });
});

describe('a removed rule in a config', () => {
  it('is listed, with what to do', () => {
    expect(
      removedRulesIn({
        'duplicate-ids': 'off',
        [GONE]: 'error',
        [MOVED]: 'off',
      }),
    ).toEqual([
      `rules names "${GONE}": ${removedRuleMessage(GONE, REMOVED_RULES[GONE])}; delete the entry`,
      `rules names "${MOVED}": ${removedRuleMessage(MOVED, REMOVED_RULES[MOVED])}; delete the entry`,
    ]);
  });

  it('is listed for every removed rule', () => {
    const rules = Object.fromEntries(
      Object.keys(REMOVED_RULES).map((id) => [id, 'warn']),
    );
    expect(removedRulesIn(rules)).toHaveLength(
      Object.keys(REMOVED_RULES).length,
    );
  });

  it('is nothing for a config with none, or no rules at all', () => {
    expect(removedRulesIn({ 'duplicate-ids': 'off' })).toEqual([]);
    expect(removedRulesIn(undefined)).toEqual([]);
    expect(removedRulesIn('x')).toEqual([]);
    // An inherited name is not an entry.
    expect(removedRulesIn({ toString: 'off' })).toEqual([]);
  });

  it('changes nothing about what is linted', async () => {
    // The entry is inert: the defect it named is reported as it is with no
    // entry at all, by mermaid's warning.
    const body = 'venn-beta\n  set A\n  set B\n  set A\n';
    const withEntry = await lintMarkdown(
      'a.mmd',
      body,
      {},
      resolveRules({ rules: { [MOVED]: 'off' } as never }),
    );
    expect(withEntry).toEqual(await lint(body));
    expect(withEntry.map((d) => d.ruleId)).toContain('mermaid/VENN_DUPLICATE');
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
        message:
          'rule "sankey-self-loop" was removed in 0.84.0 because mermaid rejects a link from a node to itself; delete it from this directive',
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
    expect(found[0].message).toBe(
      'rule "venn-duplicate-set" was removed in 0.84.0 because mermaid warns about a set declared twice itself; `mermaid/VENN_DUPLICATE` reports it now; delete it from this directive',
    );
  });

  it('no longer suppresses the defect, which the directive for the new id does', async () => {
    const venn = (id: string) =>
      `venn-beta\n  set A\n  set B\n  %% mermaid-lint-disable-next-line ${id}: on purpose\n  set A\n`;
    const ids = async (text: string) =>
      (await lint(text))
        .map((d) => d.ruleId)
        .filter((id) => id !== 'no-experimental')
        .sort();
    expect(await ids(venn(MOVED))).toEqual([
      'mermaid/VENN_DUPLICATE',
      'suppression-unknown-rule',
    ]);
    expect(await ids(venn('mermaid/VENN_DUPLICATE'))).toEqual([]);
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
