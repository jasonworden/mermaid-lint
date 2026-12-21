import type {
  RuleContext,
  RuleDefinition,
  RuleTextEditor,
  TextSourceCode,
} from '@eslint/core';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  FIXABLE_RULE_IDS,
  type FenceMarker,
  type RuleId,
  explainRule,
  isFenceMarker,
  withRelated,
} from '@mermaid-lint/core';
import {
  diagnosticsFor,
  markActive,
  ruleFixesFor,
  syntaxFixesFor,
} from './lint.js';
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

/**
 * Where a finding is: its start, and its end when mermaid named a range (a
 * syntax error's offending text), so an editor underlines that text.
 */
function locOf(d: Diagnostic) {
  const start = { line: d.line, column: d.column };
  const { endLine, endColumn } = d;
  if (
    endLine === undefined ||
    endColumn === undefined ||
    endLine < d.line ||
    (endLine === d.line && endColumn <= d.column)
  ) {
    return start;
  }
  return { start, end: { line: endLine, column: endColumn } };
}

/**
 * The text of 1-indexed `line` in `text`, without its line break, and its
 * range, or `undefined` past the end.
 */
function lineAt(
  text: string,
  line: number,
): { current: string; range: [number, number] } | undefined {
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf('\n', start);
    if (next === -1) return undefined;
    start = next + 1;
  }
  let end = text.indexOf('\n', start);
  if (end === -1) end = text.length;
  if (end > start && text[end - 1] === '\r') end--;
  return { current: text.slice(start, end), range: [start, end] };
}

/**
 * How a rule's findings can be corrected:
 * - `'syntax'`: a syntax error carries its own corrected line
 *   (`Diagnostic.suggestion`). One `--fix` would write (`fixable`) is an
 *   ESLint fix; any other is one reading of what was meant, so it is an
 *   ESLint suggestion, for an editor to offer.
 * - `'rule'`: core has a fix for this rule's finding (`FIXABLE_RULE_IDS`),
 *   looked up by line.
 */
type Fixes = 'syntax' | 'rule' | undefined;

/** The codes `mermaid-warnings` is told to leave out, from its option. */
function ignoredCodes(context: RuleContext): ReadonlySet<string> {
  const options = context.options as [{ ignore?: string[] }?] | undefined;
  return new Set(options?.[0]?.ignore);
}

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
  docs: NonNullable<NonNullable<RuleDefinition['meta']>['docs']>,
  owns: (d: Diagnostic) => boolean,
  fixes: Fixes = undefined,
): RuleDefinition {
  return {
    meta: {
      type: id === 'syntax' ? 'problem' : 'suggestion',
      docs,
      schema: id === 'mermaid-warnings' ? IGNORE_SCHEMA : [],
      ...(fixes ? { fixable: 'code' as const } : {}),
      ...(fixes === 'syntax' ? { hasSuggestions: true } : {}),
    },
    create(context) {
      // Both entry points are text languages.
      const sourceCode = context.sourceCode as TextSourceCode;
      // Before any listener runs, so the shared pass knows every rule that
      // is on for this file.
      markActive(sourceCode, id);
      const ignored =
        id === 'mermaid-warnings' ? ignoredCodes(context) : undefined;
      const report = (
        diagnostics: Diagnostic[],
        kind: 'diagram' | 'fence' | 'markdown',
        fences: FenceMarker[] | undefined,
      ) => {
        const own = diagnostics.filter(
          (d) =>
            owns(d) &&
            !(
              ignored !== undefined &&
              isMermaidWarning(d) &&
              ignored.has(d.ruleId.slice('mermaid/'.length))
            ),
        );
        if (own.length === 0) return;
        const { text } = sourceCode;
        const ruleFixes =
          fixes === 'rule'
            ? ruleFixesFor(id as RuleId, context.filename, text, kind, fences)
            : undefined;
        const syntaxFixes =
          fixes === 'syntax' && own.some((d) => d.fixable === true)
            ? syntaxFixesFor(context.filename, text, kind, fences)
            : undefined;
        for (const d of own) {
          // Whether `--fix` may write the correction, and the lines it is:
          // a rule's fix for the finding's line, every syntax fix of the
          // diagram a fixable syntax error is in, or the one corrected line
          // a syntax error carries.
          const writes = fixes === 'rule' || d.fixable === true;
          const corrected =
            fixes === 'syntax' ? d.suggestion : ruleFixes?.get(d.line)?.fixed;
          const block =
            d.fixable === true ? syntaxFixes?.get(d.line)?.block : undefined;
          const lines: [number, string][] =
            block !== undefined && syntaxFixes !== undefined
              ? [...syntaxFixes]
                  .filter(([, lineFix]) => lineFix.block === block)
                  .map(([n, lineFix]) => [n, lineFix.fixed])
              : corrected === undefined
                ? []
                : [[d.line, corrected]];
          const edits = lines.flatMap(([n, fixed]) => {
            const line = lineAt(text, n);
            return line && line.current !== fixed
              ? [{ range: line.range, fixed }]
              : [];
          });
          const fix =
            edits.length === 0
              ? undefined
              : (fixer: RuleTextEditor) =>
                  edits.map((edit) =>
                    fixer.replaceTextRange(edit.range, edit.fixed),
                  );
          context.report({
            loc: locOf(d),
            message: messageOf(d),
            ...(fix && writes ? { fix } : {}),
            ...(fix && !writes
              ? {
                  suggest: [
                    {
                      desc: `Replace the line with \`${(corrected as string).trim()}\``,
                      fix,
                    },
                  ],
                }
              : {}),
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
            const kind =
              context.physicalFilename === context.filename
                ? 'diagram'
                : 'fence';
            report(
              diagnosticsFor(
                sourceCode,
                context.filename,
                sourceCode.text,
                kind,
                undefined,
              ),
              kind,
              undefined,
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
            'markdown',
            fences,
          );
        },
      };
    },
  };
}

/**
 * `mermaid-warnings`' one option: codes to leave out, as mermaid writes them
 * (`STYLE_UNKNOWN_NODE`). The CLI sets a code's severity in its `rules` map
 * (`"mermaid/STYLE_UNKNOWN_NODE": "off"`); ESLint's rules are a fixed list,
 * so here it is an option of the rule that reports every code.
 */
const IGNORE_SCHEMA = [
  {
    type: 'object',
    properties: {
      ignore: {
        type: 'array',
        items: { type: 'string', pattern: '^[A-Z][A-Z0-9_]*$' },
        uniqueItems: true,
      },
    },
    additionalProperties: false,
  },
] as const;

const FIXABLE = new Set<string>(FIXABLE_RULE_IDS);

const syntax = makeRule(
  'syntax',
  { description: 'Mermaid: the diagram must parse and render' },
  (d) => !SEMANTIC.has(d.ruleId) && !isMermaidWarning(d),
  'syntax',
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
          { description, url: docsUrl },
          id === 'mermaid-warnings'
            ? (d) => d.ruleId === id || isMermaidWarning(d)
            : (d) => d.ruleId === id,
          FIXABLE.has(id) ? 'rule' : undefined,
        ),
      ];
    }),
  ),
};
