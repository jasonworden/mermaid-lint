import type { Block } from '../extract.js';
import { forwardIndexOf } from '../forward-index.js';
import { ID_CHARS } from '../id-chars.js';

/**
 * A flowchart node id. It may start with a digit (e.g. 1[Start]) and be in any
 * script (`可见的世界A[…]`): `ID_CHARS`, never `\w`, which reads that node as
 * `A`. Sticky: `nodeDeclarations` tries it at each place it has not skipped.
 */
const NODE_ID_RE = new RegExp(
  `(?<![${ID_CHARS}])[${ID_CHARS}][${ID_CHARS}-]*`,
  'y',
);

/**
 * The seven most common flowchart node shapes, most specific first: what
 * opens each, the character its label cannot hold, and what closes it there.
 */
const NODE_SHAPES: ReadonlyArray<readonly [string, string, string]> = [
  ['[[', ']', ']]'],
  ['((', ')', '))'],
  ['([', ']', '])'],
  ['{{', '}', '}}'],
  ['[', ']', ']'],
  ['(', ')', ')'],
  ['{', '}', '}'],
];

// Mermaid flowchart direction tokens that may follow `flowchart`/`graph`.
export const DIRECTION_RE = /^(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b/;

/**
 * Flowchart statements that name nodes without declaring one, so their
 * bracketed text is never a node shape: `click C call callback()` passes the
 * callback's argument list in parentheses, which read as a node `callback`
 * with an empty label (#218). `style`, `classDef`, `linkStyle` and `class`
 * never declare a node either, and are skipped for the same reason
 * `extractEdges` skips them; mermaid rejects a parenthesized value such as
 * `fill:rgb(1,2,3)` in them, so they cannot reach this scan on a diagram that
 * renders. An `accTitle:` or one-line `accDescr:` is a title, whatever
 * brackets its text holds: `accTitle: flow(one)` declares no node `flow`.
 */
const NON_DECLARING_STATEMENT_RE =
  /^(?:click|style|classDef|linkStyle|class)(?:\s|$)|^acc(?:Title|Descr)\s*:/;

/**
 * True when a flowchart line may declare nodes, so {@link nodeDeclarations}
 * should scan it. False for `%%` comments and for {@link NON_DECLARING_STATEMENT_RE}.
 */
export function mayDeclareNodes(line: string): boolean {
  const trimmed = line.trimStart();
  return !trimmed.startsWith('%%') && !NON_DECLARING_STATEMENT_RE.test(trimmed);
}

/** A closed `"…"` string: mermaid's flowchart lexer has no escape inside one. */
const QUOTED_RE = /"[^"]*"/g;

/**
 * The node declarations on one flowchart line, as `{ id, label }` in source
 * order. Text inside a quoted string is label text, so it never declares a
 * node: a KaTeX `\text{fast}` in a `$$…$$` edge label is not a rhombus `text`
 * (#202). The scan therefore runs over a copy with every quoted string's
 * contents blanked, and each label is sliced from the original line at the
 * same offsets — so a quoted label keeps its brackets and quotes.
 *
 * A link's inline text is label text too, and mermaid takes brackets in it
 * unquoted (`A -- call(x) --> B`), so the scan steps over it
 * ({@link inlineLinkTextEnd}) and reads no node `call` there.
 */
export function* nodeDeclarations(
  line: string,
): Generator<{ id: string; label: string }> {
  const masked = line.replace(
    QUOTED_RE,
    (s) => `"${' '.repeat(s.length - 2)}"`,
  );
  const next = forwardIndexOf(masked);
  const unclosed = new Set<string>();
  // An id with no shape after it has none from any later place in it either,
  // so ids are not looked for again before this.
  let noShapeBefore = 0;
  let at = 0;
  while (at < masked.length) {
    NODE_ID_RE.lastIndex = at;
    if (at >= noShapeBefore && NODE_ID_RE.test(masked)) {
      const idEnd = NODE_ID_RE.lastIndex;
      const shape = nodeShapeAt(masked, idEnd, next);
      if (shape !== null) {
        const id = line.slice(at, idEnd);
        at = shape.end;
        yield { id, label: line.slice(...shape.label).trim() };
        continue;
      }
      noShapeBefore = idEnd;
    }
    const end = inlineLinkTextEnd(masked, at, unclosed);
    at = end === -1 ? at + 1 : end;
  }
}

