import {
  FORMAT_SKIP_REASONS,
  type FormatChange,
  type FormatSkipReason,
  type MermaidLintConfig,
  formatTextWithReport,
} from '@mermaid-lint/core';
import { documentPath } from './validate.js';

export type { FormatChange };

/**
 * Input to {@link formatMermaid}.
 *
 * @public
 */
export interface FormatInput {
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
   * config's `fmt.indent`, else 4, as `mermaid-lint fmt` does.
   */
  indent?: number | 'tab';
}

/**
 * A Mermaid block {@link formatMermaid} left unformatted, as
 * `mermaid-lint fmt` notes it on stderr.
 *
 * @public
 */
export interface FormatSkipped {
  /** 1-based line of the block's opening fence; 1 for a whole diagram. */
  line: number;
  /** Why it was left alone: core's `FormatSkipReason`. */
  reason: FormatSkipReason;
  /** The reason in words, as `mermaid-lint fmt` prints it. */
  message: string;
}

/**
 * The result of {@link formatMermaid}.
 *
 * @public
 */
export interface FormatResult {
  /** The whole formatted text: the input itself when nothing changed. */
  formatted: string;
  /** Whether `formatted` differs from the input. */
  changed: boolean;
  /**
   * What changed, in order: at most one run per diagram, from its first
   * changed line to its last. Ranges are in input lines; replacing each with
   * its `lines`, last first, turns the input into `formatted`. Empty when
   * nothing changed.
   */
  changes: FormatChange[];
  /**
   * The blocks left as they were, though their diagram type is one the
   * formatter lays out: unbalanced blocks, an open string, a fenced block
   * lacking its fence's indentation or mixing CRLF and LF, or an unclosed
   * fence. Empty when every such block was laid out.
   */
  skipped: FormatSkipped[];
}

/**
 * Lay out Mermaid source with core's formatter: the same `formatText` call
 * `mermaid-lint fmt` makes, with the same `fences` and indentation, so the
 * result is what `fmt --check` in the project's CI expects. Nothing is read
 * or written: the caller decides what to do with `formatted`.
 *
 * Only whitespace changes (indentation by block nesting, trailing
 * whitespace, blank-line runs), in flowchart, sequence, state, class, block,
 * ER, C4 and requirement diagrams; the formatted text renders as the input does. No verdict
 * is returned: formatting cannot make a valid diagram invalid, so validate
 * before or after as usual. A diagram the formatter cannot lay out safely is left as
 * it is and listed in `skipped`, as the CLI notes it.
 *
 * @param input - The source to format, and an indentation override.
 * @param config - A project's mermaid-lint config, already checked with
 *   core's `validateConfig`. Its `fences` decides which blocks are
 *   formatted and its `fmt.indent` the width, as for `mermaid-lint fmt`.
 * @returns The formatted text, whether and where it changed, and the blocks
 *   skipped.
 * @public
 */
export function formatMermaid(
  input: FormatInput,
  config: MermaidLintConfig = {},
): FormatResult {
  const { diagram } = input;
  const {
    text: formatted,
    skipped,
    changes,
  } = formatTextWithReport(diagram, {
    path: documentPath(diagram, input.path),
    fences: config.fences,
    indent: input.indent ?? config.fmt?.indent,
  });
  return {
    formatted,
    changed: formatted !== diagram,
    changes,
    skipped: skipped.map(({ line, reason }) => ({
      line,
      reason,
      message: FORMAT_SKIP_REASONS[reason],
    })),
  };
}
