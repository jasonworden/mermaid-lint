import {
  type Diagnostic,
  extractMermaidBlocks,
  lintMarkdown,
} from '@mermaid-lint/core';

/**
 * Input to {@link validateMermaid}.
 *
 * @public
 */
export interface ValidateInput {
  /**
   * Mermaid source: a bare diagram, or Markdown containing one or more
   * fenced `mermaid` blocks.
   */
  diagram: string;
  /** Treat warnings as failures: `ok` is `false` when any are present. */
  strict?: boolean;
}

/**
 * The result of {@link validateMermaid}.
 *
 * @public
 */
export interface ValidateResult {
  /** `true` when there are no errors (and, under `strict`, no warnings). */
  ok: boolean;
  /** Syntax errors, plus semantic rules whose severity is `error`. */
  errors: Diagnostic[];
  /** Semantic findings: the diagram parses but likely renders wrong. */
  warnings: Diagnostic[];
}

/**
 * Validate Mermaid source through core's shared lint path — the one the CLI
 * and every other adapter use — so the verdict and each diagnostic match what
 * `mermaid-lint` reports for the same text.
 *
 * Input holding a fenced `mermaid` block is linted as Markdown; anything else
 * is one whole diagram, exactly as a `.mmd` file would be. Either way every
 * line is a line of the text that was passed in.
 *
 * @param input - The source to validate, and whether warnings fail it.
 * @returns The verdict and its diagnostics, split by severity.
 * @public
 */
export async function validateMermaid(
  input: ValidateInput,
): Promise<ValidateResult> {
  const { diagram, strict = false } = input;
  const path =
    extractMermaidBlocks('diagram.md', diagram).length > 0
      ? 'diagram.md'
      : 'diagram.mmd';
  const diagnostics = await lintMarkdown(path, diagram);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity === 'warning');
  return {
    ok: errors.length === 0 && !(strict && warnings.length > 0),
    errors,
    warnings,
  };
}
