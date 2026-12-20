import {
  type Block,
  type ExtractOptions,
  bodyLineToFileLine,
  extractMermaidBlocks,
} from './extract.js';
import { isDiagramFile } from './fences.js';
import { type BlockFixOptions, fixBlockBody } from './fix.js';
import { typeBelowMisplacedFrontmatter } from './header.js';
import type { MermaidHandle, MermaidSource } from './mermaid-types.js';
import {
  REMOVED_RULES,
  RULE_DEFAULTS,
  type RemovedRule,
  type ResolvedRules,
  type RuleId,
  removedRuleMessage,
} from './rules.js';
import {
  type Directive,
  SYNTAX_RULE_ID,
  type SuppressionIndex,
  buildSuppressionIndex,
  parseFileDirectives,
  unusedFileDirectives,
} from './suppress.js';
import {
  type ValidateOptions,
  type ValidationResult,
  validateBlock,
  validateBlockSync,
} from './validate.js';

/**
 * Options for {@link lintDocument} and {@link lintMarkdown}: which fences to
 * read, which `mermaid` gives the verdict, and whether to render too.
 *
 * @public
 */
export interface LintOptions extends ExtractOptions {
  /**
   * Which `mermaid` gives the verdict (see `mermaidSource`). Defaults to the
   * copy core bundles.
   */
  mermaid?: MermaidSource;
  /**
   * The render check (see `ValidateOptions.render`): render every diagram
   * mermaid 13 parses. Off by default.
   */
  render?: boolean;
}

/**
 * Diagnostic severity: a syntax `error` or a semantic `warning`.
 *
 * @public
 */
export type Severity = 'error' | 'warning';

/**
 * A normalized diagnostic with absolute (document-relative) coordinates.
 *
 * This is the single shape every Markdown integration (markdownlint, remark,
 * textlint, …) consumes, so they all share one extract → validate → report
 * path instead of each re-deriving line mapping and error shaping.
 *
 * @public
 */
export interface Diagnostic {
  /** 1-indexed line in the source document. */
  line: number;
  /** 1-indexed column in the source document. */
  column: number;
  /**
   * Human-readable message (no rule-id prefix; see `ruleId`). For a syntax
   * error this is `ValidationError.message` verbatim: it cites no line, so
   * there is nothing to map.
   */
  message: string;
  /**
   * The one corrected source line core is confident about, when it is
   * confident about one: the author's own line, rewritten. Never line-mapped:
   * a number in it is something the author typed.
   */
  suggestion?: string;
  /** True when `--fix` writes exactly {@link Diagnostic.suggestion}. */
  fixable?: boolean;
  /**
   * mermaid 13's own code for a syntax error's defect (`UNCLOSED`,
   * `UNKNOWN_DIRECTION`, `UNSUPPORTED_DIAGRAM`): an open set, mermaid's. See
   * `ValidationError.code`.
   */
  code?: string;
  /**
   * Where a syntax error's offending text ends, when mermaid 13 named a
   * range: the 1-indexed file line, and the column just past its last
   * character, counted as {@link Diagnostic.column} is.
   */
  endLine?: number;
  /** See {@link Diagnostic.endLine}. */
  endColumn?: number;
  /** Stable id: `'mermaid'` for syntax errors, else the semantic rule name. */
  ruleId: string;
  severity: Severity;
  /**
   * Other places that explain the finding, in document coordinates, such as
   * where a repeated name was first declared (see `SemanticWarning.related`).
   * Only a mermaid 13 warning (`mermaid/<CODE>`) has any; absent when there
   * are none. A note, not a finding: it is never counted.
   */
  related?: DiagnosticRelated[];
}

/**
 * A place a {@link Diagnostic} points to besides its own.
 *
 * @public
 */
export interface DiagnosticRelated {
  /** 1-indexed line in the source document. */
  line: number;
  /** 1-indexed column in the source document. */
  column: number;
  /** One sentence, on one line. */
  message: string;
}

