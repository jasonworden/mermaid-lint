import {
  type Block,
  type Diagnostic,
  type FormatOptions,
  type MermaidSetting,
  type RulesConfig,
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
import type { Code, Root } from 'mdast';
import { lintRule } from 'unified-lint-rule';
import { visit } from 'unist-util-visit';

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
   * your `.mermaidlintrc` `fmt.indent`, which this plugin does not read.
   * Report-only: {@link remarkMermaidFix} never formats.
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
  if (problem) throw new Error(`remark-lint:mermaid: ${problem}`);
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
    `remark-lint:mermaid: mermaid must be "bundled" or "project", got: ${JSON.stringify(mermaid)}`,
  );
}

/** The `render` option, checked: anything but a boolean throws. */
function readRender(render: unknown): boolean {
  const problem = validateConfig({ render } as { render?: boolean });
  if (problem) throw new Error(`remark-lint:mermaid: ${problem}`);
  return render === true;
}

const remarkLintMermaid = lintRule<Root, Options>(
  {
    origin: 'remark-lint:mermaid',
    url: 'https://github.com/jasonworden/mermaid-lint',
  },
  async (tree: Root, file, options: Options = {}) => {
    const { strict = false, rules } = options;
    const resolved = resolveRules({ rules });
    const fmt = readFmt(options.fmt);
    // Read at lint time: the project is wherever the linter runs.
    const mermaid = mermaidSource(readMermaid(options.mermaid), process.cwd());
    const render = readRender(options.render);
    const source = String(file.value ?? '');
    const sourceLines = source.split('\n');
    let fmtFrom = 0; // 0-based start of the text since the last block ended
    const tasks: Promise<void>[] = [];
    // Parsed once per document (not per block) — file-scope directives apply
    // to every Mermaid block in the file.
    const fileDirectives = parseFileDirectives(source);

    // Fences of another language that were left open above a `mermaid`
    // fence, by opening line. remark parses the swallowed diagram as part of
    // that code block, so no `mermaid` node exists to report on; core's
    // extractor is what notices. A finding is reported only where remark also
    // has a code block starting on that line, so remark's reading of the
    // document (HTML comments, indented code) has the last word.
    const path = file.path ?? '<stdin>';
    const leftOpen = new Map(
      extractMermaidBlocks(path, source)
        .filter((block) => block.hiddenFences)
        .map((block) => [block.line, block]),
    );
    const reportAll = (block: Block): Promise<void> =>
      blockToDiagnostics(block, resolved, { mermaid, render }).then(
        (diagnostics) => {
          for (const d of diagnostics) {
            // Syntax errors always report; semantic warnings only in strict mode.
            if (d.severity === 'error' || strict) {
              file.message(
                withId(d),
                { line: d.line, column: d.column },
                'remark-lint:mermaid',
              );
            }
          }
        },
      );

    visit(tree, 'code', (node: Code) => {
      if (!node.position) return;
      if (node.lang !== 'mermaid') {
        const open = leftOpen.get(node.position.start.line);
        if (open) tasks.push(reportAll(open));
        return;
      }
      if (fmt) {
        // Report-only, at the opening fence. Whether the block would change is
        // core's call: `formatText` gets the document text since the previous
        // block ended, so the block is formatted (or left alone) exactly as
        // `mermaid-lint fmt` treats it in the whole file.
        const end = node.position.end.line;
        const slice = sourceLines.slice(fmtFrom, end).join('\n');
        fmtFrom = end;
        if (formatText(slice, fmt) !== slice) {
          file.message(
            'Mermaid: this diagram is not formatted (run `mermaid-lint fmt`)',
            {
              line: node.position.start.line,
              column: node.position.start.column,
            },
            'remark-lint:mermaid',
          );
        }
      }
      // Build a block from the mdast node and hand it to core's shared adapter,
      // which validates and returns diagnostics with absolute document
      // coordinates. node.position.start.line is the ```mermaid fence line.
      const block: Block = {
        path,
        line: node.position.start.line,
        col: node.position.start.column,
        body: node.value,
        type: detectDiagramType(node.value),
        fileDirectives,
      };
      tasks.push(reportAll(block));
    });

    await Promise.all(tasks);
  },
);

export default remarkLintMermaid;

/**
 * Options for {@link remarkMermaidFix}: the lint rule's `strict`, `rules` and
 * `mermaid`, so a rule-backed fix applies only where the lint rule reports
 * (a rule that runs on one mermaid major only fixes only there).
 */
export type FixOptions = Pick<Options, 'strict' | 'rules' | 'mermaid'>;

/**
 * remark **fix** transformer for Mermaid blocks.
 *
 * Unlike {@link remarkLintMermaid} (which only reports), this is a plain
 * unified transformer that mutates the tree: it rewrites the body of every
 * `mermaid` code block in place via core's {@link fixBlockBody} — normalizing
 * flowchart/graph arrows (`->` → `-->`) and inserting missing sequence-message
 * colons, the same mechanical set `mermaid-lint --fix` applies, and the
 * corrections some semantic rules name (core's `FIXABLE_RULE_IDS`). A
 * rule-backed fix applies only where the lint rule would report it with the
 * same options: the rule is on in `rules`, at `error` unless `strict` is set
 * (the lint rule reports warnings only in strict mode), and no suppression
 * directive covers the line.
 *
 * remark has no lint-fixer API, so a "fix" can only take effect when remark
 * serializes the tree — i.e. when run with `remark --output` (or any pipeline
 * ending in `.stringify`). In pure-lint mode it is inert. Because `--output`
 * already round-trips the whole document through `remark-stringify`, this
 * introduces no new reformatting: it only changes the Mermaid fence bodies
 * within a serialization that was already going to happen.
 *
 * Compose it alongside the lint rule, with the same `strict` and `rules`, to
 * both report and fix:
 * `remark().use(remarkLintMermaid, opts).use(remarkMermaidFix, opts)`.
 *
 * The fix is mechanical-only; it never alters diagram meaning (other semantic
 * findings are left untouched) and is a no-op on valid or non-mermaid blocks.
 * It never formats either: the lint rule's `fmt` option only reports, because
 * formatting can change a block's line count.
 */
export function remarkMermaidFix(options: FixOptions = {}) {
  const rules = resolveRules({ rules: options.rules });
  const errorsOnly = !(options.strict ?? false);
  return (tree: Root, file: { value?: unknown }): void => {
    const fileDirectives = parseFileDirectives(String(file.value ?? ''));
    // Read at run time, as the lint rule reads it.
    const major = mermaidMajorOf(
      mermaidSource(readMermaid(options.mermaid), process.cwd()),
    );
    visit(tree, 'code', (node: Code) => {
      if (node.lang !== 'mermaid') return;
      node.value = fixBlockBody(node.value, {
        rules,
        major,
        errorsOnly,
        fileDirectives,
      });
    });
  };
}
