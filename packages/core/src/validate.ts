import type { Block } from './extract.js';
import { host } from './host.js';
import {
  type MermaidWarning,
  mermaidWarningFindings,
  runMermaid,
  runMermaidSync,
} from './mermaid-backend.js';
import {
  BUNDLED,
  type MermaidHandle,
  type MermaidSource,
} from './mermaid-types.js';
import { type ResolvedRules, RULE_DEFAULTS } from './rules.js';
import {
  checkSemantics,
  inLineOrder,
  type SemanticRelated,
  type SemanticWarning,
} from './semantic/index.js';
import { ABSENCE_RULES } from './semantic/registry.js';
import { buildSuppressionIndex, type SuppressionIndex } from './suppress.js';

export type { SemanticRelated, SemanticWarning };

/**
 * A syntax error from diagram validation, with an optional location relative to
 * the diagram body.
 *
 * @public
 */
export interface ValidationError {
  /**
   * Human-readable error message: mermaid's own, on one line, or core's for
   * a structural defect or an unknown diagram type. It cites no line, because
   * the position is carried in {@link ValidationError.line}, so a caller
   * printing it beside a file position may use it verbatim.
   */
  message: string;
  /**
   * The one corrected source line core is confident about, when it is
   * confident about one: the author's own line, rewritten. Quoted text, not
   * prose, so nothing may rewrite a number in it.
   */
  suggestion?: string;
  /** True when `--fix` writes exactly {@link ValidationError.suggestion}. */
  fixable?: boolean;
  /** 1-indexed line within the diagram body, when known. */
  line?: number;
  /** 1-indexed column within the diagram body, when known. */
  col?: number;
  /**
   * mermaid's own code for the defect: its first diagnostic's
   * (`UNCLOSED`, `UNEXPECTED`, `UNKNOWN_DIRECTION`), or the error's when it
   * carries no diagnostics (`UNSUPPORTED_DIAGRAM`). The codes are mermaid's,
   * an open set; a tool can key on one where the message may be reworded.
   * Absent for a structural error.
   */
  code?: string;
  /**
   * Where the offending text ends: the 1-indexed line and the
   * column just past its last character, in the diagram body. Present only
   * with {@link ValidationError.line} and {@link ValidationError.col}, and
   * only where mermaid named a range that starts there and is not empty.
   */
  endLine?: number;
  /** See {@link ValidationError.endLine}. */
  endCol?: number;
  /**
   * True when the error is a defect in the *document* rather than the diagram
   * — an unclosed fence or an empty block — so no diagram was ever parsed.
   *
   * Suppression directives deliberately do not apply to these. An unclosed
   * fence has no parseable body (its `body` is the `__UNCLOSED_FENCE__`
   * sentinel), so no in-diagram `%%` directive can reach it and a
   * `-disable-file mermaid` would be the only lever — a blunt one that would
   * hide a broken fence indefinitely. Suppressing "mermaid rejected this
   * diagram" should not also suppress "your Markdown never closed".
   */
  structural?: boolean;
}

/**
 * Outcome of {@link validateBlock}: either valid (with any semantic warnings)
 * or invalid (with the syntax error and any warnings collected so far).
 *
 * @public
 */
export type ValidationResult =
  | { ok: true; warnings: SemanticWarning[] }
  | { ok: false; error: ValidationError; warnings: SemanticWarning[] };

/**
 * Options for {@link validateWithMermaidJS} and {@link validateBlock}.
 *
 * @public
 */
export interface ValidateOptions {
  /**
   * Which `mermaid` gives the verdict (see `mermaidSource`). Defaults to the
   * copy core bundles; a project's must be the same major.
   */
  mermaid?: MermaidSource;
  /**
   * The render check: also render, with mermaid 13's `render`, every diagram
   * its `parse` accepts, so what only a render rejects (a gantt task with no
   * start) is the diagram's syntax error, and the warnings a render returns
   * with no position are reported. Off by default.
   */
  render?: boolean;
}