/**
 * `message` with each related location appended as ` (line N: <message>)`,
 * for a host that shows one message per finding and no related locations
 * (ESLint, markdownlint, remark, textlint, the test runners). `N` is the
 * document line.
 *
 * @param message - The finding's message, as the host shows it.
 * @param related - The finding's {@link Diagnostic.related}.
 * @public
 */
export function withRelated(
  message: string,
  related: readonly DiagnosticRelated[] | undefined,
): string {
  if (related === undefined) return message;
  return related.reduce(
    (text, r) => `${text} (line ${r.line}: ${r.message})`,
    message,
  );
}

/**
 * Map a body-relative line to its absolute document line.
 *
 * Adds the one case {@link bodyLineToFileLine} does not cover: a structural
 * error (unclosed/empty fence) carries no body line, and is reported at the
 * block's opener instead.
 *
 * @internal
 */
function toAbsLine(block: Block, relLine: number | undefined): number {
  if (relLine === undefined) return block.line;
  return bodyLineToFileLine(block, relLine);
}

/** Which scope a `directiveDiagnostics` pass is reporting for. */
type DirectiveScope = 'body' | 'file';

/**
 * `suppression-unused` wording, scaled to the scope that found it: a body
 * directive suppressed nothing in its own diagram, a file directive nothing in
 * the whole document.
 *
 * The hedging is deliberate and shared: a directive naming a rule that is
 * `off` in config, or that applies to no diagram type present, is never
 * queried and so looks unused. Both scopes say "may" rather than claiming the
 * directive is definitely stale — building them from one template is what
 * keeps that caveat identical in both.
 */
function unusedMessage(scope: DirectiveScope): string {
  const where = scope === 'file' ? 'in this document' : 'here';
  const applies =
    scope === 'file' ? 'any diagram type here' : 'this diagram type';
  return `suppression directive suppressed nothing ${where}; the named rule may be off, may not apply to ${applies}, or the directive may simply no longer be needed`;
}

/**
 * One diagnostic per directive problem, plus one per directive that never
 * suppressed anything, each reported at the directive's own line (mapped
 * through `toLine`).
 *
 * The meta-rules this reports (`suppression-unknown-rule`, `suppression-unused`,
 * `suppression-malformed`) are themselves suppressible — see
 * `RULE_IDS_EXCLUDED_FROM_ALL`'s doc comment in suppress.ts: naming one
 * explicitly (they're excluded from the `all` wildcard) quiets it. Routing
 * through `suppression.isSuppressed` here is what makes that real, and the
 * query marks the suppressing directive used so it doesn't also show up as
 * `suppression-unused`. A directive that is itself malformed is already
 * inert to `isSuppressed` (problem-carrying directives never match), so it
 * still cannot suppress the diagnostic reporting its own malformedness even
 * if it names the relevant meta-rule.
 *
 * `getUnused` is a thunk, not a plain array: `SuppressionIndex.unused()`
 * reflects which directives were queried so far, and the problem-reporting
 * loop below can itself mark a directive used (a directive naming
 * `suppression-unknown-rule` etc. gets queried via `isSuppressed`). Passing
 * an already-evaluated array would race that - JS evaluates call arguments
 * before the function body runs, so `unused()` must be called from inside
 * this function, after the problem loop, not by the caller beforehand.
 *
 * `scope` selects the `suppression-unused` wording (see {@link unusedMessage});
 * it covaries with `toLine` and `column`, which are already per-scope.
 */
