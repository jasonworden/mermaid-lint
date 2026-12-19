import { type RuleExplanation, explainRules } from './explain.js';

/**
 * URI of the resource that lists every rule.
 *
 * @public
 */
export const RULES_INDEX_URI = 'mermaid-lint://rules';

/**
 * URI template of the resource for one rule; `{+ruleId}` is a rule id. The
 * `+` (RFC 6570 reserved expansion) lets the id hold a `/`, as a mermaid 13
 * warning code's id does (`mermaid/STYLE_UNKNOWN_NODE`); a plain `{ruleId}`
 * matches no URI with a `/` in that place.
 *
 * @public
 */
export const RULE_URI_TEMPLATE = `${RULES_INDEX_URI}/{+ruleId}`;

/**
 * URI of the resource for one rule.
 *
 * @param ruleId - A rule id, as a diagnostic's `ruleId` names it.
 * @returns `mermaid-lint://rules/<ruleId>`.
 * @public
 */
export function ruleUri(ruleId: string): string {
  return `${RULES_INDEX_URI}/${ruleId}`;
}

function fence(source: string): string {
  return `\`\`\`mermaid\n${source}\n\`\`\``;
}

/**
 * A rule's default severity, with the majors it is `off` by default on:
 * `` `error`; `off` by default on mermaid 13 ``.
 */
function defaultLabel({
  defaultSeverity,
  offByDefaultOn,
}: RuleExplanation): string {
  return offByDefaultOn === undefined
    ? `\`${defaultSeverity}\``
    : `\`${defaultSeverity}\`; \`off\` by default on mermaid ${offByDefaultOn.join(', ')}`;
}

function ruleMarkdown(rule: RuleExplanation): string {
  const { ruleId, code, docsScope, description, examples, docsUrl } = rule;
  const about =
    code === undefined
      ? ''
      : `\`${code}\` is a mermaid 13 warning code, one of the codes the rule \`${ruleId}\` reports. A project's config sets its severity under \`rules\` as \`"${code}"\`.\n\n`;
  return `# ${ruleId}

${about}
- Default severity: ${defaultLabel(rule)}
- Diagram types: ${docsScope}
- Docs: ${docsUrl}

${description}.
${
  examples
    ? `
## Incorrect

${fence(examples.incorrect)}

## Correct

${fence(examples.correct)}
`
    : ''
}
A project's config can change the severity, or turn the rule off, under \`rules\`; validate_mermaid reports the severity that applies. The same data as \`mermaid-lint explain ${ruleId}\` and the explain_rule tool.
`;
}

/**
 * One rule's documentation as Markdown: what the `mermaid-lint://rules/<id>`
 * resource holds. The data is core's `explainRule`, as the `explain_rule`
 * tool returns it.
 *
 * @param ruleId - A rule id.
 * @returns The rule's id, default severity, diagram types, description and
 *   examples.
 * @throws When `ruleId` is not a known rule; the message names the valid ids.
 * @public
 */
export function ruleDocument(ruleId: string): string {
  const [rule] = explainRules(ruleId).rules;
  return ruleMarkdown(rule);
}

/**
 * Every rule as a Markdown list, each linking to its own resource: what the
 * `mermaid-lint://rules` resource holds.
 *
 * @returns The index, in `ALL_RULE_IDS` order.
 * @public
 */
export function rulesIndexDocument(): string {
  const items = explainRules().rules.map(
    (rule) =>
      `- [${rule.ruleId}](${ruleUri(rule.ruleId)}) (${defaultLabel(rule)}; ${rule.docsScope}): ${rule.description}.`,
  );
  return `# mermaid-lint rules

The semantic rules mermaid-lint checks, beyond syntax errors (which carry the rule id \`mermaid\`). Each lists its default severity and the diagram types it checks; a project's config can change either severity or turn a rule off. Read one rule at \`${RULE_URI_TEMPLATE}\`.

${items.join('\n')}
`;
}