/**
 * The node shape that opens at `at`: where its label stands and where the
 * shape ends, or `null`. `next` finds the closer, so that a line of shapes
 * that never close costs one search, not one each.
 */
function nodeShapeAt(
  line: string,
  at: number,
  next: (text: string, from: number) => number,
): { label: [number, number]; end: number } | null {
  for (const [open, stop, close] of NODE_SHAPES) {
    if (!line.startsWith(open, at)) continue;
    const start = at + open.length;
    const end = next(stop, start);
    if (end !== -1 && line.startsWith(close, end)) {
      return { label: [start, end], end: end + close.length };
    }
  }
  return null;
}

/**
 * Where a link's inline text ends, when one opens at `at`: the index after
 * its closing link, or -1. The three forms mermaid's flowchart lexer reads
 * are `-- text -->`, `-. text .->` and `== text ==>`, with or without blanks
 * and with any closing link (`---`, `--x`, `.-`, `===`). An opener is one
 * that is not itself a link (`-->`, `---`, `--x`, `--o`, `-.-`, `==>`), and
 * its text runs to the first closer (`--`, `.-`, `==`), as mermaid's does.
 *
 * `unclosed` holds the closers this line has run out of: once an opener
 * finds none, no later one can, so a line of them costs one search, not one
 * each.
 */
function inlineLinkTextEnd(
  line: string,
  at: number,
  unclosed: Set<string>,
): number {
  const next = line[at + 1];
  const after = line[at + 2] ?? '';
  let closer: string;
  if (line[at] === '-' && next === '-') {
    if (line[at - 1] === '-' || after === '' || '->xo'.includes(after))
      return -1;
    closer = '--';
  } else if (line[at] === '-' && next === '.') {
    if (after === '' || after === '.' || after === '-') return -1;
    closer = '.-';
  } else if (line[at] === '=' && next === '=') {
    if (line[at - 1] === '=' || after === '' || '=>xo'.includes(after))
      return -1;
    closer = '==';
  } else {
    return -1;
  }
  if (unclosed.has(closer)) return -1;
  const close = line.indexOf(closer, at + 2);
  if (close === -1) {
    unclosed.add(closer);
    return -1;
  }
  // The rest of the closing link: its run of `-` or `=`, then an arrow head.
  let end = close + 2;
  const run = closer[1];
  while (line[end] === run) end++;
  if (line[end] === '>' || line[end] === 'x' || line[end] === 'o') end++;
  return end;
}

export function isFlowchartOrGraph(block: Block): boolean {
  return block.type === 'flowchart' || block.type === 'graph';
}

/**
 * Diagram types written in flowchart's node-and-edge syntax, which the
 * flowchart node and edge rules read. `swimlane-beta` is flowchart outright —
 * mermaid builds it from flowchart's own parser and DB, and only swaps the
 * layout. `agentflow` has a grammar of its own, but declares nodes as
 * `id["label"]`, links them with flowchart's arrows, and keeps the last label
 * when an id is declared twice, as flowchart does. Its `flow` containers share
 * that id namespace, so a `flow id["…"]` header counts as a declaration.
 *
 * The header rules (`prefer-flowchart`, `require-direction`) stay on
 * {@link isFlowchartOrGraph}: they are about the `flowchart` keyword itself.
 */