function directiveDiagnostics(
  directives: readonly Directive[],
  getUnused: () => readonly Directive[],
  suppression: SuppressionIndex,
  toLine: (directiveLine: number) => number,
  column: number,
  rules: ResolvedRules,
  scope: DirectiveScope,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const push = (ruleId: RuleId, line: number, message: string) => {
    if (suppression.isSuppressed(ruleId, line)) return;
    const severity = rules[ruleId];
    if (severity === 'off') return;
    out.push({
      line: toLine(line),
      column,
      message,
      ruleId,
      severity: severity === 'error' ? 'error' : 'warning',
    });
  };

  for (const d of directives) {
    // A removed rule is not a problem: the directive's other ids still work.
    for (const id of d.removed ?? []) {
      push(
        'suppression-unknown-rule',
        d.line,
        `${removedRuleMessage(id, REMOVED_RULES[id] as RemovedRule)}; delete it from this directive`,
      );
    }
    for (const p of d.problems) {
      switch (p.kind) {
        case 'unknown-rule':
          push(
            'suppression-unknown-rule',
            d.line,
            `unknown rule "${p.rule}" in suppression directive; the whole directive is inert, not just this id`,
          );
          break;
        case 'missing-reason':
          push(
            'suppression-malformed',
            d.line,
            'suppression directive needs a reason, e.g. `%% mermaid-lint-disable-next-line duplicate-ids: ids collide upstream`',
          );
          break;
        case 'empty-rules':
          push(
            'suppression-malformed',
            d.line,
            'suppression directive names no rules; list rule ids or use `all`',
          );
          break;
        case 'empty-directive':
          push(
            'suppression-malformed',
            d.line,
            'suppression directive has no rule ids and no reason, e.g. `%% mermaid-lint-disable-next-line duplicate-ids: ids collide upstream`',
          );
          break;
        case 'wrong-scope':
          push(
            'suppression-malformed',
            d.line,
            p.expected === 'file'
              ? `\`${p.keyword}\` only works as a Markdown HTML comment (\`<!-- ${p.keyword} <rules>: <reason> -->\`), not inside a \`%%\` diagram comment`
              : `\`${p.keyword}\` only works as a \`%%\` diagram comment (\`%% ${p.keyword} <rules>: <reason>\`), not inside an HTML comment`,
          );
          break;
        case 'unmatched-enable':
          push(
            'suppression-malformed',
            d.line,
            '`mermaid-lint-enable` has no matching `mermaid-lint-disable`',
          );
          break;
        case 'syntax-rule-at-line-scope':
          push(
            'suppression-malformed',
            d.line,
            `\`${SYNTAX_RULE_ID}\` can only be suppressed with -disable-diagram or -disable-file, not at line scope`,
          );
          break;
        default: {
          // Exhaustiveness guard: a new `DirectiveProblem` variant that isn't
          // handled above fails to compile here instead of silently falling
          // through to some other case's message.
          const exhaustive: never = p;
          throw new Error(
            `unhandled directive problem kind: ${JSON.stringify(exhaustive)}`,
          );
        }
      }
    }
  }

  for (const d of getUnused()) {
    push('suppression-unused', d.line, unusedMessage(scope));
  }

  return out;
}

/**
 * Validate a single extracted block and return its diagnostics with absolute
 * coordinates. Both syntax errors (severity `error`) and semantic warnings
 * (severity `warning`) are returned; consumers filter by severity as needed
 * (e.g. markdownlint surfaces only errors; remark/textlint add warnings in
 * strict mode). Suppression directives are honored — filtered in body-relative
 * coordinates before conversion — and broken *body*-scope directives are
 * reported via the `suppression-*` meta-rules.
 *
 * File-scope (`<!-- -->`) directive diagnostics — both a broken directive and
 * one that suppressed nothing — are deliberately **not** reported here:
 * `block.fileDirectives` is the same array for every block in the document,
 * and this function runs once per block, so reporting them here would
 * duplicate the same diagnostic once per block. Worse for the unused case,
 * this function cannot even answer it: a file directive that fires in block 3
 * looks unused from block 1. `lintMarkdown` has the whole-document view and
 * reports both exactly once, at the directive's real document line, after
 * processing every block.
 *
 * One consequence: a caller that drives `blockToDiagnostics` per block surfaces
 * no file-scope directive diagnostics at all. Use {@link lintDocument} for the
 * whole-document view instead: it returns each block's findings and,
 * separately, the document-level ones. The CLI does (its `--format json`
 * reports them in `files[].warnings`); remark, textlint, and the test-runner
 * adapters still call this function per block.
 *
 * @param block - The block to validate.
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @param options - Which `mermaid` gives the verdict, and whether to render
 *   too (see `ValidateOptions`).
 * @returns Diagnostics with document-absolute line/column coordinates.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function blockToDiagnostics(
  block: Block,
  rules: ResolvedRules = RULE_DEFAULTS,
  options: ValidateOptions = {},
): Promise<Diagnostic[]> {
  return (await blockDiagnostics(block, rules, options)).diagnostics;
}

/**
 * {@link blockToDiagnostics}'s body, plus which of the document's file-scope
 * directives actually fired for this block.
 *
 * `lintMarkdown` unions that second channel across every block to decide
 * whether a file directive suppressed nothing document-wide. Widening
 * `blockToDiagnostics`'s published return type for it would be a breaking
 * change to a diagnostic-only feature, so the public wrapper above keeps its
 * shape and this internal form carries the extra channel.
 *
 * Deliberately narrower than returning the whole `SuppressionIndex`: an index
 * closes over the block's split body, its parsed directives and its range map,
 * so handing them all back would keep every block's parse state alive until
 * the whole document finished. A set of directive references costs nothing.
 *
 * @internal
 */
