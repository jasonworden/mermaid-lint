import type { RuleContext, RuleDefinition, TextSourceCode } from '@eslint/core';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  type FenceMarker,
  explainRule,
  isFenceMarker,
  withRelated,
} from '@mermaid-lint/core';
import { diagnosticsFor, markActive } from './lint.js';
import { ADD_PRELOAD, getHandle } from './state.js';

// One ESLint rule per core check, as the markdownlint package has: `syntax`
// for mermaid's own verdict and every finding no semantic rule owns, and
// `<rule-id>` for each semantic rule (`mermaid-warnings` for every mermaid 13
// warning code). Every rule reads the same cached pass
// and reports the diagnostics it owns.

const SEMANTIC = new Set<string>(ALL_RULE_IDS);

/**
 * Whether `d` is a mermaid 13 warning (`mermaid/<CODE>`). ESLint rules are a
 * fixed list, so `mermaid-warnings` reports every code, the code leading its
 * message.
 */
const isMermaidWarning = (d: Diagnostic): boolean =>
  d.ruleId.startsWith('mermaid/');

/**
 * What a rule reports for `d`: its message, after the code for a warning, and
 * then each related location as ` (line N: ...)`, since ESLint shows one
 * message per finding.
 */
const messageOf = (d: Diagnostic): string =>
  withRelated(
    isMermaidWarning(d)
      ? `${d.ruleId.slice('mermaid/'.length)}: ${d.message}`
      : d.message,
    d.related,
  );

/** Thrown when a Markdown file is linted before `preload()` has resolved. */
const MARKDOWN_NOT_READY = `mermaid-lint config error: ${ADD_PRELOAD}`;

/**
 * The fence kinds `settings["mermaid-lint"].fences` names, as core's `fences`
 * option takes them, or `undefined` when it is not set.
 *
 * @throws {Error} if it is set to anything else.
 */
function fencesSetting(context: RuleContext): FenceMarker[] | undefined {
  const settings = context.settings['mermaid-lint'] as
    | { fences?: unknown }
    | undefined;
  const fences = settings?.fences;
  if (fences === undefined) return undefined;
  if (!(Array.isArray(fences) && fences.every(isFenceMarker))) {
    throw new Error(
      'mermaid-lint config error: settings["mermaid-lint"].fences must be an array of "backtick" | "tilde"',
    );
  }
  return fences;
}

function makeRule(
  id: string,
  meta: NonNullable<RuleDefinition['meta']>,
  owns: (d: Diagnostic) => boolean,
): RuleDefinition {
  return {
    meta,
    create(context) {
      // Both entry points are text languages.
      const sourceCode = context.sourceCode as TextSourceCode;
      // Before any listener runs, so the shared pass knows every rule that
      // is on for this file.
      markActive(sourceCode, id);
      const report = (diagnostics: Diagnostic[]) => {
        for (const d of diagnostics) {
          if (!owns(d)) continue;
          context.report({
            loc: { line: d.line, column: d.column },
            message: messageOf(d),
          });
        }
      };
      // One listener, for the language the file is in: ESLint registers
      // every listener every rule returns, per file, so a second one that
      // never fires is a cost on every file. The language is told apart by
      // its root node, not by `instanceof`: with two installed copies of the
      // plugin, the language may come from the other copy, and a rule that
      // missed it would pass the file unchecked.
      if (
        (sourceCode.ast as { type?: unknown } | undefined)?.type === 'Diagram'
      ) {
        return {
          // This plugin's language: the whole file is one diagram. Its
          // `parse` has already failed the file if `preload()` has not
          // resolved. A processor's virtual file is named apart from the
          // file on disk.
          Diagram() {
            report(
              diagnosticsFor(
                sourceCode,
                context.filename,
                sourceCode.text,
                context.physicalFilename === context.filename
                  ? 'diagram'
                  : 'fence',
                undefined,
              ),
            );
          },
        };
      }
      return {
        // `@eslint/markdown`'s language: core lints the mermaid fences in the
        // whole document, as the CLI does.
        root() {
          const fences = fencesSetting(context);
          // A thrown error fails the run. A reported message would take the
          // severity of whichever rule ran first, so a warn-only config
          // would exit 0 with nothing checked.
          if (getHandle() === undefined) throw new Error(MARKDOWN_NOT_READY);
          report(
            diagnosticsFor(
              sourceCode,
              context.filename,
              sourceCode.text,
              'markdown',
              fences,
            ),
          );
        },
      };
    },
  };
}

const syntax = makeRule(
  'syntax',
  {
    type: 'problem',
    docs: { description: 'Mermaid: the diagram must parse and render' },
    schema: [],
  },
  (d) => !SEMANTIC.has(d.ruleId) && !isMermaidWarning(d),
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
          id,
          {
            type: 'suggestion',
            docs: { description, url: docsUrl },
            schema: [],
          },
          id === 'mermaid-warnings'
            ? (d) => d.ruleId === id || isMermaidWarning(d)
            : (d) => d.ruleId === id,
        ),
      ];
    }),
  ),
};
