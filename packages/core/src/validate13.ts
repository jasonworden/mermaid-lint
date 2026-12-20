import { ruleDiagramType } from './diagram-types.js';
// The mermaid 13 backend (#229), and the default: core bundles a mermaid 13,
// and a project's own 13 comes here too.
//
// It is a module of its own because 13 needs none of what `validate.ts` does
// for the legacy mermaid 12 pipeline: no merman fast path, no jsdom, no
// `preprocess.ts` line mapping (13 reports lines in the text it was handed),
// no position fallback chain (every error carries `line` and `column`) and no
// `explain/` translation (13 writes its own readable messages). Keep 13-only
// logic here, so removing the 12 pipeline later is deleting code from
// `validate.ts` and leaving this file alone.
import { fixBlockBody } from './fix.js';
import { locateHeader } from './header.js';
import type { Mermaid13Handle, MermaidLike } from './mermaid-types.js';
import {
  type MermaidWarningId,
  type ResolvedRules,
  type RuleId,
  defaultSeverityOn,
  mermaidWarningSeverity,
  resolveRules,
  severityOn,
} from './rules.js';
import {
  EMBED_AFTER_SEMICOLON,
  commonIndent,
  findEmbeddedDiagrams,
  isDroppedComment,
} from './semantic/embedded.js';
import type { SemanticRelated, SemanticWarning } from './semantic/index.js';
import type { SuppressionIndex } from './suppress.js';
import { detectDiagramType } from './type-detect.js';
import type { ValidationError } from './validate.js';
import { withHint } from './validate13-hints.js';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const positive = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;

/** mermaid's text as one line: it can quote a line break of the source. */
const oneLine = (text: string): string => text.replace(/\r?\n/g, ' ');

/**
 * A warning mermaid 13 returned for a diagram it parsed: its code, its
 * message, and where it starts, counted in the text mermaid was handed.
 *
 * @internal
 */
export interface Mermaid13Warning {
  /** mermaid's code, e.g. `STYLE_UNKNOWN_NODE`. */
  code: string;
  message: string;
  /** 1-indexed line of the warning's `range.start`. */
  line: number;
  /** 1-indexed column of the warning's `range.start`. */
  col: number;
  /**
   * The warning's context (see {@link positionedWarnings}), each entry at the
   * start of its range; absent when there is none.
   */
  related?: SemanticRelated[];
  /**
   * Set when mermaid gave the warning no range (a render-stage warning such
   * as `GANTT_UNKNOWN_TASK`): `line` and `col` are then the diagram's first
   * line, column 1 (see {@link rangelessWarnings}), not a place mermaid named.
   */
  rangeless?: true;
}

/**
 * Options for {@link validateWithMermaid13}.
 *
 * @internal
 */
export interface Mermaid13Options {
  /**
   * Render a diagram `parse` accepts, as a renderer would (the render check):
   * a throw is the diagram's syntax error, and the warnings rendering returns
   * with no range are reported too (see {@link rangelessWarnings}).
   */
  render?: boolean;
}

/** What the mermaid 13 backend says about a diagram. */
type Mermaid13Verdict =
  | { ok: true; warnings: Mermaid13Warning[] }
  | { ok: false; error: ValidationError };

/**
 * Where each line of `text` starts (lines end at `\n`).
 *
 * @internal
 */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (
    let at = text.indexOf('\n');
    at !== -1;
    at = text.indexOf('\n', at + 1)
  ) {
    starts.push(at + 1);
  }
  return starts;
}

/**
 * The 1-indexed line and column of `offset`, given `lineStarts(text)`, by a
 * binary search, so many lookups in one text cost no rescan. An offset past
 * the end falls on the last line, as counting the lines before it would.
 *
 * @internal
 */
export function positionAt(
  starts: readonly number[],
  offset: number,
): { line: number; col: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: offset - starts[lo] + 1 };
}

/** A `related` entry's message as a sentence of its own. */
function sentence(text: string): string {
  const t = oneLine(text).trim();
  const upper = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(upper) ? upper : `${upper}.`;
}

/** A range's start and end offsets, when it has a usable start. */
function rangeOf(v: unknown): { start: number; end: unknown } | undefined {
  if (!isRecord(v) || !isRecord(v.range)) return undefined;
  const { start, end } = v.range;
  if (typeof start !== 'number' || !Number.isInteger(start) || start < 0) {
    return undefined;
  }
  return { start, end };
}

