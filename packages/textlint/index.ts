import {
  type Block,
  type Diagnostic,
  FIXABLE_RULE_IDS,
  type FormatOptions,
  type MermaidSetting,
  type RulesConfig,
  SYNTAX_RULE_ID,
  blockToDiagnostics,
  detectDiagramType,
  extractMermaidBlocks,
  fixBlockBody,
  formatText,
  isMermaidSetting,
  mermaidMajorOf,
  mermaidSource,
  parseFileDirectives,
  resolveRules,
  validateConfig,
  withRelated,
} from '@mermaid-lint/core';
import type {
  TextlintFixableRuleModule,
  TextlintRuleReporter,
} from '@textlint/types';

export interface Options {
  /** Report semantic warnings (duplicate ids, etc.) in addition to errors. */
  strict?: boolean;
  /**
   * Per-rule severity overrides (`'off'` | `'warn'` | `'error'`), layered over
   * the built-in defaults — e.g. `{ 'no-orphan-nodes': 'error' }` to enable an
   * off-by-default rule, or `{ 'no-self-loop': 'off' }` to silence one. Same
   * shape as the CLI's `rules` config key.
   */
  rules?: RulesConfig;
  /**
   * Also report each Mermaid block `mermaid-lint fmt` would change, at its
   * opening fence. Off by default. `true` uses `fmt`'s default indent of 4
   * spaces; `{ indent }` sets it (1 to 8 spaces, or `'tab'`), and should match
   * your `.mermaidlintrc` `fmt.indent`, which this rule does not read.
   * Report-only: `textlint --fix` never formats.
   */
  fmt?: boolean | FormatOptions;
  /**
   * Which `mermaid` gives the verdict when the fast parser rejects a diagram:
   * `'bundled'` (the default) is the copy this package ships, `'project'` is the
   * `mermaid` installed in the directory the linter runs from (the current
   * working directory when linting), so a diagram is checked against the
   * version your docs are rendered with. An unrecognized value is ignored. It
   * is not read from `.mermaidlintrc`. Linting throws if no usable project
   * `mermaid` is found.
   */
  mermaid?: MermaidSetting;
  /**
   * The render check: also render every diagram mermaid 13 parses, as a
   * renderer would, so a defect only a render finds (a gantt task with no
   * start) is an error, and render warnings with no position are reported at
   * the diagram's first line. Off by default; does nothing on mermaid 12. It
   * is not read from `.mermaidlintrc`.
   */
  render?: boolean;
}

/**
 * The message to show for `d`. A mermaid 13 warning's id (`mermaid/<CODE>`)
 * leads it: this host shows no rule id, and the id is what a `rules` entry
 * or a suppression directive names to act on that one code.
 */
const withId = (d: Diagnostic): string =>
  withRelated(
    d.ruleId.startsWith('mermaid/') ? `${d.ruleId}: ${d.message}` : d.message,
    d.related,
  );

/** The `fmt` option as formatter options, or `undefined` when it is off. */
function readFmt(fmt: Options['fmt']): FormatOptions | undefined {
  if (!fmt) return undefined;
  if (fmt === true) return {};
  const problem = validateConfig({ fmt });
  if (problem) throw new Error(`@mermaid-lint/textlint: ${problem}`);
  return fmt;
}

/**
 * The `mermaid` option, checked. An unknown value throws rather than falling
 * back to the bundled copy, which would lint with it while the user believes
 * their own `mermaid` decided.
 */
function readMermaid(mermaid: unknown): MermaidSetting | undefined {
  if (mermaid === undefined || isMermaidSetting(mermaid)) return mermaid;
  throw new Error(
    `@mermaid-lint/textlint: mermaid must be "bundled" or "project", got: ${JSON.stringify(mermaid)}`,
  );
}

/** The `render` option, checked: anything but a boolean throws. */
function readRender(render: unknown): boolean {
  const problem = validateConfig({ render } as { render?: boolean });
  if (problem) throw new Error(`@mermaid-lint/textlint: ${problem}`);
  return render === true;
}

/**
 * textlint rule that validates Mermaid code blocks. Unlike ESLint, textlint
 * awaits a Promise returned from a node handler, so the rule can run core's
 * async validator (mermaid.js) — see issue #39 for the ESLint limitation. Validation, semantic checks, and line mapping all come from the
 * shared `@mermaid-lint/core` Markdown adapter.
 *
 * The rule is also a textlint **fixer**: `textlint --fix` applies the same
 * mechanical, meaning-preserving corrections as the CLI's `--fix` (normalizing
 * `->` arrows, inserting missing sequence-message colons) via core's shared
 * `fixBlockBody`, and the corrections some semantic rules name (a blank after
 * a state note's `:`, a gantt `excludes` word, a keyword's case, a sequence
 * `link`'s `@`, a quadrant colour's `#`) where this rule reports them: the rule on in `rules`, at
 * `error` unless `strict`, and not suppressed. Other semantic findings are
 * never auto-changed, and the opt-in `fmt` report never carries a fix.
 */
