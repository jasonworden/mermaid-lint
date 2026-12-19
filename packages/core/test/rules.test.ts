import { describe, expect, it } from 'vitest';
import {
  ALL_RULE_IDS,
  RULE_DEFAULTS,
  type ResolvedRules,
  defaultSeverityOn,
  effectiveRules,
  explainRule,
  isMermaidWarningId,
  isRuleId,
  isRuleSeverity,
  mermaidWarningSeverity,
  resolveRules,
  ruleDocsUrl,
  severityOn,
} from '../src/rules.js';
import {
  coversMermaidWarnings,
  overlappingMermaidWarnings,
} from '../src/validate13.js';

/**
 * The rules `off` by default on mermaid 13 because mermaid 13 reports every
 * line each reports itself (`test/mermaid-warning-coverage.test.ts`).
 */
const REPORTED_BY_MERMAID_13 = [
  'venn-no-sets',
  'venn-duplicate-set',
  'venn-duplicate-union',
  'wardley-undefined-component',
  'eventmodeling-undefined-frame',
  'requirement-undefined-reference',
  'railroad-duplicate-rule',
] as const;

describe('isRuleSeverity', () => {
  it('accepts the three valid severities', () => {
    expect(isRuleSeverity('off')).toBe(true);
    expect(isRuleSeverity('warn')).toBe(true);
    expect(isRuleSeverity('error')).toBe(true);
  });

  it('rejects anything else', () => {
    for (const v of ['warning', 'ERROR', '', 0, null, undefined, {}]) {
      expect(isRuleSeverity(v)).toBe(false);
    }
  });
});

describe('isRuleId', () => {
  it('accepts every known rule id', () => {
    for (const id of ALL_RULE_IDS) {
      expect(isRuleId(id)).toBe(true);
    }
  });

  it('rejects unknown rule ids', () => {
    for (const v of ['not-a-real-rule', '', 0, null, undefined, {}]) {
      expect(isRuleId(v)).toBe(false);
    }
  });

  it('is case-sensitive', () => {
    expect(isRuleId('Duplicate-Ids')).toBe(false);
    expect(isRuleId('duplicate-ids')).toBe(true);
  });

  it('narrows so explainRule can be called without a cast', () => {
    const candidate: unknown = 'duplicate-ids';
    expect(isRuleId(candidate)).toBe(true);
    if (isRuleId(candidate)) {
      expect(explainRule(candidate).defaultSeverity).toBe('error');
    }
  });
});

describe('isMermaidWarningId', () => {
  it('accepts mermaid/ and any code in capitals, digits and underscores', () => {
    for (const id of [
      'mermaid/SANKEY_INVALID_VALUE',
      'mermaid/A',
      'mermaid/SOME_CODE_NO_LIST_KNOWS_2',
    ]) {
      expect(isMermaidWarningId(id), id).toBe(true);
    }
  });

  it('rejects anything else', () => {
    for (const v of [
      'mermaid/',
      'mermaid/foo',
      'mermaid/_X',
      'mermaid/1X',
      'mermaid/X-Y',
      'mermaid-warnings',
      'mermaid',
      'Mermaid/X',
      0,
      null,
    ]) {
      expect(isMermaidWarningId(v), String(v)).toBe(false);
    }
  });

  it('is not a rule id', () => {
    expect(isRuleId('mermaid/SANKEY_INVALID_VALUE')).toBe(false);
  });
});

describe('a mermaid warning code', () => {
  const id = 'mermaid/SANKEY_INVALID_VALUE';

  it("is documented on mermaid-warnings' page", () => {
    expect(ruleDocsUrl(id)).toBe(ruleDocsUrl('mermaid-warnings'));
  });

  it("takes its own severity, else mermaid-warnings'", () => {
    expect(mermaidWarningSeverity(resolveRules(), id)).toBe('warn');
    expect(
      mermaidWarningSeverity(
        resolveRules({ rules: { 'mermaid-warnings': 'error' } }),
        id,
      ),
    ).toBe('error');
    expect(
      mermaidWarningSeverity(
        resolveRules({ rules: { 'mermaid-warnings': 'off', [id]: 'warn' } }),
        id,
      ),
    ).toBe('warn');
    expect(
      mermaidWarningSeverity(resolveRules({ rules: { [id]: 'off' } }), id),
    ).toBe('off');
  });
});