async function blockDiagnostics(
  block: Block,
  rules: ResolvedRules,
  options: ValidateOptions,
): Promise<BlockDiagnostics> {
  const index = blockSuppressionIndex(block);
  return resultDiagnostics(
    block,
    rules,
    index,
    await validateBlock(block, rules, index, options),
  );
}

/**
 * The synchronous twin of {@link blockDiagnostics}, validating with a
 * preloaded mermaid 13.
 *
 * @internal
 */
function blockDiagnosticsSync(
  block: Block,
  rules: ResolvedRules,
  handle: MermaidHandle,
): BlockDiagnostics {
  const index = blockSuppressionIndex(block);
  return resultDiagnostics(
    block,
    rules,
    index,
    validateBlockSync(block, rules, index, handle),
  );
}

/**
 * What {@link blockDiagnostics} and {@link blockDiagnosticsSync} return for
 * one block.
 */
interface BlockDiagnostics {
  diagnostics: Diagnostic[];
  usedFileDirectives: ReadonlySet<Directive>;
}

/** The suppression index a block is validated and reported against. */
function blockSuppressionIndex(block: Block): SuppressionIndex {
  return buildSuppressionIndex(block.body.split('\n'), block.fileDirectives);
}

/**
 * Turn a block's {@link ValidationResult} into diagnostics: the half of
 * {@link blockDiagnostics} that does not depend on how the block was
 * validated. `index` must be the one the block was validated against, since
 * the semantic pass already marked the directives it used there.
 */