const reporter: TextlintRuleReporter<Options> = (context, options = {}) => {
  const { Syntax, RuleError, report, fixer, getSource, locator, getFilePath } =
    context;
  const strict = options?.strict ?? false;
  const resolved = resolveRules({ rules: options?.rules });
  const fmt = readFmt(options?.fmt);
  // Read at lint time: the project is wherever the linter runs.
  const mermaid = mermaidSource(readMermaid(options?.mermaid), process.cwd());
  const render = readRender(options?.render);
  // textlint calls the reporter once per file and visits code blocks in
  // document order, so this tracks where the previous Mermaid block ended.
  let fmtFrom = 0;
  // Fences of another language that were left open above a `mermaid` fence,
  // by opening line; found once per file, on the first code block.
  let leftOpen: Map<number, Block> | undefined;

  return {
    [Syntax.CodeBlock](node) {
      // textlint's markdown AST exposes lang/value on code blocks, mirroring
      // mdast. Only Mermaid fences are our concern.
      const lang = (node as { lang?: string | null }).lang;
      if (lang !== 'mermaid') {
        // textlint parses a diagram swallowed by this block as part of it, so
        // no `mermaid` node exists to report on; core's extractor is what
        // notices. Reported only on a code block textlint itself found at
        // that line, so its reading of the document has the last word.
        leftOpen ??= new Map(
          extractMermaidBlocks(getFilePath() ?? '<text>', getSource())
            .filter((block) => block.hiddenFences)
            .map((block) => [block.line, block]),
        );
        const open = leftOpen.get(node.loc.start.line);
        if (!open) return;
        return blockToDiagnostics(open, resolved, { mermaid, render }).then(
          (diagnostics) => {
            for (const d of diagnostics) {
              if (d.severity !== 'error' && !strict) continue;
              report(
                node,
                new RuleError(withId(d), { padding: locator.at(0) }),
              );
            }
          },
        );
      }
      const body = (node as { value: string }).value;
      // getSource() with no argument returns the whole document, so file-scope
      // directives are computed once per block invocation (textlint has no
      // document-level hook here) but scan the full document each time.
      const fileDirectives = parseFileDirectives(getSource());

      if (fmt) {
        // Report-only, at the opening fence, and never with a `fix`:
        // formatting can change a block's line count. Whether the block would
        // change is core's call: `formatText` gets the document text since the
        // previous block ended, so the block is formatted (or left alone)
        // exactly as `mermaid-lint fmt` treats it in the whole file.
        const end = node.loc.end.line;
        const slice = getSource().split('\n').slice(fmtFrom, end).join('\n');
        fmtFrom = end;
        if (formatText(slice, fmt) !== slice) {
          report(
            node,
            new RuleError(
              'Mermaid: this diagram is not formatted (run `mermaid-lint fmt`)',
              { padding: locator.at(0) },
            ),
          );
        }
      }

      const block: Block = {
        path: getFilePath() ?? '<text>',
        line: node.loc.start.line,
        col: node.loc.start.column,
        body,
        type: detectDiagramType(body),
        fileDirectives,
      };

      // Returning the Promise makes textlint wait for async validation.
      return blockToDiagnostics(block, resolved, { mermaid, render }).then(
        (diagnostics) => {
          const nodeSource = getSource(node);
          const sourceLines = nodeSource.split('\n');

          // Build the mechanical autofix once per block. fixBlockBody is
          // line-count preserving, so swapping the corrected body back into the
          // node's source (the body is a unique literal substring of it) yields a
          // whole-node replacement that touches only diagram content — never the
          // fences or surrounding Markdown. The function replacer avoids `$`
          // being interpreted as a replacement pattern. If the body isn't a
          // literal substring (e.g. an oddly-indented fence), the swap is a no-op
          // and no fix is offered.
          // A rule-backed fix applies only where this rule reports: the rule
          // on in `rules`, at `error` unless `strict`, and not suppressed.
          const fixedBody = fixBlockBody(body, {
            rules: resolved,
            major: mermaidMajorOf(mermaid),
            errorsOnly: !strict,
            fileDirectives,
          });
          const newSource =
            fixedBody === body
              ? nodeSource
              : nodeSource.replace(body, () => fixedBody);
          const fixCommand =
            newSource === nodeSource
              ? undefined
              : fixer.replaceText(node, newSource);
          let fixAttached = false;

          for (const d of diagnostics) {
            if (d.severity !== 'error' && !strict) continue;

            // Diagnostics carry absolute document lines; convert to a character
            // index relative to this node's source (line 0 is the ```mermaid
            // fence) so textlint's locator can place the report precisely.
            const relLine = d.line - node.loc.start.line;
            let index = 0;
            for (let i = 0; i < relLine && i < sourceLines.length; i++) {
              index += sourceLines[i].length + 1;
            }
            index += Math.max(d.column - 1, 0);

            // Attach the autofix to the first finding a fix targets: a syntax
            // error, or a finding of a rule with a fix. Other findings carry
            // none.
            const attachFix =
              fixCommand &&
              !fixAttached &&
              (d.ruleId === SYNTAX_RULE_ID ||
                (FIXABLE_RULE_IDS as readonly string[]).includes(d.ruleId));
            if (attachFix) fixAttached = true;
            report(
              node,
              new RuleError(withId(d), {
                padding: locator.at(index),
                ...(attachFix ? { fix: fixCommand } : {}),
              }),
            );
          }

          // A fixable block whose validator surfaced no carryable error (rare):
          // report a dedicated fixable finding so `--fix` still corrects it.
          if (fixCommand && !fixAttached) {
            report(
              node,
              new RuleError(
                'Mermaid: auto-fixable syntax issue (run with --fix)',
                { padding: locator.at(0), fix: fixCommand },
              ),
            );
          }
        },
      );
    },
  };
};

// A fixable textlint rule exports `{ linter, fixer }` (same reporter for both);
// `textlint --fix` runs the `fixer` entry and applies the `fix` descriptors.
export default {
  linter: reporter,
  fixer: reporter,
} satisfies TextlintFixableRuleModule<Options>;
