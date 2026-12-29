import { ID_CHARS } from './id-chars.js';

/**
 * Text on a block diagram's line that looks like part of an edge and that
 * mermaid draws as a block. Its lexer reads an id as a run of anything but
 * blanks and `( [ - ) { } < > : =`, so `|x|`, `~~~` and the `x` of `x--` are
 * all ids. Offsets are into the line as written.
 */
export type BlockStray =
  /** `A -->|x| B`: a label in pipes after an edge. */
  | { kind: 'pipe'; at: number; end: number; link: string; label: string }
  /** `A x--x B`: an `x` or `o` before an edge, where no edge reads it. */
  | { kind: 'tip'; at: number; char: string; link: string }
  /** `A ~~~ B`: a flowchart's invisible edge. */
  | { kind: 'tilde'; at: number; text: string };

/** What one line of a block diagram says, as far as strays go. */
export interface BlockLine {
  strays: BlockStray[];
  /** Whether it names a block `x` or `o` in a way no edge end explains. */
  names: Set<string>;
}

/** Statements whose words are no blocks, up to the line's end. */
const TEXT_LINE_RE = /^\s*(?:classDef|class|style|accTitle|accDescr)\b/;
/** The same after a block on its line: `A B class A hot`. */
const TEXT_REST_RE = /\s(?:classDef|class|style)\s.*$/;
/** The header, `columns 2`, and a group's `block:id`: none is a block. */
const LAYOUT_RE = new RegExp(
  String.raw`(?<![${ID_CHARS}])(?:block(?:-beta)?(?::[${ID_CHARS}]+)?|columns\s+(?:\d+|auto)|end|space)(?![${ID_CHARS}])`,
  'g',
);
const LINK = String.raw`<?(?:-{2,}[-xo>]|={2,}[=xo>]|-?\.+-[xo>]?)`;
/** An edge; [1]=the edge when it has no label of its own. */
const EDGE_RE = new RegExp(
  String.raw`(${LINK})|<?(?:-{2}|={2}|-\.)\s*"[^"]*"\s*${LINK}`,
  'y',
);
/** A label in pipes, holding only what mermaid reads as ids. */
const PIPE_RE = /\s*\|(?:"([^"|()[{}<>:=\n-]*)"|([^"|()[{}<>:=\n-]*))\|/y;
/** An id, its shape and its width; [1]=the id. */
const BLOCK_RE =
  /([^\s([{}<>:=)"-]+)(?:<\[[^\]]*\]>\([^)]*\)|[[({>][^\])}]*[\])}]+)?(?::\d+)?/y;

/** `text` with each match turned to blanks, so that offsets hold. */
function blank(text: string, re: RegExp): string {
  return text.replace(re, (m) => ' '.repeat(m.length));
}

/**
 * Read one line of a block diagram. A line this cannot read to its end is one
 * mermaid rejects, or one it cannot judge, and has no strays.
 */
export function readBlockLine(line: string): BlockLine {
  const none: BlockLine = { strays: [], names: new Set() };
  if (TEXT_LINE_RE.test(line) || line.trimStart().startsWith('%%')) return none;
  // Blank what is inside each string, but for a pipe label's own.
  const masked = line.replace(/(\|)?"([^"]*)"/g, (m, pipe) =>
    pipe ? m : `"${'_'.repeat(m.length - 2)}"`,
  );
  const comment = masked.indexOf('%%');
  const text = blank(
    blank(comment === -1 ? masked : masked.slice(0, comment), TEXT_REST_RE),
    LAYOUT_RE,
  );
  const strays: BlockStray[] = [];
  const names = new Set<string>();
  const blanks = /\s*/y;
  let after: 'start' | 'block' | 'edge' = 'start';
  let p = 0;
  while (true) {
    blanks.lastIndex = p;
    blanks.exec(text);
    p = blanks.lastIndex;
    if (p >= text.length) return { strays, names };

    EDGE_RE.lastIndex = p;
    const edge = EDGE_RE.exec(text);
    if (edge !== null) {
      p = EDGE_RE.lastIndex;
      after = 'edge';
      if (edge[1] === undefined) continue;
      PIPE_RE.lastIndex = p;
      const pipe = PIPE_RE.exec(text);
      if (pipe === null) continue;
      const end = PIPE_RE.lastIndex;
      const label = (pipe[1] ?? pipe[2]).trim();
      strays.push({ kind: 'pipe', at: edge.index, end, link: edge[1], label });
      p = end;
      continue;
    }

    BLOCK_RE.lastIndex = p;
    const block = BLOCK_RE.exec(text);
    if (block === null) return none;
    const id = block[1];
    p = BLOCK_RE.lastIndex;
    if (/^~{3,}$/.test(block[0]) && after === 'block') {
      strays.push({ kind: 'tilde', at: block.index, text: id });
    } else if (id === 'x' || id === 'o') {
      EDGE_RE.lastIndex = p;
      const next = block[0] === id ? EDGE_RE.exec(text) : null;
      if (next !== null && after === 'block') {
        const link = next[1] ?? next[0].replace(/^(<?..).*$/, '$1');
        strays.push({ kind: 'tip', at: block.index, char: id, link });
      } else names.add(id);
    }
    after = 'block';
  }
}

/** An edge with its label inside: `-- "x" -->`, or as it was for no label. */
export function labeledEdge(link: string, label: string): string {
  const edge = link.replace(/^</, '');
  return label === '' ? edge : `${edge.slice(0, 2)} "${label}" ${edge}`;
}

/**
 * Move each pipe label on a line inside its edge (`A -->|x| B` to
 * `A -- "x" --> B`). A two-headed edge is left alone: mermaid draws no start
 * arrowhead on a labeled one.
 */
export function fixBlockPipeLabels(line: string): string {
  let out = line;
  for (const s of readBlockLine(line).strays.reverse()) {
    if (s.kind !== 'pipe' || s.link.startsWith('<')) continue;
    const rest = out.slice(s.end);
    const gap = rest === '' || /^\s/.test(rest) ? '' : ' ';
    out = `${out.slice(0, s.at)}${labeledEdge(s.link, s.label)}${gap}${rest}`;
  }
  return out;
}
