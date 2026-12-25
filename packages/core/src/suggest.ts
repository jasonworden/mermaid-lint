// Source-reading helpers that work out what an author meant from the text of
// the diagram alone: the corrected line for a handful of common mistakes, and
// where a missing `end` belongs. They read no parser output;
// `hints.ts` decides when each applies.
import { FLOWCHART_DIRECTIONS } from './directions.js';
import { locateHeader } from './header.js';
import { ID_CHARS } from './id-chars.js';
import { LINK_START_RE, blankQuoted } from './shapes.js';

/** The body's header: its 1-indexed line, trimmed text, and verbatim source. */
export function headerOf(
  body: string,
): { line: number; text: string; raw: string } | undefined {
  const lines = body.split('\n');
  const { line, text } = locateHeader(lines);
  return text.length === 0 ? undefined : { line, text, raw: lines[line - 1] };
}

/** Replace the nth whitespace-delimited word of `line`, keeping its spacing. */
export function replaceWord(
  line: string,
  index: number,
  replacement: string,
): string {
  const pattern = index === 0 ? /^(\s*)(\S+)/ : /^(\s*\S+\s+)(\S+)/;
  return line.replace(pattern, (_match, head: string) => head + replacement);
}

export const NOTE_PREFIX_RE = /^\s*Note\s+(over|left of|right of)\s+/i;

/**
 * A `Note` line split into its opening (`Note over `), its actors and its
 * text, for a note written with no colon between the last two: `Note over
 * A, B hello` is `A, B` and `hello`. `undefined` when the line is no note,
 * or has no text after its actors.
 *
 * Scanned by hand, not with one pattern: a pattern for a comma-separated
 * list followed by free text backtracks polynomially on a long line of
 * commas.
 */
export function noteParts(
  source: string,
): { head: string; actors: string; text: string } | undefined {
  const prefix = NOTE_PREFIX_RE.exec(source);
  if (prefix === null) return undefined;
  const head = prefix[0];
  const rest = source.slice(head.length);
  const isSpace = (i: number) => /\s/.test(rest.charAt(i));
  const isName = (i: number) =>
    i < rest.length && !isSpace(i) && rest.charAt(i) !== ',';
  // Where each prefix of the actor list ends: after the first actor, after
  // the second, and so on. Only `over` takes a list.
  const ends: number[] = [];
  let at = 0;
  for (;;) {
    const start = at;
    while (isName(at)) at++;
    if (at === start) break;
    ends.push(at);
    if (prefix[1].toLowerCase() !== 'over') break;
    let next = at;
    while (isSpace(next)) next++;
    if (rest.charAt(next) !== ',') break;
    next++;
    while (isSpace(next)) next++;
    at = next;
  }
  // The longest list that leaves a space and some text after it.
  for (let i = ends.length - 1; i >= 0; i--) {
    const tail = rest.slice(ends[i]);
    const text = tail.trimStart();
    if (text.length > 0 && text.length < tail.length) {
      return { head, actors: rest.slice(0, ends[i]), text };
    }
  }
  return undefined;
}

/**
 * An arrow whose target is a bare `end` and nothing else. Built from
 * {@link LINK_START_RE} rather than re-spelled, so there is one definition of
 * what a link looks like and no second place to re-remember the `-{1,2}>` form.
 */
export const ARROW_TO_BARE_END_RE = new RegExp(
  `(?:${LINK_START_RE.source})\\s*end\\s*$`,
);
export const TRAILING_END_RE = /end(\s*)$/;

/**
 * Two bare words where a node id belongs, followed by a link. Kept to the
 * two-word shape on purpose: with three or more, which words form the id and
 * which the label is a guess. The words are in any script (`ID_CHARS`).
 */
export const SPACE_IN_ID_RE = new RegExp(
  String.raw`^(\s*)([${ID_CHARS}]+)\s+([${ID_CHARS}]+)(\s+-{1,2}>)`,
);

/**
 * A bracket pair holding an unquoted `(`. The text before the paren excludes
 * `(` so the two runs can never match the same characters — adjacent unbounded
 * quantifiers over overlapping classes are what `js/polynomial-redos` flags.
 *
 * This locates a *candidate* only. Which shape the pair belongs to, and hence
 * where the label to quote actually starts and ends, is {@link shapeLabelSpan}'s
 * question — see the rule.
 */