export function usesFlowchartSyntax(block: Block): boolean {
  return (
    isFlowchartOrGraph(block) ||
    block.type === 'swimlane-beta' ||
    block.type === 'agentflow' ||
    block.type === 'agentflow-beta'
  );
}

export function isGantt(block: Block): boolean {
  return block.type === 'gantt';
}

/**
 * Count of leading whitespace characters (each counts as one column). The
 * mindmap, treemap, kanban, and ishikawa hierarchies are all indentation-based, and
 * Mermaid measures their indent in characters — a tab counts as one, same as a
 * space.
 */
export function indentWidth(line: string): number {
  let n = 0;
  while (n < line.length && (line[n] === ' ' || line[n] === '\t')) n++;
  return n;
}

/**
 * Count the whitespace run immediately *before* `start`. Mermaid's indentation
 * terminals match wherever they sit rather than only at a line's start, so a
 * statement that follows something else on its line is indented by the gap in
 * between — `accDescr { d } "A"` indents `"A"` by one. For a token that does
 * open its line this is {@link indentWidth}; the two only diverge mid-line.
 */
export function precedingIndent(line: string, start: number): number {
  let n = start;
  while (n > 0 && (line[n - 1] === ' ' || line[n - 1] === '\t')) n--;
  return start - n;
}

/**
 * A `%%` comment, through the end of its line. The lookbehind takes the first
 * `%%` only: the ones after it are inside the comment, and trying each of them
 * is quadratic on a line of `%%` that `.*$` cannot reach the end of.
 */
export const TRAILING_COMMENT_RE = /%%(?<!%%.*?%%).*$/;

/** The types whose lexer reads `ACCTITLE` as `accTitle` too, bar `-beta`. */
export const ACC_ANY_CASE = new Set([
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'sequenceDiagram',
  'gantt',
  'journey',
  'timeline',
  'quadrantChart',
  'xychart',
  'requirementDiagram',
  'kanban',
]);

/** An `accTitle:` or `accDescr:` with no text on its line; [1]=the keyword. */
export const BLANK_ACC_RE = /^\s*(accTitle|accDescr)[ \t]*:[ \t]*\r?$/;

/**
 * The index of the line mermaid reads as the text of a blank `accTitle:` or
 * `accDescr:` at `from`: the next one, past blank lines, directives and
 * comments. `undefined` when there is none, or when `commentIsText` (an
 * agentflow, whose lexer keeps comments) and a comment comes first.
 */
export function blankTextLine(
  lines: string[],
  from: number,
  commentIsText: boolean,
): number | undefined {
  for (let i = from + 1; i < lines.length; i++) {
    const text = lines[i].trimStart();
    if (text === '' || text.startsWith('%%{')) continue;
    if (!text.startsWith('%%')) return i;
    if (commentIsText) return undefined;
  }
  return undefined;
}

/** Mutable cursor for {@link scanAccDescr}, one per body scan. */
export interface AccDescrState {
  /** True while inside a block whose `}` has not arrived yet. */
  open: boolean;
}

