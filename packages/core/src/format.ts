import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  makeFenceCloseRe,
  makeFenceOpenRe,
  skipFencedBlock,
} from './fences.js';
import { locateFrontmatter } from './header.js';
import { detectDiagramType } from './type-detect.js';

/**
 * The diagram families the formatter knows how to lay out. Every other type
 * passes through byte for byte: indentation is structure in some of them
 * (mindmap, kanban, treeView, timeline, ishikawa), and for the rest nobody has
 * checked what formatting does to the render. A family is added only once a
 * probe has rendered its diagrams formatted and found the SVG unchanged.
 *
 * The {@link LIGHT_FAMILIES} have no nesting to show, so they are never
 * re-indented: the formatter only trims trailing whitespace and collapses
 * runs of blank lines, and every line keeps the leading whitespace it has.
 */
type Family =
  | 'flowchart'
  | 'sequence'
  | 'state'
  | 'class'
  | 'block'
  | 'er'
  | 'c4'
  | 'requirement'
  | 'gantt'
  | 'journey'
  | 'flat';

/** The families laid out without re-indenting (see {@link Family}). */
const LIGHT_FAMILIES: ReadonlySet<Family> = new Set<Family>([
  'gantt',
  'journey',
  'flat',
]);

const FAMILIES: Record<string, Family> = {
  flowchart: 'flowchart',
  graph: 'flowchart',
  sequenceDiagram: 'sequence',
  stateDiagram: 'state',
  'stateDiagram-v2': 'state',
  classDiagram: 'class',
  'classDiagram-v2': 'class',
  block: 'block',
  'block-beta': 'block',
  erDiagram: 'er',
  C4Context: 'c4',
  C4Container: 'c4',
  C4Component: 'c4',
  C4Dynamic: 'c4',
  C4Deployment: 'c4',
  requirementDiagram: 'requirement',
  gantt: 'gantt',
  journey: 'journey',
  pie: 'flat',
  gitGraph: 'flat',
  quadrantChart: 'flat',
  xychart: 'flat',
  'xychart-beta': 'flat',
  sankey: 'flat',
  'sankey-beta': 'flat',
  packet: 'flat',
  'packet-beta': 'flat',
  'architecture-beta': 'flat',
  'radar-beta': 'flat',
};

/** Sequence blocks closed by `end`. */
const SEQUENCE_OPEN_RE =
  /^(?:alt|opt|loop|par|par_over|critical|break|rect|box)(?:\s|$)/;
/** Sequence branches that sit at their block's own depth. */
const SEQUENCE_BRANCH_RE = /^(?:else|and|option)(?:\s|$)/;
const END_RE = /^end\s*;?$/;

/**
 * Options for {@link formatBlockBody} and {@link formatText}.
 *
 * @public
 */
export interface FormatOptions {
  /**
   * One level of indentation: a number of spaces, or `'tab'`. Defaults to 4,
   * the width Mermaid's own documentation uses.
   */
  indent?: number | 'tab';
}

/**
 * Why `fmt` left a Mermaid block as it was rather than lay it out:
 *
 * - `unbalanced-blocks`: an `end` or `}` with nothing open, or a block (or a
 *   multi-line construct such as `accDescr {` or a state `note`) never closed
 * - `open-string`: an odd number of `"` leaves a string open to the end
 * - `fence-indent`: a line of a fenced block lacks the fence's indentation
 * - `mixed-line-endings`: the block (or `.mmd` file) mixes CRLF and LF
 * - `unclosed-fence`: the block's fence is never closed
 * - `inline-block`: a block-beta `block` or `end` shares a line with other
 *   statements, so the line cannot be placed at one depth
 * - `disabled`: the diagram turns formatting off with a
 *   `%% mermaid-lint-fmt: off` line ({@link FMT_OFF_DIRECTIVE})
 *
 * @public
 */
export type FormatSkipReason =
  | 'unbalanced-blocks'
  | 'open-string'
  | 'fence-indent'
  | 'mixed-line-endings'
  | 'unclosed-fence'
  | 'inline-block'
  | 'disabled';

/**
 * A short description of each {@link FormatSkipReason}, as `mermaid-lint fmt`
 * prints it after `left unformatted: `.
 *
 * @public
 */
