/**
 * Edge-extraction helper for Mermaid flowchart/graph diagrams.
 *
 * Consumed by higher-level semantic rules (no-duplicate-edges, no-self-loop,
 * no-orphan-nodes) that need a clean list of directed node→node pairs without
 * having to re-implement operator parsing individually.
 *
 * @module edges
 */

import { forwardIndexOf } from './forward-index.js';
import { ID_CHARS } from './id-chars.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * A single directed edge extracted from a flowchart/graph body line.
 *
 * @public
 */
export interface Edge {
  /** Source node id. */
  source: string;
  /** Target node id. */
  target: string;
  /** 1-indexed line within the diagram body where the edge appears. */
  line: number;
  /**
   * Edge label text (pipe label `|...|` or inline text `-- text -->` /
   * `-. text .->` / `== text ==>`), trimmed. `undefined` when the edge has
   * no label. Used by `no-duplicate-edges` to distinguish edges that differ
   * only in label from true duplicates.
   */
  label?: string;
}

// ---------------------------------------------------------------------------
// Internal constants
// ---------------------------------------------------------------------------

/**
 * Structural keywords that begin a line but never contain a link operator.
 * Any line whose first whitespace-trimmed token matches one of these is skipped
 * without further parsing (most are excluded naturally since they carry no
 * operator, but being explicit makes the guard cheap and clear).
 */
const SKIP_KEYWORDS = new Set([
  'flowchart',
  'graph',
  'subgraph',
  'end',
  'direction',
  'click',
  'style',
  'classDef',
  'class',
  'linkStyle',
]);

/** An `accTitle:` or one-line `accDescr:` statement. */
const ACC_LINE_RE = /^acc(?:Title|Descr)\s*:/;

/** The characters a link can start with. */
const LINK_START = 'ox<-=~';

/**
 * A link whose first characters settle it, tried before any other:
 *   1. Circle/cross both-ends:  `o--+o` `x--+x`
 *   2. Bidirectional:           `<--+>`
 *   3. Left arrow:              `<--+`  (must come before plain dashes)
 *   4. Circle/cross one-end:    `--+o` `--+x` `o--+` `x--+`
 *
 * Sticky, like the patterns below: {@link linkAt} tries each at one place.
 */
const HEADED_LINK_RE =
  /o-{2,}o|x-{2,}x|<-{2,}>|<-{2,}|-{2,}o|-{2,}x|o-{2,}|x-{2,}/y;

/**
 * The opening of a link with inline text, through the text's first character:
 * `-- text`, `-. text`, `== text`. Captures [1]=the opener, [2]=the blanks
 * after it, which only `-.` can do without.
 */
const INLINE_LINK_RE = /(-{2}|={2}|-\.)(\s*)\S/y;

/**
 * What closes a link's inline text, by its opener: the arrow, and the plain
 * link that closes it only when no arrow follows.
 */
const INLINE_CLOSERS: Record<string, readonly [string, string]> = {
  '--': ['-->', '---'],
  '-.': ['.->', '.-'],
  '==': ['==>', '==='],
};

/** The characters `.` does not match, which end a link's inline text. */
const LINE_BREAKS = ['\r', '\u2028', '\u2029'];

/**
 * A link with no inline text, longest first:
 *   1. Dotted extended:  `-..+->` `-..+-`
 *   2. Dotted plain:     `-.->` `-.-`
 *   3. Thick:            `={3,}` `={2,}>`
 *   4. Invisible:        `~~~`
 *   5. Dashed:           `-{2,}>` `-{3,}`
 *
 * Note: bare `==` is intentionally omitted (not a valid Mermaid flowchart link).
 */
const PLAIN_LINK_RE =
  /-\.\.+->|-\.\.+(?!>)|-\.->|-\.-|={3,}>|={3,}|==>|~~~|-{2,}>|-{3,}/y;

/** The pipe label `|...|` that may follow any link. Captures [1]=its text. */
const PIPE_LABEL_RE = /\s*\|([^|]*)\|/y;

/**
 * A node id is word characters and hyphens, in any script (`ID_CHARS`).  After
 * de-bracketing we extract just the leading id token from a (possibly padded)
 * group segment.
 */
