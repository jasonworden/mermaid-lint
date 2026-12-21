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
   * `validateMermaid`, only its extension is used here: `.mmd` or `.mermaid` is one whole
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
 * Only whitespace changes: indentation by block nesting in flowchart,
 * sequence, state, class, block, ER, C4 and requirement diagrams, and
 * trailing whitespace and blank-line runs in those and in the types with no
 * nesting (gantt, journey, pie, gitGraph, quadrant, XY, Sankey, packet,
 * architecture, radar); the formatted text renders as the input does. No verdict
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

/**
 * Whether text is laid out as {@link formatMermaid} would lay it out, as
 * `validate_mermaid` reports it.
 *
 * @public
 */
export interface FormatStatus {
  /**
   * `true` when `format_mermaid` would leave the text as it is, which is
   * when `mermaid-lint fmt --check` passes on it.
   */
  formatted: boolean;
  /** Present only when `formatted` is `false`: what to do about it. */
  formatHint?: string;
}

/** The hint `validate_mermaid` gives when the text is not formatted. */
export const FORMAT_HINT =
  "format_mermaid would change this text's layout (indentation, trailing whitespace, blank lines). Before saving, pass it through tidy_mermaid, which also makes fix_mermaid's fixes and returns the finished text as `mermaid-lint fix` writes it, or through format_mermaid for the layout alone, so it passes `mermaid-lint fmt --check`.";

/**
 * Whether {@link formatMermaid} would change `input`, without changing it:
 * the same `formatText` call, with the same `fences`, mode and indentation,
 * so it agrees with `mermaid-lint fmt --check`. A block the formatter leaves
 * unformatted (an off directive, unbalanced blocks) counts as formatted, as
 * it does for `fmt --check`.
 *
 * @param input - The source, and the `path` that decides how it is read.
 * @param config - The project's checked config; its `fences` and
 *   `fmt.indent` apply.
 * @returns `formatted`, and a hint naming `format_mermaid` when it is false.
 * @public
 */
export function formatStatus(
  input: Pick<FormatInput, 'diagram' | 'path'>,
  config: MermaidLintConfig = {},
): FormatStatus {
  const { changed } = formatMermaid(input, config);
  return changed
    ? { formatted: false, formatHint: FORMAT_HINT }
    : { formatted: true };
}
