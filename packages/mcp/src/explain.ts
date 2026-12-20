import {
  ALL_RULE_IDS,
  type MermaidMajor,
  type MermaidWarningId,
  REMOVED_RULES,
  type RemovedRule,
  type RuleDocsScope,
  type RuleExample,
  type RuleId,
  type RuleSeverity,
  SYNTAX_RULE_ID,
  explainRule,
  isMermaidWarningId,
  isRuleId,
  removedRuleMessage,
} from '@mermaid-lint/core';

/**
 * One semantic rule, as `mermaid-lint explain <rule-id>` describes it.
 *
 * @public
 */
export interface RuleExplanation {
  /** The rule id, as diagnostics and config `rules` keys name it. */
  ruleId: RuleId;
  /**
   * The mermaid 13 warning code asked for (`mermaid/<CODE>`), when one was:
   * every code is explained by the rule `mermaid-warnings`, which `ruleId`
   * then names.
   */
  code?: MermaidWarningId;
  /** The severity the rule has when no config changes it. */
  defaultSeverity: RuleSeverity;
  /** The diagram types the rule checks. */
  docsScope: RuleDocsScope;
  /** One line on what the rule catches and why. */
  description: string;
  /**
   * A diagram the rule reports, and the same diagram fixed. Present when one
   * rule was asked for; the list of every rule leaves it out to stay short.
   */
  examples?: RuleExample;
  /** The rule's page on mermaidlint.com. */
  docsUrl: string;
  /**
   * The mermaid majors the rule runs on, when not every one: a rule that
   * holds on mermaid 12 alone reports nothing on mermaid 13.
   */
  majors?: readonly MermaidMajor[];
  /**
   * The mermaid majors the rule is `off` by default on, though it runs there
   * when the config turns it on; `defaultSeverity` is its default on the
   * others.
   */
  offByDefaultOn?: readonly MermaidMajor[];
}

/**
 * What the `explain_rule` tool returns.
 *
 * @public
 */
export interface ExplainResult {
  /** The rule asked for, or every rule, in `ALL_RULE_IDS` order. */
  rules: RuleExplanation[];
}

function explain(ruleId: RuleId): RuleExplanation {
  return { ruleId, ...explainRule(ruleId) };
}

/**
 * Explain one semantic rule, or list every rule when given none — the data
 * behind `mermaid-lint explain <rule-id>`, from core's `explainRule`.
 *
 * @param ruleId - A rule id, as a diagnostic's `ruleId` names it, or a
 *   mermaid 13 warning code (`mermaid/<CODE>`), which `mermaid-warnings`
 *   explains. Omit it to list every rule.
 * @returns The rule, or every rule, with its default severity, scope,
 *   rationale and docs page; one rule also carries its examples.
 * @throws When `ruleId` is not a known rule; the message names the valid ids.
 * @public
 */
export function explainRules(ruleId?: string): ExplainResult {
  if (ruleId === undefined) {
    return {
      rules: ALL_RULE_IDS.map((id) => {
        const { examples: _examples, ...summary } = explain(id);
        return summary;
      }),
    };
  }
  if (isMermaidWarningId(ruleId)) {
    return { rules: [{ ...explain('mermaid-warnings'), code: ruleId }] };
  }
  if (!isRuleId(ruleId)) {
    // A syntax error's diagnostic carries ruleId "mermaid", so an agent may
    // well ask about it; it is not a rule that can be explained or configured.
    const syntax =
      ruleId === SYNTAX_RULE_ID
        ? ` "${SYNTAX_RULE_ID}" marks a syntax error reported by mermaid.js, not a semantic rule.`
        : '';
    if (Object.hasOwn(REMOVED_RULES, ruleId)) {
      throw new Error(
        `${removedRuleMessage(ruleId, REMOVED_RULES[ruleId] as RemovedRule)}.`,
      );
    }
    throw new Error(
      `unknown rule id "${ruleId}".${syntax} Valid rule ids: ${ALL_RULE_IDS.join(', ')}.`,
    );
  }
  return { rules: [explain(ruleId)] };
}
