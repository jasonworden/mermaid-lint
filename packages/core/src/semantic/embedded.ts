// Embedded diagrams: a mermaid 13 flowchart or state diagram may hold whole
// diagrams of any type, each in a block opened by `mermaid <id> {` and closed
// by a line starting with `}`. mermaid draws the block as the node `<id>`, with
// the inner diagram in it. This finds the blocks the way mermaid 13.0.0's
// shared lexer does (`packages/core/src/parser-kit/embed-block.ts`), so the
// semantic pass can read the host without them and each inner diagram as the
// diagram it is.

/**
 * The hosts whose lexer also reads a block opened after a `;` on a line
 * (`A --> B; mermaid chart {`), in mermaid 13.0.0: the flowchart family. A
 * state diagram rejects it.
 */
export const EMBED_AFTER_SEMICOLON: ReadonlySet<string> = new Set([
  'flowchart',
  'graph',
  'swimlane-beta',
]);

/** The diagram types whose lexer reads embedded blocks, in mermaid 13.0.0. */
export const EMBED_HOSTS: ReadonlySet<string> = new Set([
  'flowchart',
  'graph',
  'swimlane-beta',
  'stateDiagram',
  'stateDiagram-v2',
]);

/**
 * How deep mermaid 13.0.0 nests embedded blocks (`MAX_BLOCK_DEPTH` in
 * `parser-kit/embed-depth.ts`): a block in the host is level 1, and one
 * deeper than 4 is an error (`EMBED_DEPTH`).
 */
export const MAX_EMBED_DEPTH = 4;

export interface EmbeddedDiagram {
  /** What stands between `mermaid` and `{`: the node id, and any title. */
  id: string;
  /** The node id alone (`auth` of `auth["Auth Handshake"]`). */
  nodeId: string;
  /** 1-indexed host body line of `mermaid <id> {`. */
  opener: number;
  /**
   * The opener line as the host reads it: the block replaced by its node,
   * `<id>` (`  chart`, or `  A --> B; chart` after a `;`).
   */
  hostLine: string;
  /** 1-indexed host body line of the `}` that closes the block. */
  close: number;
  /** The inner diagram's lines, their common indentation removed. */
  body: string;
}

const isBlank = (line: string): boolean => line.trim() === '';

/**
 * Whether mermaid 13 drops a line before its lexer runs: a `%%` comment
 * (`^\s*%%(?!{)[^\n]+`, `parser-kit/source-view.ts`). A `%%{` directive is
 * kept inside an embedded block. A dropped line never opens or closes one.
 *
 * @internal
 */
export function isDroppedComment(line: string): boolean {
  const text = line.trimStart();
  return text.startsWith('%%') && text.length > 2 && text[2] !== '{';
}

/** The indentation common to the non-blank lines, by a loop (no spread). */
export function commonIndent(lines: readonly string[]): number {
  let indent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (isBlank(line)) continue;
    indent = Math.min(indent, line.length - line.trimStart().length);
  }
  return Number.isFinite(indent) ? indent : 0;
}

/** Whether a line ends in a `{` outside a `"…"` string. */
function endsInBrace(line: string): boolean {
  let quoted = false;
  let last = '';
  let lastQuoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    if (ch.trim() !== '') {
      last = ch;
      lastQuoted = quoted;
    }
  }
  return last === '{' && !lastQuoted;
}

/** The id of `text` if it is a block opener (`mermaid`, a blank, an id, `{`). */
function openerId(text: string): string | undefined {
  if (!text.startsWith('mermaid') || !text.endsWith('{')) return undefined;
  if (text[7] !== ' ' && text[7] !== '\t') return undefined;
  const id = text.slice(7, -1).trim();
  return id === '' ? undefined : id;
}

/**
 * A block opener on `line`: first on the line, or, with `afterSemicolon`,
 * after a `;` outside a `"…"` string. Gives its id and the line as the host
 * reads it. Parsed by hand, in linear time.
 */
function opener(
  line: string,
  afterSemicolon: boolean,
): { id: string; hostLine: string } | undefined {
  const text = line.trim();
  if (!text.endsWith('{')) return undefined;
  const indent = line.slice(0, line.length - line.trimStart().length);
  const first = openerId(text);
  if (first !== undefined) return { id: first, hostLine: `${indent}${first}` };
  if (!afterSemicolon) return undefined;
  // Each `;` is tested by index, and the line is sliced only for one that
  // `mermaid` and a blank follow, so a line of many `;` costs linear time.
  let quoted = false;
  for (let k = 0; k < line.length; k++) {
    if (line[k] === '"') quoted = !quoted;
    if (quoted || line[k] !== ';') continue;
    let p = k + 1;
    while (p < line.length && (line[p] === ' ' || line[p] === '\t')) p++;
    const blank = line[p + 7];
    if (!line.startsWith('mermaid', p) || (blank !== ' ' && blank !== '\t')) {
      continue;
    }
    const id = openerId(line.slice(p).trim());
    if (id !== undefined) {
      return { id, hostLine: `${line.slice(0, k + 1)} ${id}` };
    }
  }
  return undefined;
}