describe('resolveRules', () => {
  it('returns the defaults when given nothing', () => {
    expect(resolveRules()).toEqual(RULE_DEFAULTS);
  });

  it('defaults duplicate-ids to error and the rest to warn', () => {
    expect(RULE_DEFAULTS['duplicate-ids']).toBe('error');
    expect(RULE_DEFAULTS['prefer-flowchart']).toBe('warn');
    expect(RULE_DEFAULTS['require-direction']).toBe('warn');
    expect(RULE_DEFAULTS['no-experimental']).toBe('warn');
    expect(RULE_DEFAULTS['no-duplicate-edges']).toBe('warn');
    expect(RULE_DEFAULTS['no-self-loop']).toBe('warn');
    expect(RULE_DEFAULTS['no-empty-labels']).toBe('warn');
    expect(RULE_DEFAULTS['no-orphan-nodes']).toBe('off');
    expect(RULE_DEFAULTS['no-duplicate-node-declarations']).toBe('warn');
    expect(RULE_DEFAULTS['no-activate-without-deactivate']).toBe('warn');
    expect(RULE_DEFAULTS['prefer-explicit-participants']).toBe('off');
    expect(RULE_DEFAULTS['sequence-duplicate-participant']).toBe('warn');
    expect(RULE_DEFAULTS['class-duplicate-class']).toBe('warn');
    expect(RULE_DEFAULTS['no-duplicate-methods']).toBe('warn');
    expect(RULE_DEFAULTS['pie-duplicate-label']).toBe('warn');
    expect(RULE_DEFAULTS['pie-zero-value']).toBe('warn');
    expect(RULE_DEFAULTS['pie-no-data']).toBe('warn');
    expect(RULE_DEFAULTS['state-duplicate-state']).toBe('warn');
    expect(RULE_DEFAULTS['state-duplicate-transition']).toBe('warn');
    expect(RULE_DEFAULTS['state-empty-composite']).toBe('warn');
    expect(RULE_DEFAULTS['state-self-transition']).toBe('off');
    expect(RULE_DEFAULTS['er-duplicate-attribute']).toBe('warn');
    expect(RULE_DEFAULTS['er-duplicate-entity']).toBe('warn');
    expect(RULE_DEFAULTS['er-standalone-entity']).toBe('off');
    expect(RULE_DEFAULTS['gantt-duplicate-task-id']).toBe('warn');
    expect(RULE_DEFAULTS['gantt-undefined-dependency']).toBe('warn');
    expect(RULE_DEFAULTS['gantt-empty-section']).toBe('warn');
    expect(RULE_DEFAULTS['requirement-duplicate-name']).toBe('warn');
    expect(RULE_DEFAULTS['requirement-duplicate-id']).toBe('warn');
    expect(RULE_DEFAULTS['requirement-undefined-reference']).toBe('warn');
    expect(RULE_DEFAULTS['journey-empty-section']).toBe('warn');
    expect(RULE_DEFAULTS['journey-score-out-of-range']).toBe('warn');
    expect(RULE_DEFAULTS['journey-task-without-actor']).toBe('warn');
    expect(RULE_DEFAULTS['journey-no-tasks']).toBe('warn');
    expect(RULE_DEFAULTS['mindmap-duplicate-sibling']).toBe('warn');
    expect(RULE_DEFAULTS['mindmap-no-nodes']).toBe('warn');
    expect(RULE_DEFAULTS['mindmap-deep-nesting']).toBe('off');
    expect(RULE_DEFAULTS['timeline-empty-section']).toBe('warn');
    expect(RULE_DEFAULTS['timeline-empty-event']).toBe('warn');
    expect(RULE_DEFAULTS['timeline-no-entries']).toBe('warn');
    expect(RULE_DEFAULTS['gitgraph-duplicate-commit-id']).toBe('warn');
    expect(RULE_DEFAULTS['gitgraph-duplicate-tag']).toBe('warn');
    expect(RULE_DEFAULTS['gitgraph-no-commits']).toBe('warn');
    expect(RULE_DEFAULTS['quadrant-duplicate-point']).toBe('warn');
    expect(RULE_DEFAULTS['quadrant-no-points']).toBe('warn');
    expect(RULE_DEFAULTS['quadrant-missing-x-axis']).toBe('warn');
    expect(RULE_DEFAULTS['quadrant-missing-y-axis']).toBe('warn');
    expect(RULE_DEFAULTS['quadrant-duplicate-quadrant']).toBe('warn');
    expect(RULE_DEFAULTS['xychart-missing-x-axis']).toBe('warn');
    expect(RULE_DEFAULTS['xychart-missing-y-axis']).toBe('warn');
    expect(RULE_DEFAULTS['xychart-no-series']).toBe('warn');
    expect(RULE_DEFAULTS['xychart-series-length-mismatch']).toBe('warn');
    expect(RULE_DEFAULTS['sankey-non-positive-value']).toBe('warn');
    expect(RULE_DEFAULTS['sankey-self-loop']).toBe('warn');
    expect(RULE_DEFAULTS['block-no-blocks']).toBe('warn');
    expect(RULE_DEFAULTS['packet-no-fields']).toBe('warn');
    expect(RULE_DEFAULTS['architecture-no-elements']).toBe('warn');
    expect(RULE_DEFAULTS['c4-duplicate-id']).toBe('warn');
    expect(RULE_DEFAULTS['c4-undefined-relationship-endpoint']).toBe('warn');
    expect(RULE_DEFAULTS['c4-undefined-element-style']).toBe('warn');
    expect(RULE_DEFAULTS['c4-undefined-relationship-style-endpoint']).toBe(
      'warn',
    );
  });

  it('layers user overrides over the defaults', () => {
    const resolved = resolveRules({
      rules: { 'prefer-flowchart': 'off', 'no-experimental': 'error' },
    });
    expect(resolved['prefer-flowchart']).toBe('off');
    expect(resolved['no-experimental']).toBe('error');
    // Untouched rules keep their default.
    expect(resolved['duplicate-ids']).toBe('error');
  });

  it('disables every rule when semantic is false', () => {
    const resolved = resolveRules({
      semantic: false,
      rules: { 'duplicate-ids': 'error' },
    });
    for (const id of ALL_RULE_IDS) expect(resolved[id]).toBe('off');
  });
});