/**
 * The codes whose `related` entries open with the defect's other occurrences
 * (see {@link positionedWarnings}), each checked on mermaid 13.0.0 by the
 * cases in `test/fixtures/mermaid-warning-coverage.json` or, for a code no
 * rule of ours reports, in `test/validate13.test.ts`.
 *
 * A code is listed only once it is checked, because other codes put context
 * after the warning, where the order alone would read it as an occurrence:
 * `RADAR_EMPTY_RANGE` warns at `max 2` and lists the `min 2` option, and
 * `RADAR_CURVE_SKIPPED` lists the first axis after its skipped curves, which
 * is later in the text when `axis` follows them. A code that is not
 * listed loses nothing it had: its warning is reported at its own range.
 *
 * Checked, with two and three defects in different orders:
 *
 * - `BLOCK_SIZE_INVALID`: every entry is "also here", one per `columns 0`
 *   or span `:0`, in source order, nested blocks included.
 * - `EVENTMODELING_UNKNOWN_FRAME`: every entry is another `note` or `gwt` on
 *   a missing frame, in source order.
 * - `ISHIKAWA_INDENT_CLAMPED`: the first entry restates the warning, the
 *   others are the clamped causes in source order, and the last is the first
 *   cause, which sets the baseline: always before the warning, so context.
 * - `TREEMAP_INVALID_VALUE`: every entry is another value that is not a
 *   plain number, in row order. The warning's own message lists them all.
 *
 * Checked and left out:
 *
 * - `TREEMAP_TRAILING_BLANK`: raised once per blank already; its one entry
 *   is "the row it indents", context on the next line.
 */
const LISTS_OCCURRENCES: ReadonlySet<string> = new Set([
  'BLOCK_SIZE_INVALID',
  'EVENTMODELING_INVALID_SOURCE',
  'EVENTMODELING_UNKNOWN_FRAME',
  'EVENTMODELING_UNKNOWN_SOURCE',
  'ISHIKAWA_INDENT_CLAMPED',
  'REQUIREMENT_DUPLICATE',
  'REQUIREMENT_SHARED_NAME',
  'REQUIREMENT_UNKNOWN_NODE',
  'SANKEY_INVALID_VALUE',
  'TREEMAP_INVALID_VALUE',
  'VENN_DUPLICATE',
  'VENN_INVALID_SIZE',
  'WARDLEY_EVOLVE_PIPELINE_COMPONENT',
  'WARDLEY_LINK_DROPPED',
  'WARDLEY_UNKNOWN_TARGET',
]);

/**
 * The warnings in what `parse` or `renderSync` returned, one per occurrence
 * of a defect, with their offsets turned into lines and columns of `text`.
 *
 * mermaid raises most codes once per diagram, at the first defect, and lists
 * the others in the warning's `related` entries: first the occurrences, in
 * source order, then the context (where each repeated name was first
 * declared). Each entry is read by where its range starts:
 *
 * - at exactly the warning's range: the warning restated, often more
 *   specifically (sankey's warning is a summary of every bad value, its first
 *   entry the first value's own), so its message replaces the warning's;
 * - after the warning, and not before the occurrence listed above it:
 *   another occurrence, reported at the entry with its message;
 * - anywhere else, and every entry after it: context. A context entry can
 *   start after the warning, when it is the first declaration of a later
 *   occurrence (`set A`, `set B`, `set A`, `set B` warns at line 4, with the
 *   occurrence at line 5 and context at lines 2 and 3), which is why order
 *   decides and not the position alone.
 *
 * Nothing in an entry says which of the two it is, so later occurrences are
 * read only for the codes in {@link LISTS_OCCURRENCES}. For any other code
 * the warning is one finding, at its own range, and every entry that does not
 * restate it is its context.
 *
 * Context goes on the findings as `related` (see {@link assignContext}),
 * each entry made one sentence on one line, as an occurrence's message is.
 *
 * Only a warning with a `range` is kept here. A render also returns what the
 * renderer warns about (`GANTT_UNKNOWN_TASK`, `STYLE_VALUE_DROPPED`), with no
 * position, and `parse` never sees those: {@link rangelessWarnings} reads
 * them, from a render only.
 */
function positionedWarnings(result: unknown, text: string): Mermaid13Warning[] {
  const warnings = isRecord(result) ? result.warnings : undefined;
  if (!Array.isArray(warnings)) return [];
  const out: Mermaid13Warning[] = [];
  let starts: number[] | undefined;
  for (const w of warnings) {
    const range = rangeOf(w);
    if (range === undefined || !isRecord(w)) continue;
    starts ??= lineStarts(text);
    const code = String(w.code);
    const related = Array.isArray(w.related) ? w.related : [];
    let message = oneLine(String(w.message));
    const later: Mermaid13Warning[] = [];
    const context: SemanticRelated[] = [];
    // Where the last occurrence starts; an entry before it opens the context.
    let last = range.start;
    for (const r of related) {
      const at = rangeOf(r);
      if (at === undefined || !isRecord(r) || typeof r.message !== 'string') {
        continue;
      }
      if (at.start === range.start && at.end === range.end) {
        message = sentence(r.message);
      } else if (
        context.length === 0 &&
        LISTS_OCCURRENCES.has(code) &&
        at.start > range.start &&
        at.start >= last
      ) {
        last = at.start;
        later.push({
          code,
          message: sentence(r.message),
          ...positionAt(starts, at.start),
        });
      } else {
        context.push({
          message: sentence(r.message),
          ...positionAt(starts, at.start),
        });
      }
    }
    out.push(
      ...assignContext(
        [{ code, message, ...positionAt(starts, range.start) }, ...later],
        context,
      ),
    );
  }
  return out;
}

/**
 * Render-stage codes that describe mermaid-lint's own renderer rather than
 * the diagram: each says an extension mermaid-lint's mermaid 13 does not
 * register (`@mermaid-js/layout-elk`, an icons or math extension) is
 * missing, and a site that renders with it would draw the diagram fully. Two
 * are deprecated aliases mermaid 13.0.0 sends beside the new code. Checked on
 * 13.0.0 with an elk layout, an icon shape, an architecture icon and `$$`
 * math in a flowchart and a sequence diagram; none of them is reported.
 */