export const UNQUOTED_PAREN_LABEL_RE = /\[[^"'[\]()]*\([^"'[\]]*\]/;

/**
 * Block keywords mermaid closes with `end`, partitioned by diagram type.
 *
 * The partition is the whole point. `loop`, `alt`, `opt`, `par`, `critical`,
 * `rect` and `break` are sequence-diagram keywords and every one of them is a
 * legal flowchart *node id* — `flowchart LR / loop --> retry` opens no block at
 * all. One combined set invented a block from that node and told the author it
 * was never closed.
 *
 * block-beta's `block` opens a block only bare or as `block:ID`; anything else
 * starting with those letters (the `block-beta` header itself, or a node id
 * like `blocks`) does not.
 */
export const BLOCK_OPEN_RE_FOR = new Map([
  ['flowchart', /^(subgraph)\b/],
  ['graph', /^(subgraph)\b/],
  ['sequenceDiagram', /^(loop|alt|opt|par_over|par|critical|rect|break|box)\b/],
  ['block-beta', /^(block)(?=:|\s*$)/],
  ['block', /^(block)(?=:|\s*$)/],
]);
export const BLOCK_END_RE = /^end\b/;

/**
 * The keyword that continues an open block at its own indent rather than
 * closing it: an `alt`'s `else` sits level with the `alt`, and is still inside.
 */
export const BLOCK_CONTINUE_RE_FOR = new Map([
  ['alt', /^else\b/],
  ['par', /^and\b/],
  ['par_over', /^and\b/],
  ['critical', /^option\b/],
]);

/** The block left open, and where indentation says its `end` goes. */
export interface UnclosedBlock {
  keyword: string;
  /**
   * The trimmed statement the missing `end` belongs before, `null` for the end
   * of the diagram, or `undefined` when indentation cannot decide.
   */
  before?: string | null;
}

/**
 * The innermost block keyword left open at the end of the body, or `undefined`
 * — including when the diagram type has no `end`-closed blocks we model, since
 * inventing one is worse than declining.
 *
 * A keyword only opens a block at the start of a line *and* with no link on
 * that line: `subgraph` inside a node label is label text, and `loop --> retry`
 * is a node statement. Frontmatter, the header and `%%` comments are skipped
 * entirely.
 *
 * Indentation is read alongside, for a hint only: see {@link placeMissingEnd}.
 */
export function unclosedBlock(
  body: string,
  type: string,
): UnclosedBlock | undefined {
  const openRe = BLOCK_OPEN_RE_FOR.get(type);
  if (openRe === undefined) return undefined;

  const lines = body.split('\n');
  const statements: Statement[] = [];
  const stack: string[] = [];
  const headerIndex = locateHeader(lines).line - 1;

  for (let i = headerIndex + 1; i < lines.length; i++) {
    const text = lines[i].trimStart();
    const scan = blankQuoted(lines[i]).trimStart();
    if (scan.length === 0 || scan.startsWith('%%')) continue;
    const indent = lines[i].slice(0, lines[i].length - text.length);
    const open = openRe.exec(scan);
    if (open && !LINK_START_RE.test(scan)) {
      stack.push(open[1]);
      statements.push({ kind: 'open', keyword: open[1], indent, text });
      continue;
    }
    if (BLOCK_END_RE.test(scan)) {
      stack.pop();
      statements.push({ kind: 'end', indent, text });
      continue;
    }
    statements.push({ kind: 'other', indent, text: text.trimEnd() });
  }

  const keyword = stack.pop();
  if (keyword === undefined) return undefined;
  return placeMissingEnd(statements) ?? { keyword };
}

export type Statement =
  | { kind: 'open'; keyword: string; indent: string; text: string }
  | { kind: 'end' | 'other'; indent: string; text: string };

/**
 * Where the one missing `end` goes, read from indentation, or `undefined` when
 * indentation does not settle it.
 *
 * An `end` closes the open block at its own indent, closing any deeper ones
 * first; any other statement at or left of an open block's indent closes that
 * block, unless it is the block's own `else`/`and`/`option`. Each block closed
 * without its own `end` is a missing one. A hint is given only when exactly
 * one goes missing and nothing contradicts the reading:
 *
 * - a *flat* block, whose first statement is not indented deeper than its
 *   opener (upstream's own examples are written this way), says nothing;
 * - so does a block with no statements at all;
 * - an `end` with no opener at its indent means indentation is not the
 *   author's structure;
 * - mixed tabs and spaces cannot be compared.
 *
 * This is a hint a reader acts on, never an edit: a misspelled `end` or sloppy
 * indentation would make an inserted one wrong.
 */
export function placeMissingEnd(
  statements: Statement[],
): UnclosedBlock | undefined {
  const indents = statements.map((s) => s.indent).join('');
  if (indents.includes('\t') && indents.includes(' ')) return undefined;

  const open: { keyword: string; depth: number; filled: boolean }[] = [];
  const missing: UnclosedBlock[] = [];

  for (const statement of statements) {
    const depth = statement.indent.length;
    let top = open.at(-1);
    while (top !== undefined && depth <= top.depth) {
      if (statement.kind === 'end' && depth === top.depth) break;
      if (
        statement.kind !== 'end' &&
        depth === top.depth &&
        BLOCK_CONTINUE_RE_FOR.get(top.keyword)?.test(statement.text)
      )
        break;
      if (!top.filled) return undefined;
      missing.push({ keyword: top.keyword, before: statement.text });
      open.pop();
      top = open.at(-1);
    }

    if (statement.kind === 'end') {
      if (top === undefined || top.depth !== depth) return undefined;
      open.pop();
      continue;
    }
    if (top !== undefined && depth > top.depth) top.filled = true;
    if (statement.kind === 'open')
      open.push({ keyword: statement.keyword, depth, filled: false });
  }

  for (const block of open) {
    if (!block.filled) return undefined;
    missing.push({ keyword: block.keyword, before: null });
  }
  if (missing.length !== 1) return undefined;
  // A backtick in the quoted statement would close the code span early.
  if (missing[0].before?.includes('`')) return undefined;
  return missing[0];
}

/**
 * The direction the author meant, when that is knowable without guessing.
 *
 * Only a case-insensitive exact match counts. Edit distance is worthless on
 * two-letter tokens — `TR` sits one edit from `TB`, `TD` and `LR` at once — so
 * anything else gets the message without a correction.
 */
export function nearestDirection(word: string): string | undefined {
  const lower = word.toLowerCase();
  for (const direction of FLOWCHART_DIRECTIONS)
    if (direction.toLowerCase() === lower) return direction;
  return undefined;
}