describe('a rule that is off by default on one major', () => {
  it('is frontmatter-must-be-first, and the rules mermaid 13 reports itself, off by default on mermaid 13', () => {
    expect(
      ALL_RULE_IDS.filter(
        (id) => defaultSeverityOn(id, 13) !== RULE_DEFAULTS[id],
      ).sort(),
    ).toEqual(['frontmatter-must-be-first', ...REPORTED_BY_MERMAID_13].sort());
    expect(defaultSeverityOn('frontmatter-must-be-first', 13)).toBe('off');
    expect(defaultSeverityOn('frontmatter-must-be-first', 12)).toBe('error');
    expect(defaultSeverityOn('duplicate-ids', 13)).toBe('error');
    for (const id of REPORTED_BY_MERMAID_13) {
      expect(defaultSeverityOn(id, 13), id).toBe('off');
      expect(defaultSeverityOn(id, 12), id).toBe(RULE_DEFAULTS[id]);
    }
  });

  it('names, for a rule mermaid 13 reports itself, every code that does', () => {
    // frontmatter-must-be-first is no defect on 13, so no code reports it.
    expect(overlappingMermaidWarnings('frontmatter-must-be-first')).toEqual([]);
    for (const id of REPORTED_BY_MERMAID_13) {
      const codes = overlappingMermaidWarnings(id);
      expect(codes.length, id).toBeGreaterThan(0);
      const named = [
        ...explainRule(id).description.matchAll(/`(mermaid\/[A-Z0-9_]+)`/g),
      ].map((m) => m[1]);
      expect([...named].sort(), id).toEqual([...codes].sort());
      expect(explainRule(id).description, id).toContain(
        'so the rule is off by default there',
      );
    }
  });

  it('says which rules stand in for a mermaid warning, positioned or rangeless', () => {
    expect(coversMermaidWarnings('pie-duplicate-label')).toBe(true);
    // RANGELESS_OVERLAPS only: the render check's warning with no position.
    expect(coversMermaidWarnings('journey-score-out-of-range')).toBe(true);
    expect(overlappingMermaidWarnings('journey-score-out-of-range')).toEqual(
      [],
    );
    expect(coversMermaidWarnings('no-self-loop')).toBe(false);
  });

  it('is explained as such', () => {
    const explained = explainRule('frontmatter-must-be-first');
    expect(explained).toMatchObject({
      defaultSeverity: 'error',
      offByDefaultOn: [13],
    });
    expect(explained).not.toHaveProperty('majors');
    expect(explained.description).toContain('off by default on mermaid 13');
    // Every other rule leaves the field out.
    expect(explainRule('duplicate-ids')).not.toHaveProperty('offByDefaultOn');
  });

  describe('runs when the rules map asks for it, however it was built', () => {
    const FM = 'frontmatter-must-be-first';
    const on13 = (rules: ResolvedRules) => severityOn(rules, FM, 13);

    it('stays off on 13 under the defaults', () => {
      expect(on13(RULE_DEFAULTS)).toBe('off');
      expect(on13(resolveRules())).toBe('off');
      expect(on13(resolveRules({ rules: { 'duplicate-ids': 'warn' } }))).toBe(
        'off',
      );
      expect(severityOn(resolveRules(), FM, 12)).toBe('error');
    });

    it('turns on at any severity through resolveRules, the 12 default included', () => {
      expect(on13(resolveRules({ rules: { [FM]: 'error' } }))).toBe('error');
      expect(on13(resolveRules({ rules: { [FM]: 'warn' } }))).toBe('warn');
      expect(on13(resolveRules({ rules: { [FM]: 'off' } }))).toBe('off');
    });

    it('reads a hand-built map literally', () => {
      const allError = Object.fromEntries(
        ALL_RULE_IDS.map((id) => [id, 'error']),
      ) as ResolvedRules;
      expect(on13(allError)).toBe('error');
      expect(on13({ ...RULE_DEFAULTS, [FM]: 'error' })).toBe('error');
      expect(on13({ ...RULE_DEFAULTS, [FM]: 'warn' })).toBe('warn');
      expect(on13({ ...RULE_DEFAULTS, [FM]: 'off' })).toBe('off');
      // A spread copy loses the record, so it holds the 12 default literally.
      expect(on13({ ...RULE_DEFAULTS })).toBe('error');
    });

    it('turns on when a resolved map is changed afterwards', () => {
      const rules = resolveRules();
      rules[FM] = 'warn';
      expect(on13(rules)).toBe('warn');
    });

    it('keeps the record out of equality and JSON', () => {
      expect(resolveRules()).toEqual({ ...RULE_DEFAULTS });
      expect(JSON.stringify(RULE_DEFAULTS)).toBe(
        JSON.stringify({ ...RULE_DEFAULTS }),
      );
    });
  });
});