const RENDERER_CODES: ReadonlySet<string> = new Set([
  'ICON_UNAVAILABLE',
  'LOOK_REMOVED',
  'SEQUENCE_MATH',
]);

/**
 * Whether a render-stage code describes the renderer (see
 * {@link RENDERER_CODES}). mermaid builds a missing layout's code from the
 * layout's name (`ELK_NOT_INSTALLED`, `TIDY_TREE_NOT_INSTALLED`,
 * `GRID_NOT_INSTALLED`) and names what an extension would have drawn
 * `<WHAT>_NOT_RENDERED` (icons, math, HTML in labels), so the two endings are
 * matched and not listed.
 */
function isRendererCode(code: string): boolean {
  return (
    RENDERER_CODES.has(code) ||
    code.endsWith('_NOT_INSTALLED') ||
    code.endsWith('_NOT_RENDERED')
  );
}

/**
 * The warnings in what a render returned that carry no range, at the
 * diagram's first line (its type keyword, after front matter and comments),
 * column 1: mermaid names no place, and that line is where a reader looks for
 * what is wrong with the diagram as a whole.
 *
 * A render returns every warning `parse` returns too, with its range, and an
 * embedded diagram's at their place in the host; those are read by
 * {@link positionedWarnings} (and, on the async path, `embeddedWarnings`),
 * so only the rangeless ones are taken here. One with the code and message of
 * a warning in `known` is left out, so a warning is never reported twice, nor
 * is one of {@link RENDERER_CODES}.
 */
function rangelessWarnings(
  result: unknown,
  text: string,
  known: readonly Mermaid13Warning[],
): Mermaid13Warning[] {
  const warnings = isRecord(result) ? result.warnings : undefined;
  if (!Array.isArray(warnings)) return [];
  const out: Mermaid13Warning[] = [];
  let line: number | undefined;
  for (const w of warnings) {
    if (!isRecord(w) || rangeOf(w) !== undefined) continue;
    const code = String(w.code);
    if (isRendererCode(code)) continue;
    const message = oneLine(String(w.message));
    if (known.some((k) => k.code === code && k.message === message)) continue;
    line ??= locateHeader(text.split('\n')).line;
    out.push({ code, message, line, col: 1, rangeless: true });
  }
  return out;
}

/**
 * Put a warning's context on the findings it produced (the warning, then its
 * later occurrences): one entry each, in order, when there are exactly as many
 * entries as findings, and otherwise all of them on the first finding.
 *
 * mermaid lists the context in the order of the occurrences it explains, one
 * entry per repeated name, so equal counts pair each repeat with its own first
 * declaration (venn's `First declared here`, requirement's `Earlier
 * definition`, checked on 13.0.0 with repeats in either order). When a name
 * repeats twice, mermaid lists its first declaration once and the counts
 * differ, so no pairing is guessed. Of the codes in {@link LISTS_OCCURRENCES},
 * only those two and `ISHIKAWA_INDENT_CLAMPED` list context on 13.0.0;
 * ishikawa's is one entry, the baseline cause, so it goes on the first
 * finding. An entry at the finding's own line and column is left out: it
 * says nothing the finding does not.
 */
function assignContext(
  findings: Mermaid13Warning[],
  context: readonly SemanticRelated[],
): Mermaid13Warning[] {
  if (context.length === 0) return findings;
  const paired = context.length === findings.length;
  return findings.map((f, i) => {
    const own = paired ? [context[i]] : i === 0 ? context : [];
    const related = own.filter((r) => r.line !== f.line || r.col !== f.col);
    return related.length > 0 ? { ...f, related } : f;
  });
}

/**
 * Where a warning mermaid 13 returns names a defect one of mermaid-lint's own
 * rules reports. The key is mermaid's code, or the code, a space and the word
 * at the start of the occurrence where one code covers two rules
 * (`VENN_DUPLICATE` starts on a repeated `set` or a repeated `union`
 * statement, the word in lower case); the value is the rule.
 *
 * Each occurrence of a mapped warning (the warning itself and each later
 * `related` entry; see `positionedWarnings`) is dropped when that rule
 * reported a finding on the occurrence's body line of the same block, so one
 * defect is reported once. Anywhere else it is reported: the rule is `off`,
 * does not run on the major, did not report that line, or its finding there
 * was suppressed by a directive (a directive naming the code,
 * `mermaid-warnings`, or `all` still suppresses the occurrence). So a
 * code can be listed though it covers inputs the rule does not flag: a
 * wardley link from a component to itself is `WARDLEY_LINK_DROPPED` and no
 * finding of `wardley-undefined-component`, so the warning reports it.
 *
 * A rule whose every finding mermaid 13 reports too is `off` by default on 13
 * (`offByDefaultOn` in `rules.ts`), so by default the warning is the report.
 * Its entry stays: a user who turns the rule on gets the rule's finding, and
 * the warning is still dropped on its line.
 *
 * `SANKEY_INVALID_VALUE` and `VENN_INVALID_SIZE` are not listed, though they
 * name what `sankey-non-positive-value` and `venn-non-positive-size` report on
 * mermaid 12: on 13 those rules report a zero alone, which mermaid accepts
 * without a warning, so the two never report the same defect. An entry would
 * only drop a warning about another statement on the rule's line
 * (`set A: 0 set B: -1` is two defects on one line).
 *
 * Found by running every rule example's `incorrect` diagram, every rule test's
 * fixtures and every parity fixture through mermaid 13.0.0 and listing the
 * codes. On every entry's test input in `validate13.test.ts` (and on repeats,
 * reversed declarations and multi-statement lines probed alongside), mermaid
 * puts the warning on the line the rule reports, so no entry needs a second
 * line to match.
 *
 * @internal
 */