function resultDiagnostics(
  block: Block,
  rules: ResolvedRules,
  index: SuppressionIndex,
  result: ValidationResult,
): BlockDiagnostics {
  const diagnostics: Diagnostic[] = [];

  // Filter on body-relative lines — the same space directives are parsed in —
  // then convert. Doing it after toAbsLine would compare document lines against
  // body lines.
  //
  // Structural errors (unclosed fence, empty block) are never suppressible:
  // they describe the document, not the diagram, and an unclosed fence has no
  // parseable body for a `%%` directive to live in — so honoring suppression
  // there would let a single `-disable-file mermaid` hide broken Markdown
  // indefinitely. See `ValidationError.structural`.
  const suppressible = !result.ok && !result.error.structural;
  if (
    !result.ok &&
    (!suppressible || !index.isSuppressed(SYNTAX_RULE_ID, result.error.line))
  ) {
    const { error } = result;
    diagnostics.push({
      line: toAbsLine(block, error.line),
      column: error.col ?? 1,
      // mermaid's message cites no line, so it crosses the body→file hop
      // untouched.
      message: error.message,
      // Never mapped. It quotes the author's own line, where a number is text
      // they typed rather than a citation — see `ValidationError.suggestion`.
      suggestion: error.suggestion,
      fixable: error.fixable,
      ...(error.code !== undefined ? { code: error.code } : {}),
      ...(error.endLine !== undefined && error.endCol !== undefined
        ? {
            endLine: toAbsLine(block, error.endLine),
            endColumn: error.endCol,
          }
        : {}),
      ruleId: SYNTAX_RULE_ID,
      severity: 'error',
    });
  }

  for (const w of result.warnings) {
    diagnostics.push({
      line: toAbsLine(block, w.line),
      // Only mermaid's warnings have a column, which is read as a syntax
      // error's is.
      column: w.col ?? block.col,
      message: w.message,
      ruleId: w.rule,
      // A semantic rule resolved to `error` is reported as an error diagnostic;
      // `warn` becomes a `warning`.
      severity: w.severity === 'error' ? 'error' : 'warning',
      // Mapped as the finding's own position is.
      ...(w.related !== undefined
        ? {
            related: w.related.map((r) => ({
              line: toAbsLine(block, r.line),
              column: r.col,
              message: r.message,
            })),
          }
        : {}),
    });
  }

  // Only body-scope directives are reported per block — see the doc comment
  // above. `index.unused()` already excludes file-scope directives, so it
  // needs no filtering here. The suppression index still spans body + file
  // directives, so a file-scope directive naming a meta-rule can suppress a
  // body-scope directive problem, matching how file scope applies everywhere
  // else.
  //
  // Filtered by identity against `block.fileDirectives`, not by
  // `d.kind !== 'file'`: a `%% mermaid-lint-disable-file ...` written in the
  // diagram body (wrong scope) parses to a *body*-sourced `Directive` whose
  // `kind` is still `'file'` (see `wrongScopeDirective` in suppress.ts) - a
  // kind-based filter would silently drop it here, and it isn't in
  // `block.fileDirectives` either, so it would never be reported anywhere.
  const realFileDirectives = new Set(block.fileDirectives ?? []);
  const bodyDirectives = index.directives.filter(
    (d) => !realFileDirectives.has(d),
  );
  diagnostics.push(
    ...directiveDiagnostics(
      bodyDirectives,
      () => index.unused(),
      index,
      (line) => toAbsLine(block, line),
      block.col,
      rules,
      'body',
    ),
  );

  // Read after every `isSuppressed` query above has run, so it reflects the
  // block's full validation pass.
  return {
    diagnostics,
    usedFileDirectives: new Set(
      [...realFileDirectives].filter((d) => index.isUsed(d)),
    ),
  };
}

/**
 * The result of {@link lintDocument}: each block's own diagnostics, plus the
 * findings no single block owns.
 *
 * @public
 */
export interface DocumentLintResult {
  /** Every Mermaid block in the document, with its diagnostics. */
  blocks: Array<{ block: Block; diagnostics: Diagnostic[] }>;
  /** Findings no single block owns: file-scope directive problems and unused file directives. */
  document: Diagnostic[];
}

/**
 * Extract every Mermaid block from a Markdown (or `.mmd`) document and return
 * its diagnostics grouped by block, with document-level findings separated.
 * Lines are clamped to the document so a structural error at EOF can't point
 * past the last line.
 *
 * File-scope (`<!-- -->`) directive diagnostics apply to the whole document,
 * not to any one block, so they are computed and reported exactly once here,
 * in `document` — see {@link blockToDiagnostics}'s doc comment for why it
 * deliberately excludes them. That covers both a broken file directive and one
 * that suppressed nothing anywhere in the document; the latter is only
 * answerable here, since it takes every block's suppression index to know that
 * no block used it.
 *
 * @param path - Source path (a `.mmd` extension switches to whole-file mode).
 * @param text - Document contents.
 * @param options - Fence markers to recognize, which `mermaid` gives the
 *   verdict, and whether to render too (see {@link LintOptions}).
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @returns Per-block diagnostics and the document-level findings, all with
 *   absolute coordinates.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function lintDocument(
  path: string,
  text: string,
  options: LintOptions = {},
  rules: ResolvedRules = RULE_DEFAULTS,
): Promise<DocumentLintResult> {
  const { mermaid, render, ...extractOptions } = options;
  const blocks = extractMermaidBlocks(path, text, extractOptions);
  const perBlock = await Promise.all(
    blocks.map((block) => blockDiagnostics(block, rules, { mermaid, render })),
  );
  return documentResult(path, text, rules, blocks, perBlock);
}

/**
 * The synchronous twin of {@link lintDocument}, for hosts that cannot await
 * (an ESLint rule). The same extraction, suppression and document-level
 * findings, with a preloaded mermaid 13 deciding every block. It validates
 * with `renderSync`, so it is {@link lintDocument} with `render` on: the
 * render check cannot be turned off here. It loads no
 * module, not even the bundled mermaid. It can still touch the
 * disk, as {@link lintDocument} does: the semantic pass checks that a local
 * `click` target exists through the host's `files`.
 *
 * @param path - Source path (a `.mmd` extension switches to whole-file mode).
 * @param text - Document contents.
 * @param handle - A mermaid 13 from `preloadMermaid`.
 * @param options - Fence markers to recognize.
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @returns Per-block diagnostics and the document-level findings, all with
 *   absolute coordinates.
 * @public
 */