const ID_RE = new RegExp(`^[${ID_CHARS}][${ID_CHARS}-]*`);

// ---------------------------------------------------------------------------
// Bracket stripping
// ---------------------------------------------------------------------------

/**
 * How deep brackets inside a label are stripped. Each pass can take off as
 * little as one level, so without a limit a line of nested brackets costs one
 * pass over the line per level. No real label comes near it.
 */
const MAX_NESTING = 100;

/**
 * `open`, text without the character `stop`, then `close`. An opener that
 * another one precedes with no `stop` between them is skipped: both would run
 * to the same `stop`, so the first has already failed there. Without that, a
 * line of brackets that never close costs one scan to its end for each.
 */
function shapeRe(open: string, stop: string, close: string): RegExp {
  return new RegExp(
    `${open}(?<!${open}[^${stop}]*?${open})[^${stop}]*${close}`,
    'g',
  );
}

const SHAPE_RES = [
  // double brackets first (most specific)
  shapeRe('\\[\\[', '\\]', '\\]\\]'),
  shapeRe('\\(\\(', ')', '\\)\\)'),
  shapeRe('\\(\\[', '\\]', '\\]\\)'),
  shapeRe('\\{\\{', '}', '\\}\\}'),
  // single brackets
  shapeRe('\\[', '\\]', '\\]'),
  /\([^()]*\)/g,
  /\{[^{}]*\}/g,
];

/**
 * Remove all shape-bracket contents from `line`, keeping only the bare node
 * id before each bracket.  Strips iteratively (innermost first) until no more
 * shape brackets remain, so nested forms like `A([...])` collapse correctly.
 *
 * Shapes handled (in order, innermost brackets resolved first):
 *   `[[...]]`  subroutine
 *   `((...))` circle
 *   `([...])` stadium
 *   `{{...}}` hexagon
 *   `[...]`   rectangle
 *   `(...)` rounded
 *   `{...}`   rhombus
 *
 * A quoted string inside brackets (e.g. `["a --> b"]`) is stripped along with
 * the rest of the bracket content, which is the whole point: operators and
 * pipes inside labels must vanish before operator scanning.
 */
function stripBrackets(line: string): string {
  // Iterate until stable — handles nesting like `A([ Stadium ])`.
  let current = line;
  for (let pass = 0; pass < MAX_NESTING; pass++) {
    const next = SHAPE_RES.reduce((text, re) => text.replace(re, ''), current);
    if (next === current) break;
    current = next;
  }
  return current;
}

// ---------------------------------------------------------------------------
// Link scanning
// ---------------------------------------------------------------------------

/** One link on a line: where it stands, its pipe label included, and its label. */
interface Link {
  start: number;
  end: number;
  /**
   * The pipe label `|...|`, or else the inline text of `-- text -->`,
   * `-. text .->` or `== text ==>`, trimmed. `undefined` with neither.
   */
  label?: string;
}

/** Where a sticky pattern's match at `at` ends, or -1. */
function matchEnd(re: RegExp, line: string, at: number): number {
  re.lastIndex = at;
  return re.test(line) ? re.lastIndex : -1;
}

/**
 * The links on a line, in order, over a line with its brackets stripped. The
 * text between two of them is a node group.
 *
 * One pass, with a link's closer looked up rather than searched for: a single
 * pattern for the whole link runs to the end of the line from every `--` that
 * nothing closes, which is quadratic on a line of them. Diagram bodies are
 * user input, and this reads them ahead of any parse.
 */
function findLinks(line: string): Link[] {
  const links: Link[] = [];
  const next = forwardIndexOf(line);
  let at = 0;
  while (at < line.length) {
    const link = LINK_START.includes(line[at]) ? linkAt(line, at, next) : null;
    if (link === null) {
      at++;
      continue;
    }
    PIPE_LABEL_RE.lastIndex = link.end;
    const pipe = PIPE_LABEL_RE.exec(line);
    if (pipe !== null) {
      link.end = PIPE_LABEL_RE.lastIndex;
      link.label = pipe[1].trim();
    }
    links.push(link);
    at = link.end;
  }
  return links;
}

