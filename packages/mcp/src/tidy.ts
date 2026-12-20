import {
  FORMAT_SKIP_REASONS,
  type FormatChange,
  type MermaidLintConfig,
  type MermaidSource,
  fixAndFormat,
  mermaidMajorOf,
} from '@mermaid-lint/core';
import type { FormatSkipped } from './format.js';
import {
  type ValidateResult,
  configRules,
  documentPath,
  validateMermaid,
} from './validate.js';

/**
 * Input to {@link tidyMermaid}.
 *
 * @public
 */
export interface TidyInput {
  /**
   * Mermaid source: a bare diagram, or Markdown containing one or more
   * fenced `mermaid` blocks.
   */
  diagram: string;
  /**
   * The file the text is from, or will be written to. As in
   * `validateMermaid`, only its extension is used here: `.mmd` is one whole
   * diagram, anything else is Markdown. The file is neither read nor written.
   */
  path?: string;
  /**
   * One level of indentation: 1 to 8 spaces, or `'tab'`. Defaults to the
   * config's `fmt.indent`, else 4, as `mermaid-lint fix` does.
   */
  indent?: number | 'tab';
  /**
   * Whether warnings fail the `validation` of the result. Defaults to the
   * config's `strict`, else `false`. It changes no fix and no layout.
   */
  strict?: boolean;
}

/**
 * The result of {@link tidyMermaid}.
 *
 * @public
 */
export interface TidyResult {
  /**
   * The whole fixed and formatted text, as `mermaid-lint fix` writes it: the
   * input itself when nothing changed.
   */
  text: string;
  /** Whether `text` differs from the input. */
  changed: boolean;
  /**
   * What changed, in order, as `formatMermaid` reports it: ranges are in
   * input lines, and replacing each with its `lines`, last first, turns the
   * input into `text`. The fixes are included. Empty when nothing changed.
   */
  changes: FormatChange[];
  /**
   * The blocks left unformatted, as `formatMermaid` lists them. Their fixes
   * are still made.
   */
  skipped: FormatSkipped[];
  /**
   * `validateMermaid`'s verdict on `text`, so one call says whether the
   * result is valid. Errors only a person can fix remain here.
   */
  validation: ValidateResult;
}

/**
 * Fix and format Mermaid source in one call: core's `fixAndFormat`, the
 * function `mermaid-lint fix` calls, with the same `fences` and indentation.
 * So the mechanical fixes `fixMermaid` makes come first, then the layout
 * `formatMermaid` makes, and the result is what `mermaid-lint fix` writes.
 * Nothing is read or written: the caller decides what to do with `text`.
 *
 * @param input - The source, an indentation override, and whether warnings
 *   fail the verdict.
 * @param config - A project's mermaid-lint config, already checked with
 *   core's `validateConfig`. Its `fences` decides which blocks are fixed and
 *   formatted and its `fmt.indent` the width, as for `mermaid-lint fix`; the
 *   rest applies to `validation` only.
 * @param mermaid - The `mermaid` `validation` runs, as for
 *   {@link validateMermaid}. Fixing and formatting never parse.
 * @returns The final text, where it changed, the blocks left unformatted,
 *   and the verdict on the text.
 * @public
 */
export async function tidyMermaid(
  input: TidyInput,
  config: MermaidLintConfig = {},
  mermaid?: MermaidSource,
): Promise<TidyResult> {
  const { diagram, strict } = input;
  const path = documentPath(diagram, input.path);
  const { text, changes, skipped } = fixAndFormat(diagram, {
    path,
    fences: config.fences,
    indent: input.indent ?? config.fmt?.indent,
    rules: configRules(config),
    major: mermaidMajorOf(mermaid),
  });
  return {
    text,
    changed: text !== diagram,
    changes,
    skipped: skipped.map(({ line, reason }) => ({
      line,
      reason,
      message: FORMAT_SKIP_REASONS[reason],
    })),
    validation: await validateMermaid(
      { diagram: text, path, strict },
      config,
      mermaid,
    ),
  };
}