export const MERMAID_WARNING_OVERLAPS: Readonly<Record<string, RuleId>> = {
  EVENTMODELING_INVALID_SOURCE: 'eventmodeling-invalid-flow',
  EVENTMODELING_UNKNOWN_SOURCE: 'eventmodeling-undefined-frame',
  GIT_DUPLICATE_ID: 'gitgraph-duplicate-commit-id',
  PIE_DUPLICATE_SLICE: 'pie-duplicate-label',
  RADAR_CURVE_SKIPPED: 'radar-curve-length-mismatch',
  RAILROAD_DUPLICATE_RULE: 'railroad-duplicate-rule',
  REQUIREMENT_DUPLICATE: 'requirement-duplicate-name',
  REQUIREMENT_UNKNOWN_NODE: 'requirement-undefined-reference',
  'VENN_DUPLICATE set': 'venn-duplicate-set',
  'VENN_DUPLICATE union': 'venn-duplicate-union',
  REQUIREMENT_SHARED_NAME: 'requirement-duplicate-name',
  VENN_EMPTY: 'venn-no-sets',
  WARDLEY_EVOLVE_PIPELINE_COMPONENT: 'wardley-undefined-component',
  WARDLEY_LINK_DROPPED: 'wardley-undefined-component',
  WARDLEY_UNKNOWN_TARGET: 'wardley-undefined-component',
};

/**
 * {@link MERMAID_WARNING_OVERLAPS} for a warning a render returns with no
 * range (see {@link rangelessWarnings}): such a warning has no line to
 * compare, so it is dropped when its rule reported any finding in the block.
 * mermaid 13.0.0 raises each of these once per diagram, naming every
 * occurrence in one message (`No task has the id "zz", "yy"`), so the rule's
 * findings, one per occurrence and each at its line, are the report; with the
 * rule off, the warning is. Found by rendering every rule example's
 * `incorrect` diagram and listing the rangeless codes:
 *
 * - `EMBED_CONFIG_IGNORED`: an embedded diagram's config sets more than a
 *   diagram section (`embedded-config-ignored`).
 * - `GANTT_UNKNOWN_TASK`: an `after` names no task
 *   (`gantt-undefined-dependency`).
 * - `JOURNEY_SCORE`: a score outside 0 to 5 (`journey-score-out-of-range`).
 * - `VENN_ZERO_SET`: a set of size 0 (`venn-non-positive-size`, which
 *   reports a zero alone on 13).
 * - `XYCHART_MISSING_VALUE`: a series shorter than the axis
 *   (`xychart-series-length-mismatch`).
 *
 * The `correct` diagrams return none.
 */
const RANGELESS_OVERLAPS: Readonly<Record<string, RuleId>> = {
  EMBED_CONFIG_IGNORED: 'embedded-config-ignored',
  GANTT_UNKNOWN_TASK: 'gantt-undefined-dependency',
  JOURNEY_SCORE: 'journey-score-out-of-range',
  VENN_ZERO_SET: 'venn-non-positive-size',
  XYCHART_MISSING_VALUE: 'xychart-series-length-mismatch',
};

/**
 * The mermaid 13 warning ids that report what `ruleId` reports, one per code
 * {@link MERMAID_WARNING_OVERLAPS} maps to the rule, in that table's order;
 * empty for a rule no code overlaps. A rule that is `off` by default on
 * mermaid 13 and has one is a rule mermaid 13 reports in its place
 * (`venn-no-sets` is `mermaid/VENN_EMPTY` there); the integrations whose
 * shared pass runs every rule leave such a rule at its default, so the
 * warning is what reports the defect.
 *
 * @param ruleId - A semantic rule id.
 * @public
 */
export function overlappingMermaidWarnings(
  ruleId: RuleId,
): readonly MermaidWarningId[] {
  const ids = Object.entries(MERMAID_WARNING_OVERLAPS)
    .filter(([, rule]) => rule === ruleId)
    .map(([key]): MermaidWarningId => `mermaid/${key.split(' ')[0]}`);
  return [...new Set(ids)];
}

/**
 * Whether a finding of `ruleId` can stand in for a mermaid 13 warning, so that
 * core leaves the warning out (see {@link MERMAID_WARNING_OVERLAPS}, and
 * `RANGELESS_OVERLAPS` for the render check). An integration that runs one
 * shared pass for several host rules turns such a rule `off` in that pass when
 * the host has it off, so the warning is reported in its place, as the CLI
 * reports it with the rule `off`.
 *
 * @param ruleId - A semantic rule id.
 * @public
 */