export const FORMAT_SKIP_REASONS: Readonly<Record<FormatSkipReason, string>> = {
  'unbalanced-blocks':
    'its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)',
  'open-string': 'an odd number of `"` leaves a string open',
  'fence-indent': "a line lacks the fence's indentation",
  'mixed-line-endings': 'it mixes CRLF and LF line endings',
  'unclosed-fence': 'its fence is never closed',
  'inline-block':
    'a `block` or `end` shares a line with other statements, so it cannot be indented',
  disabled: 'formatting is turned off by a `%% mermaid-lint-fmt: off` line',
};

/**
 * The comment that keeps `fmt` away from one diagram: a body line reading
 * `%% mermaid-lint-fmt: off`, anywhere in the diagram. Text after `off` is a
 * free-form reason. The whole diagram is then left byte for byte and reported
 * as skipped with reason `disabled`; there is no way to turn formatting off
 * for only part of a diagram.
 *
 * @public
 */
export const FMT_OFF_DIRECTIVE = '%% mermaid-lint-fmt: off';

const FMT_OFF_RE = /^\s*%%\s*mermaid-lint-fmt\s*:\s*off(?:\s|$)/;

/**
 * Whether a diagram body of a type `fmt` lays out turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}. A type it does not lay out is left alone anyway,
 * so its directive is not reported.
 */
function formattingDisabled(body: string): boolean {
  return (
    isFormattable(body) && body.split('\n').some((l) => FMT_OFF_RE.test(l))
  );
}

/**
 * A Mermaid block {@link formatTextWithReport} left as it was, though its
 * diagram type is one the formatter lays out.
 *
 * @public
 */
export interface FormatSkip {
  /**
   * 1-based line of the block in the document: its opening fence, or 1 for a
   * `.mmd` file.
   */
  line: number;
  /** Why it was left alone. */
  reason: FormatSkipReason;
}

/**
 * One run of lines {@link formatTextWithReport} rewrote, as a replacement:
 * input lines `startLine` to `endLine` became `lines`. Formatting drops blank
 * lines, so `lines` can be shorter than the range it replaces, or empty.
 * Lines are split on `\n`, so a CRLF line keeps its `\r`.
 *
 * @public
 */
export interface FormatChange {
  /** 1-based first line of the input that changed. */
  startLine: number;
  /** 1-based last line of the input that changed, inclusive. */
  endLine: number;
  /**
   * 1-based line of the formatted text where `lines` begin: where the range
   * ends up, even when `lines` is empty.
   */
  formattedStartLine: number;
  /** The lines that replace the range in the formatted text. */
  lines: string[];
}

/**
 * The result of {@link formatTextWithReport}.
 *
 * @public
 */
export interface FormatReport {
  /** The formatted text, as {@link formatText} returns it. */
  text: string;
  /** The blocks left unformatted, in document order. */
  skipped: FormatSkip[];
  /**
   * The Mermaid blocks found, counted as the lint run counts them: every
   * opened Mermaid fence, closed or not, or 1 for a `.mmd` file.
   */
  diagrams: number;
  /** How many of those blocks the formatter changed. */
  formatted: number;
  /**
   * What changed, in document order: at most one run per Mermaid block,
   * from its first changed line to its last, in input line numbers. Empty
   * when `text` is the input.
   */
  changes: FormatChange[];
}

/**
 * The one run where `after` differs from `before`, trimmed of the lines they
 * share at each end, or `null` when they are the same. `beforeStart` and
 * `afterStart` are the 1-based lines where each begins in its document.
 */