describe('effectiveRules', () => {
  const FM = 'frontmatter-must-be-first';

  it('tells apart maps whose entries are equal but lint differently', () => {
    const plain = resolveRules();
    const named = resolveRules({ rules: { [FM]: 'error' } });
    // The entries match; only the hidden record of named rules differs.
    expect(JSON.stringify(named)).toBe(JSON.stringify(plain));
    expect(JSON.stringify(effectiveRules(named))).not.toBe(
      JSON.stringify(effectiveRules(plain)),
    );
    expect(effectiveRules(plain)[13][FM]).toBe('off');
    expect(effectiveRules(named)[13][FM]).toBe('error');
    expect(effectiveRules(plain)[12][FM]).toBe('error');
  });

  it("holds each code's own setting, so changing one changes the result", () => {
    const id = 'mermaid/STYLE_UNKNOWN_NODE';
    const off = effectiveRules(resolveRules({ rules: { [id]: 'off' } }));
    const error = effectiveRules(resolveRules({ rules: { [id]: 'error' } }));
    expect(off[13][id]).toBe('off');
    expect(error[13][id]).toBe('error');
    expect(JSON.stringify(off)).not.toBe(JSON.stringify(error));
    expect(effectiveRules(resolveRules())[13]).not.toHaveProperty([id]);
    // Sorted, so two configs naming the same codes agree.
    const a = resolveRules({
      rules: { 'mermaid/B': 'off', 'mermaid/A': 'off' },
    });
    const b = resolveRules({
      rules: { 'mermaid/A': 'off', 'mermaid/B': 'off' },
    });
    expect(JSON.stringify(effectiveRules(a))).toBe(
      JSON.stringify(effectiveRules(b)),
    );
  });

  it('gives each major a severity for every rule, as severityOn does', () => {
    const rules = resolveRules({ rules: { 'duplicate-ids': 'warn' } });
    const effective = effectiveRules(rules);
    expect(Object.keys(effective)).toEqual(['12', '13']);
    for (const major of [12, 13] as const) {
      expect(Object.keys(effective[major])).toEqual(ALL_RULE_IDS);
      for (const id of ALL_RULE_IDS) {
        expect(effective[major][id]).toBe(severityOn(rules, id, major));
      }
    }
  });
});