export function coversMermaidWarnings(ruleId: RuleId): boolean {
  return (
    Object.values(MERMAID_WARNING_OVERLAPS).includes(ruleId) ||
    Object.values(RANGELESS_OVERLAPS).includes(ruleId)
  );
}

/** The rule of mermaid-lint's own that reports what `warning` names, if any. */
function overlappingRule(
  warning: Mermaid13Warning,
  lines: readonly string[],
): RuleId | undefined {
  if (warning.rangeless) return RANGELESS_OVERLAPS[warning.code];
  // mermaid reads a keyword in any case (`SET A`), so the word is lowered.
  const word = (lines[warning.line - 1] ?? '')
    .slice(warning.col - 1)
    .match(/^\S+/)?.[0]
    .toLowerCase();
  return (
    MERMAID_WARNING_OVERLAPS[`${warning.code} ${word}`] ??
    MERMAID_WARNING_OVERLAPS[warning.code]
  );
}

/**
 * How to read, from a rangeless warning's message, the names of what it warns
 * about, for the codes whose one warning can hold a defect its rule does not
 * report: a `click` on an unknown gantt task (the rule reads `after` and
 * `until` only), a journey score that is not a number (the rule reads
 * numbers). Checked on mermaid 13.0.0's wording; a code not listed is taken as
 * covered whenever its rule reports in the block.
 */
const RANGELESS_NAMES: Readonly<Record<string, RegExp>> = {
  GANTT_UNKNOWN_TASK: /has the id "([^"]+)"/g,
  JOURNEY_SCORE: /"([^"]+)" \(/g,
};

/**
 * Whether the findings of `rule` among `reported` cover what a rangeless
 * warning is about. With no line to compare, the names decide, for the codes
 * in {@link RANGELESS_NAMES}: the warning is covered when each name it gives
 * is in one of the rule's messages. Otherwise it is reported beside the
 * rule's findings, since it is the only report of the other defect.
 */
function namesAllOf(
  warning: Mermaid13Warning,
  reported: readonly SemanticWarning[],
  rule: RuleId,
): boolean {
  const pattern = RANGELESS_NAMES[warning.code];
  if (pattern === undefined) return true;
  const names = [...warning.message.matchAll(pattern)].map((m) => m[1]);
  const text = reported
    .filter((f) => f.rule === rule)
    .map((f) => f.message)
    .join('\n');
  return names.every((name) => text.includes(name));
}

/**
 * Turn the warnings mermaid 13 returned for a block, one per occurrence (see
 * {@link positionedWarnings}), into findings with the id `mermaid/<CODE>`, as
 * the semantic pass turns a rule's findings into warnings: at the code's
 * severity ({@link mermaidWarningSeverity}: its own `rules` entry, else
 * `mermaid-warnings`'), nothing when that is `off`, and none on a line a
 * suppression directive naming the code, `mermaid-warnings` or `all` covers.
 * An occurrence is dropped where `reported`, the block's semantic findings,
 * has one of the rule it maps to on its line (see
 * {@link MERMAID_WARNING_OVERLAPS}; for a rangeless warning, anywhere in the
 * block: {@link RANGELESS_OVERLAPS}), and where a finding of the same id is
 * already at its line and column (and, rangeless, with its message).
 *
 * @param reported - The findings the semantic pass reported for the block,
 *   suppressed ones already left out.
 * @internal
 */
export function mermaidWarningFindings(
  warnings: readonly Mermaid13Warning[],
  body: string,
  rules: ResolvedRules,
  index: SuppressionIndex,
  reported: readonly SemanticWarning[],
): SemanticWarning[] {
  if (warnings.length === 0) return [];
  const lines = body.split('\n');
  const out: SemanticWarning[] = [];
  const seen = new Set<string>();
  for (const w of warnings) {
    const id: MermaidWarningId = `mermaid/${w.code}`;
    const own = overlappingRule(w, lines);
    let severity = mermaidWarningSeverity(rules, id);
    if (severity === 'off') continue;
    // A code that stands in for a rule whose default is `error` keeps that
    // severity, so the defect still fails a run without `strict` (and the
    // adapters that show errors only still show it). A setting for the code
    // itself wins.
    if (
      rules[id] === undefined &&
      own !== undefined &&
      severityOn(rules, own, 13) === 'off' &&
      // The rule's default where it is on: mermaid 12's.
      defaultSeverityOn(own, 12) === 'error'
    ) {
      severity = 'error';
    }
    // Every rangeless warning shares one position, so its message tells two
    // apart.
    const at = `${id} ${w.line}:${w.col}${w.rangeless ? ` ${w.message}` : ''}`;
    if (seen.has(at)) continue;
    if (
      reported.some(
        (f) =>
          f.rule === own &&
          (w.rangeless === true
            ? namesAllOf(w, reported, own)
            : f.line === w.line),
      )
    ) {
      continue;
    }
    if (index.isSuppressed(id, w.line)) continue;
    seen.add(at);
    out.push({
      rule: id,
      severity,
      message: w.message,
      line: w.line,
      col: w.col,
      // A dropped occurrence takes its context with it.
      ...(w.related !== undefined ? { related: w.related } : {}),
    });
  }
  return out;
}

