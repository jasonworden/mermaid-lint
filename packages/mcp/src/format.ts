import { type MermaidLintConfig, formatText } from '@mermaid-lint/core';
import { documentPath } from './validate.js';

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
 * The result of {@link formatMermaid}.
 *
 * @public
 */
export interface FormatResult {
  /** The whole formatted text: the input itself when nothing changed. */
  formatted: string;
  /** Whether `formatted` differs from the input. */
  changed: boolean;
}

/**
 * Lay out Mermaid source with core's formatter: the same `formatText` call
 * `mermaid-lint fmt` makes, with the same `fences` and indentation, so the
 * result is what `fmt --check` in the project's CI expects. Nothing is read
 * or written: the caller decides what to do with `formatted`.
 *
 * Only whitespace changes (indentation by block nesting, trailing
 * whitespace, blank-line runs), in flowchart, sequence and state diagrams;
 * the formatted text renders as the input does. No verdict is returned:
 * formatting cannot make a valid diagram invalid, so validate before or
 * after as usual.
 *
 * @param input - The source to format, and an indentation override.
 * @param config - A project's mermaid-lint config, already checked with
 *   core's `validateConfig`. Its `fences` decides which blocks are
 *   formatted and its `fmt.indent` the width, as for `mermaid-lint fmt`.
 * @returns The formatted text, and whether it changed.
 * @public
 */
export function formatMermaid(
  input: FormatInput,
  config: MermaidLintConfig = {},
): FormatResult {
  const { diagram } = input;
  const formatted = formatText(diagram, {
    path: documentPath(diagram, input.path),
    fences: config.fences,
    indent: input.indent ?? config.fmt?.indent,
  });
  return { formatted, changed: formatted !== diagram };
}