export function lintDocumentSync(
  path: string,
  text: string,
  handle: MermaidHandle,
  options: Omit<LintOptions, 'mermaid' | 'render'> = {},
  rules: ResolvedRules = RULE_DEFAULTS,
): DocumentLintResult {
  const blocks = extractMermaidBlocks(path, text, options);
  const perBlock = blocks.map((block) =>
    blockDiagnosticsSync(block, rules, handle),
  );
  return documentResult(path, text, rules, blocks, perBlock);
}

/**
 * `block` with the type mermaid draws it as. A frontmatter block below a
 * `%%` comment or blank line makes `---` the header, and so the extracted
 * type; mermaid reads the frontmatter there and draws the type below it,
 * which is the block's type.
 */
function asDrawn(block: Block): Block {
  if (block.type !== '---') return block;
  const type = typeBelowMisplacedFrontmatter(block.body.split('\n'));
  return type === undefined ? block : { ...block, type };
}

/**
 * The half of {@link lintDocument} that follows validation: the document-level
 * findings, then every line clamped to the document.
 */
function documentResult(
  path: string,
  text: string,
  rules: ResolvedRules,
  blocks: Block[],
  perBlock: BlockDiagnostics[],
): DocumentLintResult {
  const document: Diagnostic[] = [];
  // Mirrors extract.ts: a `.mmd` file is a whole-file diagram, not Markdown,
  // so `<!-- -->` file directives are not meaningful for it (extract.ts
  // always attaches `fileDirectives: []` for `.mmd`).
  if (!isDiagramFile(path)) {
    // Reuse the array `extractMermaidBlocks` already parsed and attached to
    // every block, rather than re-running `parseFileDirectives` over the
    // same text a second time. Only falls back to parsing directly when the
    // document has no Mermaid blocks at all (so nothing to reuse it from) —
    // a document can still carry a file directive with no diagrams to apply
    // it to, and that directive's own problems (e.g. unknown-rule) should
    // still be reported. The `<!--` test keeps that fallback off the common
    // case: `parseFileDirectives` scans the whole document for fences and
    // inline-code spans, and a file with no HTML comment at all can't yield a
    // directive anyway. That matters because the VS Code extension re-lints
    // on every edit, and most Markdown files carry no diagrams.
    const fileDirectives =
      blocks[0]?.fileDirectives ??
      (text.includes('<!--')
        ? parseFileDirectives(text.replace(/\r\n/g, '\n'))
        : []);
    // File directives carry no body, only the document; an empty body list
    // is fine because `isSuppressed`'s `file`/`diagram` branch never
    // consults `line` or body content.
    const fileIndex = buildSuppressionIndex([], fileDirectives);
    document.push(
      ...directiveDiagnostics(
        fileDirectives,
        // Stays a thunk for the same reason the body-scope call does: the
        // problem loop inside `directiveDiagnostics` runs first and can mark
        // a directive used on `fileIndex` — a file directive naming a
        // meta-rule can suppress *another* file directive's problem, and that
        // counts as having fired. So `used` must be assembled here, not by
        // the caller beforehand.
        //
        // Every block reports usage over the very `Directive` objects in
        // `fileDirectives` (extract.ts attaches one shared array to every
        // block), so identity comparison across blocks is sound.
        () =>
          unusedFileDirectives(
            fileDirectives,
            new Set([
              ...fileDirectives.filter((d) => fileIndex.isUsed(d)),
              ...perBlock.flatMap((r) => [...r.usedFileDirectives]),
            ]),
          ),
        fileIndex,
        (line) => line, // parseFileDirectives already yields a real document line.
        1,
        rules,
        'file',
      ),
    );
  }

  const lineCount = text.replace(/\r\n/g, '\n').split('\n').length;
  const clamp = (d: Diagnostic) => {
    d.line = Math.min(Math.max(d.line, 1), lineCount);
  };
  document.forEach(clamp);
  for (const r of perBlock) r.diagnostics.forEach(clamp);
  return {
    blocks: blocks.map((block, i) => ({
      block: asDrawn(block),
      diagnostics: perBlock[i].diagnostics,
    })),
    document,
  };
}