const isBlankOrComment = (line: string): boolean =>
  line.trim() === '' || line.trimStart().startsWith('%%');

/**
 * Move an error mermaid places on a trailing `%%` comment or blank line up to
 * the last line that is neither, at its end.
 *
 * mermaid 13 reports an end-of-text error at the end of the text, and when a
 * comment line closes the diagram that is the comment (`B -->` followed by
 * `%% done` is reported on the comment). The defect is on the line above it,
 * where the text the parser wanted is missing.
 *
 * This assumes any error reported on a trailing `%%` or blank line is an
 * end-of-text error: on 13.0.0 a malformed trailing directive yields a
 * warning, not an error, so nothing else lands there.
 */
function onContentLine(error: ValidationError, text: string): ValidationError {
  if (error.line === undefined) return error;
  const lines = text.split('\n');
  if (!lines.slice(error.line - 1).every(isBlankOrComment)) return error;
  for (let i = Math.min(error.line - 2, lines.length - 1); i >= 0; i--) {
    if (isBlankOrComment(lines[i])) continue;
    return { ...error, line: i + 1, col: lines[i].trimEnd().length + 1 };
  }
  return error;
}

/**
 * Add the corrected line and the `fixable` marker when `--fix` would rewrite
 * the line the error is on.
 *
 * mermaid 13's errors say what is wrong but carry no corrected text, so the
 * suggestion comes from the fixer itself: `fixBlockBody` never changes the
 * number of lines, which makes the line it writes for the error's line exactly
 * what `--fix` will put there. Only the syntax fixes count: a rule-backed
 * fix follows its rule's setting, which this does not know, and is reported
 * with that rule's finding. An error on a line the fixer leaves alone gets
 * neither field.
 */
function withFix(error: ValidationError, body: string): ValidationError {
  if (error.line === undefined) return error;
  const written = body.split('\n')[error.line - 1];
  const fixed = fixBlockBody(body, { rules: NO_RULES }).split('\n')[
    error.line - 1
  ];
  if (written === undefined || fixed === undefined || fixed === written) {
    return error;
  }
  return { ...error, suggestion: fixed, fixable: true };
}

/** Every rule off: {@link withFix} offers the syntax fixes alone. */
const NO_RULES = resolveRules({ semantic: false });

/** The id a render check gives mermaid's `render`; nothing reads the SVG. */
const RENDER_ID = 'mermaid-lint-render-check';

/**
 * Validate raw diagram source with a loaded mermaid 13.
 *
 * The error is the first one mermaid reports (it can recover and report
 * several). It has no `raw`: the message is already mermaid's own. Its
 * `suggestion` and `fixable` come from the fixer (see {@link withFix}). A
 * diagram that parses comes with the warnings mermaid returned for it that
 * carry a position (see {@link positionedWarnings}).
 *
 * With `options.render` (the render check), a diagram that parses is also
 * drawn with mermaid's async `render`, which needs no DOM. What it throws is
 * the diagram's error, placed as {@link validateWithMermaid13Sync} places
 * what `renderSync` throws, and the warnings it returns with no range are
 * added (see {@link rangelessWarnings}). `render` and not `renderSync`:
 * `renderSync` needs every diagram type and theme preloaded, which this
 * instance (from `loadMermaid`) is not, and `render` loads what one text
 * needs. The two return the same errors and warnings (checked on 13.0.0 with
 * the gantt task defects and every rangeless code `validate13.test.ts`
 * names).
 *
 * @param mermaid - An instance from mermaid 13's `createMermaid()`.
 * @param body - Raw Mermaid diagram source, front matter and comments included.
 * @param options - Whether to render too (see {@link Mermaid13Options}).
 * @internal
 */
export async function validateWithMermaid13(
  mermaid: MermaidLike,
  body: string,
  options: Mermaid13Options = {},
): Promise<Mermaid13Verdict> {
  let result: unknown;
  try {
    result = await mermaid.parse(body, {});
  } catch (err: unknown) {
    return { ok: false, error: located(err, body) };
  }
  // Collecting the embedded diagrams' warnings is extra: a failure there
  // leaves a valid diagram valid, with mermaid's own warnings.
  let embedded: Mermaid13Warning[] = [];
  try {
    embedded = await embeddedWarnings(mermaid, body);
  } catch {
    embedded = [];
  }
  const warnings = [...positionedWarnings(result, body), ...embedded];
  if (!options.render) return { ok: true, warnings };
  // Rendering the host renders its embedded diagrams too: their rangeless
  // warnings come back here, and `embeddedWarnings` above only parses them.
  let rendered: unknown;
  try {
    const { render } = mermaid as {
      render?: (id: string, text: string) => Promise<unknown>;
    };
    if (typeof render !== 'function') {
      return {
        ok: false,
        error: {
          message:
            'this diagram was not render-checked: this mermaid 13 has no render()',
          structural: true,
        },
      };
    }
    rendered = await render.call(mermaid, RENDER_ID, body);
  } catch (err: unknown) {
    // `render` has loaded every type and theme this text needs, so its
    // embedded diagrams can be drawn again synchronously to place the error.
    const { renderSync } = mermaid as { renderSync?: RenderSync };
    return {
      ok: false,
      error: located(err, body, renderSync?.bind(mermaid)),
    };
  }
  return {
    ok: true,
    warnings: [...warnings, ...rangelessWarnings(rendered, body, warnings)],
  };
}