export function changedRun(
  before: string[],
  after: string[],
  beforeStart: number,
  afterStart: number,
): FormatChange | null {
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  if (head === before.length && head === after.length) return null;
  let tail = 0;
  while (
    tail < shorter - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  return {
    startLine: beforeStart + head,
    endLine: beforeStart + before.length - tail - 1,
    formattedStartLine: afterStart + head,
    lines: after.slice(head, after.length - tail),
  };
}

function indentUnit(opts?: FormatOptions): string {
  const indent = opts?.indent ?? 4;
  return indent === 'tab' ? '\t' : ' '.repeat(indent);
}

/**
 * Whether a line leaves a multi-line construct open, so that the lines after it
 * belong to that construct rather than being statements of their own.
 *
 * The constructs are text — a quoted label continued on the next line, an
 * `accDescr { … }` block, a `%%{ … }%%` directive, a state `note … end note` —
 * and their leading whitespace can be part of what renders. The formatter leaves
 * them byte for byte. An odd count of `"` errs towards "open": treating a
 * stray quote as an open string only means the formatter declines to touch the
 * lines after it.
 */
type Region = {
  until: (trimmed: string) => boolean;
  /** Left open at the end, why the body is declined. */
  reason: FormatSkipReason;
} | null;

function openRegion(trimmed: string, family: Family): Region {
  if (trimmed.startsWith('%%{') && !trimmed.includes('}%%')) {
    return { until: (t) => t.includes('}%%'), reason: 'unbalanced-blocks' };
  }
  if (/^accDescr\s*\{/.test(trimmed) && !trimmed.includes('}')) {
    return { until: (t) => t.includes('}'), reason: 'unbalanced-blocks' };
  }
  if (
    family === 'state' &&
    /^note\s+(?:left|right)\s+of\s/i.test(trimmed) &&
    !trimmed.includes(':')
  ) {
    return {
      until: (t) => /^end\s+note\b/i.test(t),
      reason: 'unbalanced-blocks',
    };
  }
  if (!trimmed.startsWith('%%') && countQuotes(trimmed) % 2 === 1) {
    return { until: (t) => countQuotes(t) % 2 === 1, reason: 'open-string' };
  }
  return null;
}

function countQuotes(s: string): number {
  let n = 0;
  for (const ch of s) if (ch === '"') n++;
  return n;
}

/**
 * Whether a statement's trailing whitespace is part of what renders, so the
 * formatter keeps it (beside the cases `layoutBody` handles itself). Under
 * `securityLevel: 'loose'` a class `style` line carries its trailing spaces
 * into the SVG's style attribute, and an ER `classDef` or `style` line with
 * trailing spaces styles its entities differently from the trimmed line. A C4
 * `title` keeps its trailing spaces in the SVG's text, and a flowchart
 * `linkStyle` keeps them in its edge's style, at any security level.
 *
 * gantt and journey read a keyword's argument to the end of the line, so a
 * `title` or `section` keeps its trailing spaces in the SVG's text, a gantt
 * `axisFormat` in every tick label, and `todayMarker off  ` no longer turns
 * the marker off. Every gantt keyword whose argument mermaid's lexer reads that
 * way keeps its tail, matched as that lexer matches it (case-insensitively).
 * Task lines do not: mermaid trims their data.
 */
function tailRenders(trimmed: string, family: Family): boolean {
  if (family === 'flowchart') return /^linkStyle\s/.test(trimmed);
  if (family === 'class') return /^style\s/.test(trimmed);
  if (family === 'er') return /^(?:classDef|style)\s/.test(trimmed);
  if (family === 'c4') return /^title\s/.test(trimmed);
  if (family === 'gantt') return GANTT_TAIL_RE.test(trimmed);
  if (family === 'journey') return /^(?:title|section)\s/i.test(trimmed);
  return false;
}

const GANTT_TAIL_RE =
  /^(?:title|section|dateFormat|axisFormat|tickInterval|includes|excludes|todayMarker|accDescription)\s/i;

type DepthChange = { close: boolean; open: boolean; branch: boolean };

const NO_DEPTH_CHANGE: DepthChange = {
  close: false,
  open: false,
  branch: false,
};

/**
 * How a structural line moves the depth: before it is printed, and after.
 * `null` for a line the formatter cannot place at one depth (block-beta's
 * `inline-block`), which makes it decline the diagram.
 */
function depthChange(trimmed: string, family: Family): DepthChange | null {
  if (trimmed.startsWith('%%')) return NO_DEPTH_CHANGE;
  switch (family) {
    case 'flowchart':
      return {
        close: END_RE.test(trimmed),
        // `subgraph A; B; end` opens and closes on one line.
        open: /^subgraph(?:\s|$)/.test(trimmed) && !trimmed.includes(';'),
        branch: false,
      };
    case 'sequence':
      return {
        close: END_RE.test(trimmed),
        open: SEQUENCE_OPEN_RE.test(trimmed),
        branch: SEQUENCE_BRANCH_RE.test(trimmed),
      };
    case 'state':
      return {
        close: trimmed.startsWith('}'),
        open: /^state\s.*\{$/.test(trimmed),
        branch: false,
      };
    case 'class':
    case 'er':
    case 'c4':
    case 'requirement':
      return braceBlock(trimmed);
    case 'block':
      return blockBetaBlock(trimmed);
    case 'gantt':
    case 'journey':
    case 'flat':
      return NO_DEPTH_CHANGE;
  }
}

/**
 * block-beta `block … end` (and `block:id … end`). Its lexer reads tokens, not
 * lines, so `block` and `end` may share a line with other statements. Only a
 * line that starts with `block` and one that is only `end` are placed; either
 * word anywhere else outside a quoted string makes the formatter decline.
 */
function blockBetaBlock(trimmed: string): DepthChange | null {
  const unquoted = trimmed.replace(/"[^"]*"/g, '""');
  const opener = /^block(?::|\b)/.exec(unquoted);
  const rest = opener ? unquoted.slice(opener[0].length) : unquoted;
  if (unquoted !== 'end' && /\b(?:block|end)\b/.test(rest)) return null;
  return { close: unquoted === 'end', open: opener !== null, branch: false };
}

/**
 * `{ … }` blocks (class bodies and namespaces, ER attribute bodies, C4
 * boundaries and deployment nodes, requirement and element bodies): a line ending in `{` opens one,
 * and a line that is only `}` closes it. A brace anywhere else moves nothing, so
 * a one-line `class A { +x }` stays one statement, and one that leaves a block
 * open or closes one twice makes the formatter decline.
 */
function braceBlock(trimmed: string): DepthChange {
  return {
    close: trimmed === '}',
    open: trimmed.endsWith('{') && !/^accDescr\s*\{/.test(trimmed),
    branch: false,
  };
}

/**
 * Lay out one diagram body: re-indent it by block nesting, trim trailing
 * whitespace, collapse runs of blank lines, and drop blank lines at either end.
 *
 * Only leading whitespace, trailing whitespace and blank lines change — never
 * the text of a statement — so the formatted diagram renders as the original
 * does. flowchart, graph, sequenceDiagram, stateDiagram, classDiagram,
 * block-beta, erDiagram, the C4 types and requirementDiagram are re-indented.
 * gantt, journey, pie, gitGraph, quadrantChart, xychart-beta, sankey-beta,
 * packet-beta, architecture-beta and radar-beta have no nesting, so they keep
 * their indentation and only lose trailing whitespace and extra blank lines.
 * Every other diagram type is kept byte for byte, as are a leading YAML
 * frontmatter block, multi-line text constructs, and the trailing whitespace
 * of a line where it renders (a class `style`, an ER `classDef` or `style`, a
 * C4 `title`, a gantt or journey `title` or `section`). A body whose blocks
 * do not balance (an `end` or `}` with nothing open, or a block left open), or
 * that has a line it cannot place at one depth, is returned unchanged rather
 * than half-formatted, as is one that turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}.
 *
 * Unlike {@link fixBlockBody}, this may change the number of lines, so it is
 * not for hosts that map fixes back line by line.
 *
 * @param body - Raw diagram source (no surrounding fences).
 * @param opts - Indentation (see {@link FormatOptions}).
 * @returns The formatted body, or `body` itself when it is not formatted.
 * @public
 */
export function formatBlockBody(body: string, opts?: FormatOptions): string {
  const laid = layoutBody(body, opts);
  return 'text' in laid ? laid.text : body;
}

/** Whether `fmt` lays out a body of this diagram type at all. */
function isFormattable(body: string): boolean {
  return FAMILIES[detectDiagramType(body)] !== undefined;
}

/**
 * {@link formatBlockBody}, saying why when it declines a body whose type it
 * lays out. A type it does not lay out comes back as `{ text: body }`.
 */
function layoutBody(
  body: string,
  opts?: FormatOptions,
): { text: string } | { skip: FormatSkipReason } {
  const family = FAMILIES[detectDiagramType(body)];
  if (!family) return { text: body };
  if (formattingDisabled(body)) return { skip: 'disabled' };
  const unit = indentUnit(opts);

  const lines = body.split('\n');
  const frontmatter = locateFrontmatter(lines);
  const out: string[] = frontmatter ? lines.slice(0, frontmatter.end + 1) : [];
  const fmLength = out.length;

  let depth = 0;
  let seenHeader = false;
  let region: Region = null;
  let pendingBlank = false;

  for (let i = frontmatter ? frontmatter.end + 1 : 0; i < lines.length; i++) {
    const line = lines[i];
    if (region) {
      out.push(line);
      if (region.until(line.trim())) region = null;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      pendingBlank = out.length > fmLength;
      continue;
    }
    if (pendingBlank) out.push('');
    pendingBlank = false;

    const isHeader = !seenHeader && !trimmed.startsWith('%%');
    const change = isHeader ? NO_DEPTH_CHANGE : depthChange(trimmed, family);
    if (!change) return { skip: 'inline-block' };
    if (change.close) {
      if (depth === 0) return { skip: 'unbalanced-blocks' };
      depth--;
    }
    if (change.branch && depth === 0) return { skip: 'unbalanced-blocks' };
    const level =
      seenHeader && !isHeader ? 1 + depth - (change.branch ? 1 : 0) : 0;

    region = openRegion(trimmed, family);
    // A line that opens a text region keeps its tail: its trailing whitespace
    // may be inside the string it opens. So does a flowchart subgraph header,
    // whose trailing whitespace mermaid reads: `subgraph S ` gets a generated
    // id instead of S, and `subgraph S [T] ` fails to parse (#283).
    const keepsTail =
      region !== null ||
      (family === 'flowchart' && change.open) ||
      tailRenders(trimmed, family);
    if (LIGHT_FAMILIES.has(family)) {
      out.push(keepsTail ? line : line.trimEnd());
    } else {
      const content = keepsTail ? line.trimStart() : trimmed;
      out.push(unit.repeat(level) + content);
    }

    if (isHeader) seenHeader = true;
    if (change.open) depth++;
  }
  if (region) return { skip: region.reason };
  if (depth !== 0) return { skip: 'unbalanced-blocks' };
  return { text: out.join('\n') };
}

/**
 * Format every Mermaid diagram in a document with {@link formatBlockBody},
 * returning the new text. A `.mmd` path formats the whole file as one diagram;
 * anything else is scanned for Mermaid fences as `extractMermaidBlocks` does.
 *
 * Text outside Mermaid blocks is never touched. A fenced block keeps its fence
 * lines and the fence's indentation prefix; one whose lines do not all carry
 * that prefix, an unclosed fence, and a block mixing CRLF and LF are left as
 * they are. A block's line endings are preserved. To learn which blocks were
 * left alone, and why, use {@link formatTextWithReport}.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation.
 * @returns The formatted text, unchanged if nothing needed formatting.
 * @public
 */
export function formatText(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): string {
  return formatTextWithReport(src, opts).text;
}

/**
 * {@link formatText}, also listing each Mermaid block it left unformatted
 * though it lays out that block's diagram type: its blocks do not balance, a
 * string is left open, its lines lack the fence's indentation, it mixes CRLF
 * and LF, its fence is never closed, or it turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}. A block of a type the formatter does
 * not lay out is not listed: leaving it alone is by design, not a skip.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation.
 * @returns The formatted text, the skipped blocks in document order, and how
 * many Mermaid blocks were found and how many of them changed.
 * @public
 */
export function formatTextWithReport(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): FormatReport {
  const skipped: FormatSkip[] = [];
  const changes: FormatChange[] = [];
  if (opts?.path?.endsWith('.mmd')) {
    const unchanged: FormatReport = {
      text: src,
      skipped,
      diagrams: 1,
      formatted: 0,
      changes,
    };
    const skip = (reason: FormatSkipReason): FormatReport => ({
      ...unchanged,
      skipped: [{ line: 1, reason }],
    });
    if (formattingDisabled(src.replace(/\r/g, ''))) return skip('disabled');
    const srcLines = src.split('\n');
    const eol = lineEnding(srcLines);
    if (eol === null) {
      return isFormattable(src.replace(/\r/g, ''))
        ? skip('mixed-line-endings')
        : unchanged;
    }
    const normalized = eol === '\r\n' ? src.replace(/\r\n/g, '\n') : src;
    // A loop, not /\n+$/: that regex is quadratic on a long run of newlines
    // followed by anything else (js/polynomial-redos).
    let end = normalized.length;
    while (end > 0 && normalized[end - 1] === '\n') end--;
    const trailing = end < normalized.length;
    const body = normalized.slice(0, end);
    const laid = layoutBody(body, opts);
    if ('skip' in laid) return skip(laid.skip);
    if (laid.text === body) return unchanged;
    const text = (laid.text + (trailing ? '\n' : '')).replace(/\n/g, eol);
    const run = changedRun(srcLines, text.split('\n'), 1, 1);
    return { ...unchanged, text, formatted: 1, changes: run ? [run] : changes };
  }

  const openRe = makeFenceOpenRe(opts?.fences ?? ALL_FENCE_MARKERS);
  if (!openRe) {
    return { text: src, skipped, diagrams: 0, formatted: 0, changes };
  }
  const lines = src.split('\n');
  const result: string[] = [];
  let diagrams = 0;
  let formatted = 0;
  let i = 0;
  while (i < lines.length) {
    const m = openRe.exec(lines[i]);
    if (!m) {
      // A fence of any other kind is copied through whole: a mermaid fence
      // quoted inside it is content, not a diagram to lay out.
      const next = Math.max(skipFencedBlock(lines, i), i + 1);
      result.push(...lines.slice(i, next));
      i = next;
      continue;
    }
    result.push(lines[i]);
    i++;
    diagrams++;
    const line = i; // the opening fence, 1-based
    const prefix = m[1];
    const closeRe = makeFenceCloseRe(prefix, m[2]);
    const start = i;
    while (i < lines.length && !closeRe.test(lines[i])) i++;
    const bodyLines = lines.slice(start, i);
    if (i >= lines.length) {
      // Unclosed: leave it for --fix, which knows how to close it.
      if (isFormattable(looseBody(bodyLines, prefix))) {
        skipped.push({ line, reason: 'unclosed-fence' });
      }
      result.push(...bodyLines);
      continue;
    }
    const fenced = formatFenced(bodyLines, prefix, opts);
    if ('skip' in fenced) {
      skipped.push({ line, reason: fenced.skip });
      result.push(...bodyLines);
    } else {
      if (fenced.lines !== bodyLines) formatted++;
      const run = changedRun(
        bodyLines,
        fenced.lines,
        start + 1,
        result.length + 1,
      );
      if (run) changes.push(run);
      result.push(...fenced.lines);
    }
    result.push(lines[i]); // the closing fence
    i++;
  }
  return { text: result.join('\n'), skipped, diagrams, formatted, changes };
}

/** `'\r\n'` or `'\n'` if every line ending in `lines` agrees, else `null`. */
function lineEnding(lines: string[]): '\r\n' | '\n' | null {
  // The last element follows the last newline (or is the whole text), so it
  // has no line ending of its own.
  const ended = lines.slice(0, -1);
  if (ended.length === 0) return '\n';
  const crlf = ended.filter((l) => l.endsWith('\r')).length;
  if (crlf === 0) return '\n';
  return crlf === ended.length ? '\r\n' : null;
}

/**
 * A fenced block's body as best it can be read when it cannot be formatted,
 * only to tell its diagram type: CRs dropped, and the fence's indentation
 * removed where a line has it.
 */
function looseBody(bodyLines: string[], prefix: string): string {
  return bodyLines
    .map((raw) => {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      return line.startsWith(prefix) ? line.slice(prefix.length) : line;
    })
    .join('\n');
}

function formatFenced(
  bodyLines: string[],
  prefix: string,
  opts?: FormatOptions,
): { lines: string[] } | { skip: FormatSkipReason } {
  const unchanged = { lines: bodyLines };
  const loose = looseBody(bodyLines, prefix);
  if (formattingDisabled(loose)) return { skip: 'disabled' };
  const decline = (reason: FormatSkipReason) =>
    isFormattable(loose) ? { skip: reason } : unchanged;
  const crCount = bodyLines.filter((l) => l.endsWith('\r')).length;
  if (crCount !== 0 && crCount !== bodyLines.length) {
    return decline('mixed-line-endings');
  }
  const cr = crCount === 0 ? '' : '\r';
  const stripped: string[] = [];
  for (const raw of bodyLines) {
    const line = cr ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) stripped.push(line.slice(prefix.length));
    else if (line.trim().length === 0) stripped.push('');
    else return decline('fence-indent');
  }
  const body = stripped.join('\n');
  const laid = layoutBody(body, opts);
  if ('skip' in laid) return laid;
  if (laid.text === body) return unchanged;
  return {
    lines: laid.text
      .split('\n')
      .map((l) => (l.length === 0 ? cr : `${prefix}${l}${cr}`)),
  };
}