/**
 * mermaid's verdict on one diagram, with the warnings it returned for a
 * diagram that parses.
 */
type Verdict =
  | { ok: true; warnings?: readonly MermaidWarning[] }
  | { ok: false; error: ValidationError };

async function runMermaidValidation(
  body: string,
  source: MermaidSource,
  render = false,
): Promise<Verdict> {
  // A source that cannot load is the caller's problem to report, not a
  // verdict on this diagram, so the rejection passes through.
  const { mermaid } = await host().loadMermaid(source);
  return runMermaid(mermaid, body, { render });
}

/**
 * Validate raw diagram source with mermaid.js (the bundled mermaid unless
 * `options.mermaid` names a project's), the authoritative engine for error
 * location and final verdict. It needs no DOM.
 * Returns a syntax error without semantic warnings; use {@link validateBlock}
 * for the full pipeline.
 *
 * @param body - Raw Mermaid diagram source.
 * @param options - Which `mermaid` to parse with, and whether to render too
 *   (see {@link ValidateOptions}).
 * @returns `{ ok: true }` if mermaid.js parses it, else `{ ok: false, error }`.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function validateWithMermaidJS(
  body: string,
  options: ValidateOptions = {},
): Promise<{ ok: true } | { ok: false; error: ValidationError }> {
  const verdict = await runMermaidValidation(
    body,
    options.mermaid ?? BUNDLED,
    options.render,
  );
  // mermaid's warnings reach a caller as `mermaid-warnings` findings,
  // through `validateBlock`; this verdict stays a verdict.
  return verdict.ok ? { ok: true } : verdict;
}

/**
 * Keep an error's line inside the body. A `.mmd` file is parsed with its final
 * line breaks, so mermaid can place an end-of-input error (an unclosed
 * `subgraph`, say) on the empty line below the last one. No reader counts that
 * as a line of the file, and the same diagram in a fence is reported on its
 * last body line, so the position moves up to there.
 */
function withinBody(body: string, error: ValidationError): ValidationError {
  const last = body.split('\n').length;
  if ((error.line ?? 0) <= last) return error;
  return { ...error, line: last };
}

/**
 * Validate an extracted {@link Block} end to end: structural checks (unclosed /
 * empty fence), semantic warnings, then mermaid.js, whose verdict is final.
 *
 * By default that is the bundled mermaid, which parses every block itself.
 *
 * @param block - The block to validate.
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @param index - Suppression index to consult for semantic findings. Forwarded
 *   to {@link checkSemantics}.
 * @param options - Which `mermaid` gives the verdict, and whether to render
 *   too (see {@link ValidateOptions}). Structural defects are reported
 *   without loading it.
 * @returns A {@link ValidationResult} carrying the verdict and any warnings.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function validateBlock(
  block: Block,
  rules: ResolvedRules = RULE_DEFAULTS,
  index?: SuppressionIndex,
  options: ValidateOptions = {},
): Promise<ValidationResult> {
  const settled = structuralDefect(block);
  if (settled) return settled;

  // Loaded before the semantic pass, so an unusable source fails every
  // block.
  const source = options.mermaid ?? BUNDLED;
  await host().loadMermaid(source);
  const prepared = beforeParse(block, rules, index);
  return afterParse(
    prepared,
    await runMermaidValidation(prepared.parsed, source, options.render),
  );
}

/**
 * The synchronous twin of {@link validateBlock}, for hosts that cannot await
 * (an ESLint rule): the same structural checks, semantic pass and post-parse
 * steps, with a preloaded mermaid 13 as the only parser. It never asks the
 * host to load a mermaid. (The
 * semantic pass still reads `host().files`, for
 * `click-target-not-found`, as it does on the async path.)
 *
 * @param block - The block to validate.
 * @param rules - Resolved per-rule severities for the semantic pass.
 * @param index - Suppression index to consult for semantic findings.
 * @param handle - A mermaid 13 from `preloadMermaid`.
 * @internal
 */