/** The opening line of an `accDescr { … }` block. */
const ACC_DESCR_OPEN_RE = /^accDescr\s*\{/;
const ACC_DESCR_OPEN_ANY_CASE_RE = /^accDescr\s*\{/i;

/** A bare `accDescr` whose `{` opens on a later line. */
export const ACC_DESCR_BARE_RE = /^accDescr$/;
const ACC_DESCR_BARE_ANY_CASE_RE = /^accDescr$/i;

/**
 * What a caller should do with a line, once the `accDescr` scan has seen it.
 * `null` means the line is not part of a block and should be handled normally;
 * {@link CONSUME_LINE} means skip it entirely; any other number is an offset
 * into the raw line at which real statements resume.
 */
export const CONSUME_LINE = -1;

/**
 * Advance an `accDescr { … }` block scan by one line, and say what is left of
 * that line to read.
 *
 * Four diagram types need this and none of them can share a single answer,
 * because their grammars differ in one respect: whether a statement may follow
 * the block's closing `}` on the same line. `treemap-beta` and `treeView-beta`
 * allow it — `accDescr { d } "A"` declares a row — so they pass
 * `statementMayFollow` and resume at the returned offset. `wardley-beta` and
 * `eventmodeling` reject two statements on one line outright, so nothing can
 * follow the brace and they consume the whole line. All four were probed
 * against mermaid 11.15.0 and are pinned in `mermaid-behavior.test.ts`.
 *
 * The lookahead for the bare form walks an index rather than
 * `lines.slice(i + 1).find(…)`: the slice copies the whole remaining body, so a
 * body of nothing but bare `accDescr` lines re-copies it once per line —
 * quadratic, and reachable, since `checkSemantics` runs ahead of any parse.
 *
 * `anyCase` is for a type whose lexer reads `ACCDESCR {` too.
 */
export function scanAccDescr(
  state: AccDescrState,
  lines: string[],
  i: number,
  statementMayFollow: boolean,
  anyCase = false,
): number | null {
  const raw = lines[i];
  const trimmed = raw.trim();
  // Offset of `trimmed` within `raw`, so an index found in the former maps
  // back onto the latter.
  const lead = raw.length - raw.trimStart().length;

  const resumeAfter = (closeInTrimmed: number): number =>
    statementMayFollow ? lead + closeInTrimmed + 1 : CONSUME_LINE;

  if (state.open) {
    const close = trimmed.indexOf('}');
    if (close === -1) return CONSUME_LINE;
    state.open = false;
    return resumeAfter(close);
  }

  if (
    (anyCase ? ACC_DESCR_OPEN_ANY_CASE_RE : ACC_DESCR_OPEN_RE).test(trimmed)
  ) {
    const close = trimmed.indexOf('}', trimmed.indexOf('{'));
    if (close === -1) {
      state.open = true;
      return CONSUME_LINE;
    }
    return resumeAfter(close);
  }

  if (
    (anyCase ? ACC_DESCR_BARE_ANY_CASE_RE : ACC_DESCR_BARE_RE).test(trimmed)
  ) {
    // Only whitespace may separate the keyword from its brace, so anything
    // else on the next non-blank line means this never lexed as an `accDescr`
    // and the lines after it are ordinary statements.
    let next = i + 1;
    while (next < lines.length && lines[next].trim() === '') next++;
    if (next < lines.length && lines[next].trim().startsWith('{')) {
      state.open = true;
    }
    return CONSUME_LINE;
  }

  return null;
}

/** The most of a name that a message quotes when it stands elsewhere. */
const QUOTED_NAME_MAX = 60;

/**
 * A name from another line, cut to a readable length. One long name that many
 * findings quote would otherwise make their messages grow with the square of
 * the body.
 */
export function clipName(name: string): string {
  return name.length > QUOTED_NAME_MAX
    ? `${name.slice(0, QUOTED_NAME_MAX)}…`
    : name;
}

export function parseCsvCells(raw: string): string[] | null {
  if (raw === '') return [];

  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === ',' && !inQuotes) {
      cells.push(current);
      current = '';
      continue;
    }

    current += ch;
  }

  if (inQuotes) return null;
  cells.push(current);
  return cells;
}

/**
 * Strip the trailing colon `radar-beta:` is allowed to carry. Radar is the only
 * diagram whose grammar accepts a colon after the keyword — `xychart-beta:` and
 * `treemap-beta:` are both parse errors — and `detectDiagramType` reports the
 * header verbatim, so the colon reaches `block.type`. Every `-beta` suffix test
 * goes through here so that form is not silently exempt from the beta rules.
 */
export function stripHeaderColon(type: string): string {
  return type.endsWith(':') ? type.slice(0, -1) : type;
}

export function commaItemCount(value: string): number {
  return parseCsvCells(value)?.length ?? 0;
}
