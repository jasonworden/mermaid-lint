// Embedded diagrams: a mermaid 13 flowchart or state diagram may hold whole
// diagrams of any type, each in a block opened by `mermaid <id> {` and closed
// by a line starting with `}`. mermaid draws the block as the node `<id>`, with
// the inner diagram in it. This finds the blocks the way mermaid 13.0.0's
// shared lexer does (`packages/core/src/parser-kit/embed-block.ts`), so the
// semantic pass can read the host without them and each inner diagram as the
// diagram it is.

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

/**
 * The id of a block opener (`mermaid`, a blank, then an id before the line's
 * last `{`), or `undefined` for any other line. Parsed by hand, in linear time.
 */
function openerId(line: string): string | undefined {
  const text = line.trim();
  if (!text.startsWith('mermaid') || !text.endsWith('{')) return undefined;
  if (text[7] !== ' ' && text[7] !== '\t') return undefined;
  const id = text.slice(7, -1).trim();
  return id === '' ? undefined : id;
}

/**
 * The embedded blocks of a host body, outermost only: a block inside one is
 * found when its own diagram is read. Only an opener first on its line is
 * found; mermaid also reads one after a `;` in a flowchart.
 *
 * A block that is never closed ends the scan. mermaid's lexers do the same:
 * `embedBody` takes the rest of the text as the body when `closingLine`
 * finds no close, and mermaid then rejects the diagram ("Unclosed block").
 * Stopping there also keeps the scan linear: each line is read once.
 */
export function findEmbeddedDiagrams(lines: string[]): EmbeddedDiagram[] {
  const out: EmbeddedDiagram[] = [];
  for (let i = 0; i < lines.length; i++) {
    const id = openerId(lines[i]);
    if (id === undefined) continue;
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

const isIdChar = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\p{N}_$.-]/u.test(ch);

/**
 * The node ids a host folds with `<id>@{ ... view: collapsed ... }`
 * (quoted or not, on a node line or an edge), read in one pass over the
 * lines. mermaid 13 draws a folded block as its node alone and never parses
 * its inner diagram.
 */
export function foldedIds(lines: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const line of lines) {
    let at = line.indexOf('@{');
    while (at !== -1) {
      const close = line.indexOf('}', at);
      const data = line.slice(at + 2, close === -1 ? line.length : close);
      if (/\bview["']?\s*:\s*["']?collapsed\b/.test(data)) {
        let start = at;
        while (start > 0 && isIdChar(line[start - 1])) start--;
        // An edge's dashes run into the id (`A---b@{`): keep what follows.
        const token = line.slice(start, at);
        out.add(token);
        out.add(token.slice(token.lastIndexOf('-') + 1));
      }
      if (close === -1) break;
      at = line.indexOf('@{', close);
    }
  }
  return out;
}