/**
 * The embedded blocks of a host body, outermost only: a block inside one is
 * found when its own diagram is read. An opener is found first on its line,
 * and with `afterSemicolon` (a host in {@link EMBED_AFTER_SEMICOLON}) after a
 * `;` too, as mermaid reads it.
 *
 * A block that is never closed ends the scan. mermaid's lexers do the same:
 * `embedBody` takes the rest of the text as the body when `closingLine`
 * finds no close, and mermaid then rejects the diagram ("Unclosed block").
 * Stopping there also keeps the scan linear: each line is read once.
 */
export function findEmbeddedDiagrams(
  lines: string[],
  afterSemicolon = false,
): EmbeddedDiagram[] {
  const out: EmbeddedDiagram[] = [];
  for (let i = 0; i < lines.length; i++) {
    const found = opener(lines[i], afterSemicolon);
    if (found === undefined) continue;
    const { id, hostLine } = found;
    let depth = 1;
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (isDroppedComment(lines[j])) continue;
      if (lines[j].trimStart().startsWith('}') && --depth === 0) {
        close = j;
        break;
      }
      if (endsInBrace(lines[j])) depth++;
    }
    if (close === -1) break;
    const inner = lines.slice(i + 1, close);
    const indent = commonIndent(inner);
    out.push({
      id,
      nodeId: nodeIdOf(id),
      opener: i + 1,
      hostLine,
      close: close + 1,
      body: inner
        .map((line) => (isBlank(line) ? '' : line.slice(indent)))
        .join('\n'),
    });
    i = close;
  }
  return out;
}

/** The node id at the start of an opener's id, before any title or shape. */
function nodeIdOf(id: string): string {
  let end = 0;
  while (end < id.length && !'[({>"\' \t'.includes(id[end])) end++;
  return id.slice(0, end);
}

// The characters a node id is read from, links' `-`, `=` and `.` included;
// a link prefix is cut off by `nodeIdBefore`.
const isIdChar = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\p{N}_$.=-]/u.test(ch);

const isLinkChar = (ch: string | undefined): boolean =>
  ch === '-' || ch === '=' || ch === '.';

/**
 * The node id ending at `end` in `line`. mermaid 13's flowchart lexer
 * (`nodeString` in `shared/src/parser/flow-lexer.ts`) keeps a single `-`
 * in an id (`my-chart`) and ends it at `--`, `-.` or `->`, so a run of two
 * or more `-`, `=` or `.` before the id is a link (`A---chart`,
 * `A-.-chart`, `A===chart`) and is cut off with what precedes it.
 */
function nodeIdBefore(line: string, end: number): string {
  let start = end;
  while (start > 0 && isIdChar(line[start - 1])) start--;
  for (let k = end - 1; k > start; k--) {
    if (isLinkChar(line[k]) && isLinkChar(line[k - 1])) {
      start = k + 1;
      break;
    }
  }
  return line.slice(start, end);
}

const FOLDS_RE = /\bview["']?\s*:\s*["']?collapsed\b/;

/**
 * The index of the first `@{` in `line` at or after `from` that is outside a
 * `"…"` string, or -1. `from` is a line start or just past a shape data's `}`,
 * so the text there is outside a string. A `@{` in a label (`A["mail@{x"]`)
 * opens no shape data: mermaid reads the label as text.
 */
function shapeDataAt(line: string, from: number): number {
  let quoted = false;
  for (let k = from; k < line.length - 1; k++) {
    if (line[k] === '"') quoted = !quoted;
    else if (!quoted && line[k] === '@' && line[k + 1] === '{') return k;
  }
  return -1;
}

/**
 * The node ids a host folds with `<id>@{ ... view: collapsed ... }`
 * (quoted or not, on a node line or an edge, on one line or several), read
 * in one pass over the lines. mermaid 13 draws a folded block as its node
 * alone and never parses its inner diagram.
 */
export function foldedIds(lines: readonly string[]): Set<string> {
  const out = new Set<string>();
  let n = 0;
  let from = 0;
  while (n < lines.length) {
    const line = lines[n];
    const at = shapeDataAt(line, from);
    if (at === -1) {
      n++;
      from = 0;
      continue;
    }
    const id = nodeIdBefore(line, at);
    let close = line.indexOf('}', at);
    let data: string;
    if (close !== -1) {
      data = line.slice(at + 2, close);
    } else {
      // Shape data may run over several lines, up to the line with its `}`;
      // the scan resumes after that `}`, so each line is read once.
      const parts = [line.slice(at + 2)];
      while (close === -1 && n + 1 < lines.length) {
        n++;
        close = lines[n].indexOf('}');
        parts.push(close === -1 ? lines[n] : lines[n].slice(0, close));
      }
      data = parts.join('\n');
    }
    if (FOLDS_RE.test(data)) out.add(id);
    if (close === -1) break;
    from = close + 1;
  }
  return out;
}