/** The link that starts at `at`, without its pipe label, or `null`. */
function linkAt(
  line: string,
  at: number,
  next: (text: string, from: number) => number,
): Link | null {
  const headed = matchEnd(HEADED_LINK_RE, line, at);
  if (headed !== -1) return { start: at, end: headed };
  const inline = inlineLinkAt(line, at, next);
  if (inline !== null) return inline;
  const plain = matchEnd(PLAIN_LINK_RE, line, at);
  return plain === -1 ? null : { start: at, end: plain };
}

/** The link with inline text that starts at `at`, or `null`. */
function inlineLinkAt(
  line: string,
  at: number,
  next: (text: string, from: number) => number,
): Link | null {
  INLINE_LINK_RE.lastIndex = at;
  const opening = INLINE_LINK_RE.exec(line);
  if (opening === null) return null;
  const [, opener, blanks] = opening;
  if (blanks === '' && opener !== '-.') return null;
  // The text's first character is never part of the closer.
  const from = INLINE_LINK_RE.lastIndex;

  for (const closer of INLINE_CLOSERS[opener]) {
    let close = next(closer, from);
    if (close === -1) continue;
    const broken = LINE_BREAKS.some((br) => {
      const brokenAt = next(br, from);
      return brokenAt !== -1 && brokenAt < close;
    });
    if (broken) continue;
    let end = close + closer.length;
    // A dashed or thick closer is a run: `-- text ---->`, `-- text ----`.
    const dash = opener[1];
    if (dash !== '.') while (close > from && line[close - 1] === dash) close--;
    if (closer === '---') while (line[end] === dash) end++;
    // Text written against `-.` is not read as a label.
    if (blanks === '') return { start: at, end };
    return { start: at, end, label: line.slice(from - 1, close).trim() };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Core extraction logic
// ---------------------------------------------------------------------------

/**
 * Extract directed node-to-node edges from the lines of a flowchart/graph body.
 *
 * `lines` is the body already split on `'\n'` (1-indexed by array position + 1).
 * Comment lines (`%%`...) are skipped entirely.  Returns one {@link Edge} per
 * source→target pair, expanding multi-node `&`-groups and chains.
 *
 * Each edge carries an optional {@link Edge.label} — the pipe label or inline
 * text label of its connector, trimmed, or `undefined` for unlabeled edges.
 *
 * @param lines - Body lines (0-indexed array, 1-indexed for `Edge.line`).
 * @returns All directed edges found in the body.
 * @public
 */
export function extractEdges(lines: string[]): Edge[] {
  const result: Edge[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1; // 1-indexed
    const raw = lines[i];
    const trimmed = raw.trim();

    // Skip blank and comment lines.
    if (trimmed.length === 0 || trimmed.startsWith('%%')) continue;

    // Skip structural keyword lines (they never carry link operators).
    const firstToken = trimmed.split(/\s+/)[0];
    if (SKIP_KEYWORDS.has(firstToken)) continue;
    // A title is text, whatever links it names: `accTitle: A --> B`.
    if (ACC_LINE_RE.test(trimmed)) continue;

    // Strip shape-bracket contents so operators/pipes inside node labels vanish.
    // This MUST happen before any pipe-label or operator scanning.
    const bracketStripped = stripBrackets(trimmed);

    // Find the links; with none, there is nothing to do.
    const links = findLinks(bracketStripped);
    if (links.length === 0) continue;

    // The node groups are the text before, between and after the links.
    const groups: string[] = [];
    let from = 0;
    for (const link of links) {
      groups.push(bracketStripped.slice(from, link.start));
      from = link.end;
    }
    groups.push(bracketStripped.slice(from));

    // Parse each group token into its constituent ids (split on `&`).
    const groupIds: string[][] = groups.map((seg) =>
      seg
        .split('&')
        .map((part) => {
          const m = part.trim().match(ID_RE);
          return m ? m[0] : '';
        })
        .filter((id) => id.length > 0),
    );

    // Emit cartesian product edges for each consecutive pair of groups.
    // Each link carries its own label (pipe or inline).
    for (let g = 0; g + 1 < groupIds.length; g++) {
      const sources = groupIds[g];
      const targets = groupIds[g + 1];
      const { label } = links[g];
      for (const source of sources) {
        for (const target of targets) {
          result.push({ source, target, line: lineNum, label });
        }
      }
    }
  }

  return result;
}