export function validateBlockSync(
  block: Block,
  rules: ResolvedRules,
  index: SuppressionIndex | undefined,
  handle: MermaidHandle,
): ValidationResult {
  const settled = structuralDefect(block);
  if (settled) return settled;
  const prepared = beforeParse(block, rules, index);
  return afterParse(prepared, runMermaidSync(handle, prepared.parsed));
}

/** A block with no structural defect, ready for a parser. */
interface Prepared {
  block: Block;
  rules: ResolvedRules;
  /** The suppression index the semantic pass used, for mermaid's warnings. */
  index: SuppressionIndex;
  warnings: SemanticWarning[];
  /** The text a parser is handed. */
  parsed: string;
}

/**
 * The verdict on a block with a structural defect (an unclosed or empty
 * fence), which no parser is asked about, or `undefined` for any other block.
 */
function structuralDefect(block: Block): ValidationResult | undefined {
  const { body } = block;

  if (body === '__UNCLOSED_FENCE__' && block.hiddenFences) {
    const n = block.hiddenFences;
    return {
      ok: false,
      error: {
        message:
          n === 1
            ? 'this code fence is not closed before the `mermaid` fence below it, so that diagram is part of it: it does not render and is not checked'
            : `this code fence is not closed before the ${n} \`mermaid\` fences below it, so those diagrams are part of it: they do not render and are not checked`,
        structural: true,
      },
      warnings: [],
    };
  }
  if (body === '__UNCLOSED_FENCE__') {
    return {
      ok: false,
      error: {
        message: 'unclosed ```mermaid fence (no closing ``` found)',
        structural: true,
      },
      warnings: [],
    };
  }
  if (!body.trim()) {
    return {
      ok: false,
      error: { message: 'empty mermaid block', structural: true },
      warnings: [],
    };
  }
  return undefined;
}

/**
 * What {@link validateBlock} and {@link validateBlockSync} do before a parser
 * runs on a block with no structural defect: run the semantic pass, and
 * return the text it is handed.
 */
function beforeParse(
  block: Block,
  rules: ResolvedRules,
  index: SuppressionIndex | undefined,
): Prepared {
  const { body } = block;

  // Built here when the caller passed none, as `checkSemantics` would, so the
  // semantic pass and mermaid's warnings share one.
  const suppression =
    index ?? buildSuppressionIndex(body.split('\n'), block.fileDirectives);
  return {
    block,
    rules,
    index: suppression,
    warnings: checkSemantics(block, rules, suppression),
    // A `.mmd` file is parsed as written, final line breaks included: to some
    // grammars they are syntax (see `Block.trailingNewlines`). They add lines
    // only below the body, so every line the parsers report still indexes it.
    parsed: body + (block.trailingNewlines ?? ''),
  };
}

/**
 * What {@link validateBlock} and {@link validateBlockSync} do with the
 * parser's verdict: add mermaid's warnings to a diagram that parses, or keep
 * an error inside the body.
 */
function afterParse(prepared: Prepared, verdict: Verdict): ValidationResult {
  const { block, rules, index, warnings } = prepared;
  const body = block.body;
  if (verdict.ok) {
    return {
      ok: true,
      warnings: inLineOrder([
        ...warnings,
        ...mermaidWarningFindings(
          verdict.warnings ?? [],
          rules,
          index,
          warnings,
        ),
      ]),
    };
  }
  // To a rule that reads lines, a malformed slice looks like a missing one, so
  // a finding that something is missing counts only once mermaid has read the
  // whole diagram. By rule, not by `block.type`: an embedded diagram's findings
  // are here too.
  return {
    ok: false,
    error: withinBody(body, verdict.error),
    warnings: warnings.filter((w) => !ABSENCE_RULES.has(w.rule)),
  };
}
