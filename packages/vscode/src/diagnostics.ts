import type { MermaidSource, RulesConfig } from '@mermaid-lint/core';
import { loadCore } from './core.js';

export type Severity = 'error' | 'warning';

/** All positions 0-indexed (VS Code Range convention). */
export interface MermaidDiagnostic {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  message: string;
  severity: Severity;
  /**
   * Other places in the same document that explain the finding (core's
   * `Diagnostic.related`), shown as VS Code's related information; absent
   * when there are none.
   */
  related?: MermaidRelated[];
}

/** A related location; positions 0-indexed, as in {@link MermaidDiagnostic}. */
export interface MermaidRelated {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  message: string;
}

export interface ComputeOptions {
  /** Run semantic checks (default true). When false, semantic warnings are dropped. */
  semantic?: boolean;
  /** Treat semantic warnings as errors (default false). */
  strict?: boolean;
  /**
   * Which code-fence markers to recognize. Defaults to both backtick and tilde
   * (CommonMark); restrict to e.g. `['backtick']` to ignore `~~~mermaid`.
   */
  fences?: ('backtick' | 'tilde')[];
  /**
   * Per-rule severity overrides (`'off'` | `'warn'` | `'error'`), layered over
   * the built-in defaults — the `rules` key from the project's mermaid-lint
   * config. Lets the editor enable off-by-default rules (e.g. `no-orphan-nodes`)
   * and tune severities, matching the CLI. Ignored when `semantic` is false.
   */
  rules?: RulesConfig;
  /**
   * Which `mermaid` gives the verdict. Defaults to the copy core bundles. A
   * project copy that cannot be loaded becomes one error on line 1, never a
   * silent fallback to the bundled copy.
   */
  mermaid?: MermaidSource;
  /**
   * The render check: also render every diagram mermaid 13 parses (the
   * config's `render`). Off by default.
   */
  render?: boolean;
}

/**
 * The message to show for `d`. A mermaid 13 warning's id (`mermaid/<CODE>`)
 * leads it: this host shows no rule id, and the id is what a `rules` entry
 * or a suppression directive names to act on that one code.
 */
const withId = (d: { ruleId: string; message: string }): string =>
  d.ruleId.startsWith('mermaid/') ? `${d.ruleId}: ${d.message}` : d.message;

function makeDiag(
  lines: string[],
  docLine1: number,
  col1: number | undefined,
  message: string,
  severity: Severity,
): MermaidDiagnostic {
  const line0 = Math.min(Math.max(docLine1, 1), lines.length) - 1;
  const lineText = lines[line0] ?? '';
  let startCol = col1 && col1 >= 1 ? col1 - 1 : 0;
  if (startCol > lineText.length) startCol = lineText.length;
  let endCol = lineText.length;
  if (endCol <= startCol) {
    // Empty/whole-line target — underline from start of line for visibility.
    startCol = 0;
    endCol = Math.max(lineText.length, 1);
  }
  return {
    startLine: line0,
    startCol,
    endLine: line0,
    endCol,
    message,
    severity,
  };
}

/**
 * A config problem (an invalid setting, or a project mermaid that cannot be
 * loaded) as the one diagnostic a document gets: an error on line 1, as the
 * CLI and MCP server stop with a config error rather than lint.
 */
export function configErrorDiagnostic(
  text: string,
  message: string,
): MermaidDiagnostic {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return makeDiag(
    lines,
    1,
    undefined,
    `mermaid-lint config error: ${message}`,
    'error',
  );
}

/**
 * The config error a document gets, scoped to documents with something to
 * lint: a `.mmd` file, or a Markdown file with at least one Mermaid block
 * (backtick or tilde fence; the config's own `fences` may be the invalid
 * setting, so the CommonMark default is used). A Markdown file with no
 * diagram gets none, so a bad config does not mark every note in the
 * workspace.
 */
export async function configErrorDiagnostics(
  path: string,
  text: string,
  message: string,
): Promise<MermaidDiagnostic[]> {
  const { extractMermaidBlocks } = await loadCore();
  if (extractMermaidBlocks(path, text).length === 0) return [];
  return [configErrorDiagnostic(text, message)];
}

export async function computeMermaidDiagnostics(
  path: string,
  text: string,
  options: ComputeOptions = {},
): Promise<MermaidDiagnostic[]> {
  const {
    semantic = true,
    strict = false,
    fences,
    rules,
    mermaid,
    render,
  } = options;
  const { lintMarkdown, resolveRules, SYNTAX_RULE_ID, MermaidSourceError } =
    await loadCore();
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // Layer the config's `rules` over the built-in defaults. `semantic: false`
  // resolves every rule (including the suppression meta-rules) to `off`, so
  // the adapter emits no warnings.
  const resolved = resolveRules({ rules, semantic });

  // `lintMarkdown`, not a per-block `blockToDiagnostics` loop: it runs the same
  // extract → validate → report path (returning document-absolute coordinates,
  // suppression directives honored) but adds the document-scope diagnostics no
  // single block can produce — a `<!-- mermaid-lint-disable-file -->` that is
  // malformed, names an unknown rule, or suppressed nothing anywhere in the
  // file. Those need every block's suppression state at once, so a per-block
  // caller can't surface them at all.
  let diagnostics: Awaited<ReturnType<typeof lintMarkdown>>;
  try {
    diagnostics = await lintMarkdown(
      path,
      text,
      {
        ...(fences && { fences }),
        ...(mermaid && { mermaid }),
        ...(render && { render }),
      },
      resolved,
    );
  } catch (err: unknown) {
    if (!(err instanceof MermaidSourceError)) throw err;
    return [configErrorDiagnostic(text, err.message)];
  }

  const out = diagnostics.map((d) => {
    // A syntax error is always an error; for everything else, a rule resolved
    // to `error` is always an error, and `strict` elevates the remaining
    // `warning`-severity findings to errors too.
    const severity: Severity =
      d.ruleId === SYNTAX_RULE_ID || d.severity === 'error' || strict
        ? 'error'
        : 'warning';
    const diag = makeDiag(lines, d.line, d.column, withId(d), severity);
    if (d.related !== undefined) {
      diag.related = d.related.map((r) => {
        const { startLine, startCol, endLine, endCol } = makeDiag(
          lines,
          r.line,
          r.column,
          r.message,
          severity,
        );
        return { startLine, startCol, endLine, endCol, message: r.message };
      });
    }
    return diag;
  });

  out.sort((a, b) => a.startLine - b.startLine || a.startCol - b.startCol);
  return out;
}

/**
 * Whether `path` names a file that is one whole diagram: core's
 * `isDiagramFile`, restated here because the extension's entry cannot import
 * core statically and needs the answer before core is loaded. A test holds
 * this list to core's `DIAGRAM_FILE_EXTENSIONS`.
 */
export function isDiagramFile(path: string): boolean {
  return path.endsWith('.mmd') || path.endsWith('.mermaid');
}