/**
 * Extract every Mermaid block from a Markdown (or `.mmd`) document and return
 * all diagnostics with absolute coordinates. This is the flat form of
 * {@link lintDocument}: every block's diagnostics in order, then the
 * document-level findings. It is the main entry point for Markdown tool
 * integrations.
 *
 * @param path - Source path (a `.mmd` extension switches to whole-file mode).
 * @param text - Document contents.
 * @param options - Fence markers to recognize, which `mermaid` gives the
 *   verdict, and whether to render too (see {@link LintOptions}).
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @returns Every diagnostic across all blocks, with absolute coordinates.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function lintMarkdown(
  path: string,
  text: string,
  options: LintOptions = {},
  rules: ResolvedRules = RULE_DEFAULTS,
): Promise<Diagnostic[]> {
  const { blocks, document } = await lintDocument(path, text, options, rules);
  return [...blocks.flatMap((b) => b.diagnostics), ...document];
}

/**
 * One line `fixBlockBody` would rewrite, as {@link lineFixes} returns it.
 *
 * @public
 */
export interface LineFix {
  /** The document line as it reads now. */
  original: string;
  /** The corrected line to put in its place. */
  fixed: string;
  /**
   * Which Mermaid block the line is in, counted from 0 in document order:
   * fixes with the same number are one diagram's, for a host whose one fix
   * can write them together.
   */
  block: number;
}

/**
 * The mechanical fixes for every Mermaid block in a document, keyed by
 * 1-indexed document line: what `fixBlockBody` changes, mapped to the file as
 * diagnostics are, so a host with a per-finding fix (markdownlint's
 * `fixInfo`, an ESLint fix) can attach each to the finding on that line.
 *
 * `fixBlockBody` keeps the line count, so each changed body line is one
 * document line. Closing an unclosed fence is `fixText`'s work and is not
 * included.
 *
 * @param path - The document's path: `.mmd` is one diagram, anything else
 *   Markdown, as {@link extractMermaidBlocks} reads it.
 * @param text - The document's text.
 * @param options - Which fences to read, and which fixes apply (see
 *   {@link BlockFixOptions}); each block's own file-scope directives are
 *   used, whatever `fileDirectives` holds.
 * @returns The fixes, empty when nothing would change.
 * @public
 */
export function lineFixes(
  path: string,
  text: string,
  options: ExtractOptions & BlockFixOptions = {},
): Map<number, LineFix> {
  const fixes = new Map<number, LineFix>();
  const { fences, ...fixOptions } = options;
  const blocks = extractMermaidBlocks(path, text, fences ? { fences } : {});
  for (const [index, block] of blocks.entries()) {
    const fixedBody = fixBlockBody(block.body, {
      ...fixOptions,
      fileDirectives: block.fileDirectives,
    });
    if (fixedBody === block.body) continue;
    const original = block.body.split('\n');
    const fixed = fixedBody.split('\n');
    // Only when the rewrite kept the line count, so a changed line lines up
    // with one document line.
    if (original.length !== fixed.length) continue;
    for (let k = 0; k < original.length; k++) {
      if (original[k] !== fixed[k]) {
        fixes.set(bodyLineToFileLine(block, k + 1), {
          original: original[k],
          fixed: fixed[k],
          block: index,
        });
      }
    }
  }
  return fixes;
}
