import type { RuleDefinition, TextSourceCode } from '@eslint/core';
import { ALL_RULE_IDS, type Diagnostic, explainRule } from '@mermaid-lint/core';
import { diagnosticsFor } from './lint.js';

// One ESLint rule per core check, as the markdownlint package has: `syntax`
// for mermaid's own verdict and every finding no semantic rule owns, and
// `<rule-id>` for each semantic rule. Every rule reads the same cached pass
// and reports the diagnostics it owns.

const SEMANTIC = new Set<string>(ALL_RULE_IDS);

function makeRule(
  meta: NonNullable<RuleDefinition['meta']>,
  owns: (d: Diagnostic) => boolean,
): RuleDefinition {
  return {
    meta,
    create(context) {
      return {
        Diagram() {
          // Both entry points are text languages.
          const sourceCode = context.sourceCode as TextSourceCode;
          const diagnostics = diagnosticsFor(
            sourceCode,
            context.filename,
            sourceCode.text,
            'diagram',
            undefined,
          );
          for (const d of diagnostics) {
            if (!owns(d)) continue;
            context.report({
              loc: { line: d.line, column: d.column },
              message: d.message,
            });
          }
        },
      };
    },
  };
}

const syntax = makeRule(
  {
    type: 'problem',
    docs: { description: 'Mermaid: the diagram must parse and render' },
    schema: [],
  },
  (d) => !SEMANTIC.has(d.ruleId),
);

/** `syntax`, then one rule per core rule id, named as core names it. */
export const rules: Record<string, RuleDefinition> = {
  syntax,
  ...Object.fromEntries(
    ALL_RULE_IDS.map((id) => {
      const { description, docsUrl } = explainRule(id);
      return [
        id,
        makeRule(
          {
            type: 'suggestion',
            docs: { description, url: docsUrl },
            schema: [],
          },
          (d) => d.ruleId === id,
        ),
      ];
    }),
  ),
};
