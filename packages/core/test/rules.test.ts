import { describe, expect, it } from 'vitest';
import {
  coversMermaidWarnings,
  mermaidWarningDefault,
} from '../src/mermaid-backend.js';
import {
  ALL_RULE_IDS,
  RULE_DEFAULTS,
  type ResolvedRules,
  effectiveRules,
  explainRule,
  isMermaidWarningId,
  isRuleId,
  isRuleSeverity,
  mermaidWarningSeverity,
  resolveRules,
  ruleDocsUrl,
} from '../src/rules.js';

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
    expect(RULE_DEFAULTS['xychart-series-length-mismatch']).toBe('warn');
    expect(RULE_DEFAULTS['sankey-non-positive-value']).toBe('warn');
    expect(RULE_DEFAULTS['block-no-blocks']).toBe('warn');
    expect(RULE_DEFAULTS['packet-no-fields']).toBe('warn');
    expect(RULE_DEFAULTS['architecture-no-elements']).toBe('warn');
    expect(RULE_DEFAULTS['c4-duplicate-id']).toBe('warn');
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

describe('a rule that stands in for a mermaid warning', () => {
  it('is named as such, positioned or rangeless', () => {
    expect(coversMermaidWarnings('pie-duplicate-label')).toBe(true);
    // RANGELESS_OVERLAPS only: the render check's warning with no position.
    expect(coversMermaidWarnings('journey-score-out-of-range')).toBe(true);
    expect(coversMermaidWarnings('no-self-loop')).toBe(false);
  });

  it('gives each mermaid warning code its default severity', () => {
    expect(mermaidWarningDefault('mermaid/VENN_EMPTY')).toBe('error');
    expect(mermaidWarningDefault('EVENTMODELING_UNKNOWN_SOURCE')).toBe('error');
    expect(mermaidWarningDefault('mermaid/STYLE_UNKNOWN_NODE')).toBe(
      RULE_DEFAULTS['mermaid-warnings'],
    );
    expect(RULE_DEFAULTS['mermaid-warnings']).toBe('warn');
  });
});

describe('one default per rule', () => {
  it('explains a rule with no per-major field', () => {
    for (const id of ALL_RULE_IDS) {
      const explained = explainRule(id);
      expect(explained, id).not.toHaveProperty('majors');
      expect(explained, id).not.toHaveProperty('offByDefaultOn');
      expect(explained.defaultSeverity, id).toBe(RULE_DEFAULTS[id]);
    }
  });

  it('reads any rules map literally, however it was built', () => {
    const viaResolve = resolveRules({ rules: { 'no-orphan-nodes': 'warn' } });
    const byHand: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-orphan-nodes': 'warn',
    };
    expect(viaResolve).toEqual(byHand);
    expect(effectiveRules(viaResolve)).toEqual(effectiveRules(byHand));
    expect(resolveRules()).toEqual({ ...RULE_DEFAULTS });
  });
});

describe('effectiveRules', () => {
  it("holds each code's own setting, so changing one changes the result", () => {
    const id = 'mermaid/STYLE_UNKNOWN_NODE';
    const off = effectiveRules(resolveRules({ rules: { [id]: 'off' } }));
    const error = effectiveRules(resolveRules({ rules: { [id]: 'error' } }));
    expect(off[id]).toBe('off');
    expect(error[id]).toBe('error');
    expect(JSON.stringify(off)).not.toBe(JSON.stringify(error));
    expect(effectiveRules(resolveRules())).not.toHaveProperty([id]);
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

  it('gives a severity for every rule, in rule order', () => {
    const rules = resolveRules({ rules: { 'duplicate-ids': 'warn' } });
    const effective = effectiveRules(rules);
    expect(Object.keys(effective)).toEqual(ALL_RULE_IDS);
    for (const id of ALL_RULE_IDS) expect(effective[id]).toBe(rules[id]);
    // Key order is the rules', not the map's, so two maps that lint alike
    // serialize alike.
    const reversed = Object.fromEntries(
      Object.entries(rules).reverse(),
    ) as ResolvedRules;
    expect(JSON.stringify(effectiveRules(reversed))).toBe(
      JSON.stringify(effective),
    );
  });
});
