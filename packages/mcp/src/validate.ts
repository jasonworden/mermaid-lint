import {
  type Diagnostic,
  type MermaidLintConfig,
  type MermaidSource,
  type ResolvedRules,
  extractMermaidBlocks,
  lintDocument,
  resolveRules,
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
  /**
   * The file the text is from, or will be written to. Only its extension is
   * used here, to decide how the text is read: `.mmd` or `.mermaid` is one whole diagram,
   * anything else is Markdown. The file is not read and need not exist. When
   * absent, the text is Markdown if it holds a fenced `mermaid` block and one
   * whole diagram otherwise.
   */
  path?: string;
  /**
   * Treat warnings as failures: `ok` is `false` when any are present.
   * Defaults to the config's `strict`, else `false`.
   */
  strict?: boolean;
}

/**
 * One diagram {@link validateMermaid} checked.
 *
 * @public
 */
export interface ValidatedDiagram {
  /**
   * The diagram type core detected: the keyword the diagram opens with
   * (`flowchart`, `sequenceDiagram`, …), or `unknown` for an empty diagram or
   * an unclosed fence. It is what `mermaid-lint --format json` reports as a
   * diagram's `type`.
   */
  type: string;
  /**
   * 1-indexed line of the text that was passed in where the diagram starts:
   * its opening fence in Markdown, line 1 for a bare diagram.
   */
  line: number;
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
  /**
   * How many diagrams were checked. `0` means the text was read as Markdown
   * and no `mermaid` block was recognized in it, so `ok` says nothing about
   * any diagram.
   */
  diagramCount: number;
  /** Each diagram that was checked, in document order. */
  diagrams: ValidatedDiagram[];
}

/**
 * The path that decides how `text` is read: `path` when the call gave one,
 * else `diagram.md` when the text holds a fenced `mermaid` block and
 * `diagram.mmd` (one whole diagram) when it does not. Only the extension
 * matters to core. Shared by every tool that reads a diagram, so they agree
 * on what the text is.
 *
 * @internal
 */
export function documentPath(text: string, path?: string): string {
  // Without a path, whether the text is Markdown is a fact about the text, so
  // it is decided with every fence marker. The config's `fences` then decides
  // which blocks are linted, as it does for a Markdown file the CLI scans.
  return (
    path ??
    (extractMermaidBlocks('diagram.md', text).length > 0
      ? 'diagram.md'
      : 'diagram.mmd')
  );
}

/**
 * Validate Mermaid source through core's shared lint path — the one the CLI
 * and every other adapter use — so the verdict and each diagnostic match what
 * `mermaid-lint` reports for the same text.
 *
 * With a `path`, its extension decides how the text is read, as it does for a
 * file the CLI scans. Without one, input holding a fenced `mermaid` block is
 * linted as Markdown and anything else is one whole diagram, exactly as a
 * `.mmd` file would be. Either way every line is a line of the text that was
 * passed in.
 *
 * Markdown in which no block is recognized is `ok`, like a file the CLI scans
 * and finds no diagram in; `diagramCount` is what tells that apart from a
 * diagram that passed.
 *
 * @param input - The source to validate, and whether warnings fail it.
 * @param config - A project's mermaid-lint config, already checked with
 *   core's `validateConfig`. Its `rules`, `semantic`, `fences` and `strict`
 *   apply as they do in the CLI; the default is the built-in rule severities.
 * @param mermaid - The `mermaid` the parser fallback runs: the project's, when
 *   the config opts in and the caller has checked the trust gate. Defaults to
 *   the bundled one.
 * @returns The verdict, its diagnostics split by severity, and the diagrams
 *   that were checked.
 * @public
 */
/**
 * The resolved rules a project's config sets, as every tool reads them: the
 * verdict's, and the rule-backed fixes' of `fix_mermaid` and `tidy_mermaid`.
 */
export function configRules(config: MermaidLintConfig): ResolvedRules {
  return resolveRules({
    rules: config.rules,
    semantic: config.semantic === false ? false : undefined,
  });
}

export async function validateMermaid(
  input: ValidateInput,
  config: MermaidLintConfig = {},
  mermaid?: MermaidSource,
): Promise<ValidateResult> {
  const { diagram } = input;
  const strict = input.strict ?? config.strict ?? false;
  const path = documentPath(diagram, input.path);
  const { blocks, document } = await lintDocument(
    path,
    diagram,
    { fences: config.fences, mermaid, render: config.render },
    configRules(config),
  );
  // The order `lintMarkdown` returns: each block's findings, then the
  // document's.
  const diagnostics = [...blocks.flatMap((b) => b.diagnostics), ...document];
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity === 'warning');
  return {
    ok: errors.length === 0 && !(strict && warnings.length > 0),
    errors,
    warnings,
    diagramCount: blocks.length,
    diagrams: blocks.map(({ block }) => ({
      type: block.type,
      line: block.line,
    })),
  };
}