/**
 * Whether `text` has a line that may open an embedded diagram: it ends in
 * `{`, and `mermaid` and a blank start it or follow a `;` in it. Parsed by
 * hand, in time linear in the text.
 *
 * @internal
 */
export function mayEmbed(text: string): boolean {
  for (const line of text.split('\n')) {
    if (!line.trimEnd().endsWith('{')) continue;
    for (const part of line.split(';')) {
      const start = part.trimStart();
      if (
        start.startsWith('mermaid') &&
        (start[7] === ' ' || start[7] === '\t')
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The warnings of the diagrams `text` embeds, nested ones included, at their
 * place in `text`.
 *
 * mermaid 13.0.0's `parse` returns no warning of an embedded diagram, though
 * `renderSync` returns them, at their place in the host. So each inner
 * diagram mermaid's `prepare` finds is parsed here, the way the renderer
 * reads it: its common indentation removed. A folded block (`view:
 * collapsed`) is drawn as its node alone and warns about nothing, as in
 * `renderSync`.
 */
async function embeddedWarnings(
  mermaid: MermaidLike,
  text: string,
): Promise<Mermaid13Warning[]> {
  const { prepare } = mermaid as {
    prepare?: (text: string) => Promise<unknown>;
  };
  if (prepare === undefined || !mayEmbed(text)) return [];
  const prepared = await prepare.call(mermaid, text);
  const parsed = isRecord(prepared) ? prepared.parse : undefined;
  const embeds = isRecord(parsed) ? parsed.embeds : undefined;
  if (!Array.isArray(embeds)) return [];
  const hostLines = text.split('\n');
  // Where each line starts, to turn an embed's offset into its first line.
  const starts = lineStarts(text);
  const lineOf = (offset: number): number => positionAt(starts, offset).line;
  const out: Mermaid13Warning[] = [];
  for (const embed of embeds) {
    if (!isRecord(embed) || embed.folded === true) continue;
    const { text: raw, offset } = embed;
    if (typeof raw !== 'string' || typeof offset !== 'number') continue;
    const lines = raw.split('\n');
    const indent = commonIndent(lines);
    const inner = lines.map((l) => l.slice(indent)).join('\n');
    // The embed's text is usually the host's from `offset` on, its `%%`
    // comment lines included; where it is not, it is that text with the
    // comment lines mermaid drops left out, so those are skipped.
    const verbatim = text.startsWith(raw, offset);
    const hostLine: number[] = [];
    for (
      let k = lineOf(offset) - 1;
      k < hostLines.length && hostLine.length < lines.length;
      k++
    ) {
      if (verbatim || !isDroppedComment(hostLines[k])) hostLine.push(k + 1);
    }
    const verdict = await validateWithMermaid13(mermaid, inner);
    if (!verdict.ok) continue;
    for (const w of verdict.warnings) {
      const line = hostLine[w.line - 1];
      if (line === undefined) continue;
      const related = w.related?.flatMap((r) => {
        const at = hostLine[r.line - 1];
        return at === undefined
          ? []
          : [{ ...r, line: at, col: r.col + indent }];
      });
      out.push({
        code: w.code,
        message: w.message,
        line,
        col: w.col + indent,
        ...(related !== undefined && related.length > 0 ? { related } : {}),
      });
    }
  }
  return out;
}

/**
 * The synchronous twin of {@link validateWithMermaid13} with the render check
 * on, for hosts that cannot await (an ESLint rule). It runs mermaid's
 * `renderSync`, which throws the same errors `parse` rejects with, and those
 * only a render finds (the gantt task defects), and returns the same
 * warnings, plus render warnings with no position, which are reported as the
 * render check reports them (see {@link rangelessWarnings}). It cannot parse
 * without rendering, so there is no render check to turn off. The handle has
 * every diagram type and theme preloaded, so a `NOT_LOADED` error is never a
 * pass: it is reported, and never suppressible.
 *
 * @internal
 */
export function validateWithMermaid13Sync(
  handle: Mermaid13Handle,
  body: string,
): Mermaid13Verdict {
  let result: unknown;
  const renderSync: RenderSync = (text) => handle.mermaid.renderSync(text);
  try {
    result = renderSync(body);
  } catch (err: unknown) {
    return { ok: false, error: located(err, body, renderSync) };
  }
  const warnings = positionedWarnings(result, body);
  return {
    ok: true,
    warnings: [...warnings, ...rangelessWarnings(result, body, warnings)],
  };
}

/** A synchronous render: mermaid 13's `renderSync`. */
type RenderSync = (text: string) => unknown;

/**
 * The error for what mermaid 13 threw on `body`, placed, with what the text
 * adds to it (see `withHint`) and its fix. The fix comes last: where `--fix`
 * rewrites the line, its line is the suggestion.
 * `renderSync` is given for what a render threw (see {@link placeInHost}).
 */
function located(
  err: unknown,
  body: string,
  renderSync?: RenderSync,
): ValidationError {
  const code = defectCode(err);
  const error = withEnd(toValidationError(err), err, body);
  const placed =
    renderSync === undefined ? error : placeInHost(error, body, renderSync);
  const moved = onContentLine(placed, body);
  // The range is mermaid's, counted from where it put the error: an error
  // moved to another place has none.
  const { endLine: _endLine, endCol: _endCol, ...unranged } = moved;
  const kept =
    moved.line === error.line && moved.col === error.col ? moved : unranged;
  const coded =
    code === undefined || kept.structural ? kept : { ...kept, code };
  return withFix(withHint(coded, body, code), body);
}

/**
 * Add where the offending text ends: the end of the range mermaid 13 gave
 * the defect (its first diagnostic's, or the error's own offset and length),
 * when that range starts at the error's position and is not empty.
 */
function withEnd(
  error: ValidationError,
  err: unknown,
  body: string,
): ValidationError {
  if (error.line === undefined || error.col === undefined) return error;
  if (!isRecord(err)) return error;
  const first = Array.isArray(err.diagnostics) ? err.diagnostics[0] : undefined;
  const range =
    rangeOf(first) ??
    (typeof err.offset === 'number' && typeof err.length === 'number'
      ? { start: err.offset, end: err.offset + err.length }
      : undefined);
  const last = range?.end;
  if (range === undefined || typeof last !== 'number' || last <= range.start) {
    return error;
  }
  const starts = lineStarts(body);
  const start = positionAt(starts, range.start);
  if (start.line !== error.line || start.col !== error.col) return error;
  const end = positionAt(starts, last);
  return { ...error, endLine: end.line, endCol: end.col };
}

/**
 * mermaid 13's code for the defect it threw: its first diagnostic's
 * (`UNCLOSED`, `UNKNOWN_DIRECTION`), or the error's own when it carries no
 * diagnostics (`UNSUPPORTED_DIAGRAM`).
 */
function defectCode(err: unknown): string | undefined {
  if (!isRecord(err)) return undefined;
  const first = Array.isArray(err.diagnostics) ? err.diagnostics[0] : undefined;
  const code = isRecord(first) ? first.code : err.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Move an error a render threw for an embedded diagram into the host's lines.
 *
 * mermaid 13.0.0 places an error it raises while drawing an embedded diagram
 * (a gantt task with no start in a `mermaid id { ... }` block) in the inner
 * diagram's own text, its common indentation removed, not in the host's; a
 * syntax error there it places in the host. So each embedded diagram is
 * drawn alone, and the first that throws the same message is where the error
 * is: its place there (found the same way, for a block inside a block) is
 * moved into the host. An error none of them throws is the host's own and
 * stays where mermaid put it. One drawn alone takes its config from itself
 * rather than the host, which only matters for a message that names a
 * setting.
 */
function placeInHost(
  error: ValidationError,
  body: string,
  renderSync: RenderSync,
): ValidationError {
  if (error.structural || !mayEmbed(body)) return error;
  const lines = body.split('\n');
  const afterSemicolon = EMBED_AFTER_SEMICOLON.has(
    ruleDiagramType(detectDiagramType(body), 13),
  );
  for (const embed of findEmbeddedDiagrams(lines, afterSemicolon)) {
    let thrown: unknown;
    try {
      renderSync(embed.body);
      continue;
    } catch (err: unknown) {
      thrown = err;
    }
    const own = toValidationError(thrown);
    if (own.message !== error.message) continue;
    const inner = placeInHost(own, embed.body, renderSync);
    if (inner.line === undefined) return error;
    const indent = commonIndent(lines.slice(embed.opener, embed.close - 1));
    const { col: _col, ...rest } = error;
    return {
      ...rest,
      line: embed.opener + inner.line,
      ...(inner.col !== undefined ? { col: inner.col + indent } : {}),
    };
  }
  return error;
}

/** Turn what mermaid 13 threw into a {@link ValidationError}. */
function toValidationError(err: unknown): ValidationError {
  const e = isRecord(err) ? err : {};
  const own = err instanceof Error ? err.message : String(err);
  if (e.code === 'NOT_LOADED') {
    // Mermaid's message runs on past its first sentence into how to fix it.
    const what = own.split('\n')[0].split('.')[0];
    return {
      message: `this diagram was not checked: mermaid 13 had not loaded what it needs (${what})`,
      structural: true,
    };
  }
  const first = Array.isArray(e.diagnostics) ? e.diagnostics[0] : undefined;
  // `UNSUPPORTED_DIAGRAM` reports 1:1 as a placeholder, not a located defect.
  const placed = e.code !== 'UNSUPPORTED_DIAGRAM';
  const line = placed ? positive(e.line) : undefined;
  const col = placed ? positive(e.column) : undefined;
  // `shortMessage` is the sentence alone; `message` adds a position and a
  // code frame below it, so only its first line is the sentence.
  const message =
    typeof e.shortMessage === 'string'
      ? e.shortMessage
      : isRecord(first) && typeof first.message === 'string'
        ? first.message
        : own.split('\n')[0];
  return {
    message: oneLine(message),
    ...(line !== undefined ? { line } : {}),
    ...(col !== undefined ? { col } : {}),
  };
}
