import {
  type BlockStray,
  labeledEdge,
  readBlockLine,
} from '../../block-edges.js';
import { ID_CHARS } from '../../id-chars.js';
import {
  type AccDescrState,
  clipName,
  scanAccDescr,
  TRAILING_COMMENT_RE,
} from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/** Lines that only style blocks; the ids they name declare nothing. */
const STYLE_LINE_RE = /^(?:classDef|class|style)\b/;
/** A style statement after a block on its line: `A B class A hot`. */
const STYLE_WORD_RE = /\s(?:classDef|class|style)\s/;
/** Quoted labels, on shapes and edges alike; their words are not ids. */
const STRING_RE = /"[^"]*"/g;
/** `columns 3` / `columns auto`: a layout setting, not a block. */
const COLUMNS_RE = /\bcolumns\s+(?:\d+|auto)\b/g;
/** A group header, `block`, `block:id` or `block:id:2`: a group, not a leaf. */
const GROUP_RE = new RegExp(
  String.raw`(?<![${ID_CHARS}])block(?![${ID_CHARS}])(?::[${ID_CHARS}]+)?`,
  'g',
);
/** Width suffixes (`a:2`, `space:3`), so the digits are not read as ids. */
const WIDTH_RE = /:\d+/g;
const ID_RE = new RegExp(`[${ID_CHARS}]+`, 'g');
/** Words left over that mermaid reads as keywords rather than block ids. */
const KEYWORDS = new Set(['end', 'space']);

/**
 * Whether any leaf block is declared. mermaid makes a block of every id a line
 * names — several per line (`a b c`), in any shape (`a("x")`, `c{"y"}`), and
 * at either end of an edge — so this tokenizes each line rather than matching
 * one declaration per line (#337). Groups, `space` and `columns` render no
 * block of their own, so a diagram made only of them still renders empty.
 */
function declaresBlock(lines: string[], headerLine: number): boolean {
  for (let i = Math.max(headerLine - 1, 0); i < lines.length; i++) {
    let line = lines[i].trim();
    // The header may carry content after the keyword: `block-beta columns 1 a`.
    if (i === headerLine - 1) line = line.replace(/^\S+/, '');
    if (line.startsWith('%%') || STYLE_LINE_RE.test(line)) continue;
    const ids = line
      .replace(STRING_RE, ' ')
      .replace(COLUMNS_RE, ' ')
      .replace(GROUP_RE, ' ')
      .replace(WIDTH_RE, ' ')
      .match(ID_RE);
    if (ids?.some((id) => !KEYWORDS.has(id))) return true;
  }
  return false;
}

export const blockNoBlocks: Rule = {
  id: 'block-no-blocks',
  absence: true,
  appliesTo: (block) => block.type === 'block-beta',
  evaluate: ({ lines, headerLine }) => {
    if (declaresBlock(lines, headerLine)) return [];
    return [
      {
        message:
          'block-beta has no blocks and renders empty; add at least one block declaration.',
        line: headerLine,
      },
    ];
  },
};

/**
 * A start arrowhead (`<--`, `<==`, `<-.`) before a quoted edge label, with or
 * without a blank before it (`A<--"x"-->B`). In a block diagram that opening
 * only starts the label, as `--` does, so mermaid draws a labeled
 * edge with no start arrowhead: `A <-- "x" --> B` with one arrowhead, at B,
 * and `A <-- "x" --- B` with none. [1]=the opening, [2]=the closing after the
 * label, when there is one.
 */
const LABELED_START_RE =
  /(<(?:-{2,}|={2,}|-\.))[ \t]*"[^"]*"[ \t]*((?:-{2,}|={2,}|\.-)>?)?/g;

export const blockLabelledEdgeStart: Rule = {
  id: 'block-labelled-edge-start',
  appliesTo: (block) => /^block(?:-beta)?$/.test(block.type),
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = headerLine; i < lines.length; i++) {
      const line = lines[i];
      if (line.trimStart().startsWith('%%')) continue;
      // Quotes before the match, counted once along the line: a count per
      // match would be quadratic on a long line of openings.
      let quotes = 0;
      let counted = 0;
      for (const m of line.matchAll(LABELED_START_RE)) {
        for (; counted < m.index; counted++) {
          if (line.charCodeAt(counted) === 34) quotes++;
        }
        // Skip an opening that sits inside an earlier quoted label.
        if (quotes % 2 === 1) continue;
        const drawn = m[2]?.endsWith('>')
          ? 'a labeled edge in a block diagram gets only its end arrowhead, so this edge points one way. Drop the `<`, or the label for a two-headed `<-->`.'
          : 'a labeled edge in a block diagram gets no start arrowhead, and this one has no end arrowhead either, so it is drawn with none. Drop the `<`, or end the edge with `-->` for one arrowhead.';
        findings.push({
          message: `\`${m[1]}\` before a quoted label draws no arrowhead: ${drawn}`,
          line: i + 1,
        });
        break;
      }
    }
    return findings;
  },
};

/** An edge, labeled or not: a line with one names its ends, and places none. */
const EDGE_RE = /-{2}|={2}|-\.|~{3}/;
/**
 * One item of a block line whose strings are blanked: a group header, or an
 * id with its shape and width. Captures [1]=the group's id, [2]=the id,
 * [3]=its shape.
 */
const ITEM_RE = new RegExp(
  String.raw`\s*(?:block(?::([${ID_CHARS}]+))?(?![${ID_CHARS}])|([${ID_CHARS}]+)(<\[[^\]]*\]>\([^)]*\)|[[({>][^\])}]*[\])}]+)?)(?::\d+)?(?=\s|$)`,
  'y',
);

/**
 * A bare block id where the block has a place already (`A B A`, or an `A`
 * inside a group after one outside). mermaid keeps the block where it first
 * stands and draws nothing for the second. One written with a shape gives the
 * block its label, so `A B` and then `A["Start"]` is left alone, and so is an
 * id on a line with an edge.
 */
export const blockDuplicateBlock: Rule = {
  id: 'block-duplicate-block',
  appliesTo: (block) => /^block(?:-beta)?$/.test(block.type),
  evaluate: ({ lines, headerLine, fileLine }) => {
    const placed = new Map<string, number>();
    // A `class A,` whose list goes on below.
    let styling = false;
    const findings: RuleFinding[] = [];
    for (let i = Math.max(headerLine - 1, 0); i < lines.length; i++) {
      let line = lines[i];
      if (i === headerLine - 1) line = line.replace(/^\s*\S+/, '');
      if (line.trimStart().startsWith('%%')) continue;
      line = line
        .replace(STRING_RE, '""')
        .replace(TRAILING_COMMENT_RE, '')
        .replace(COLUMNS_RE, ' ')
        .trim();
      if (line === '') continue;
      if (styling || STYLE_LINE_RE.test(line)) {
        styling = /^\w+$|,$/.test(line);
        continue;
      }
      if (EDGE_RE.test(line) || STYLE_WORD_RE.test(line)) continue;
      ITEM_RE.lastIndex = 0;
      const again = new Map<string, number>();
      let read = 0;
      for (let m = ITEM_RE.exec(line); m !== null; m = ITEM_RE.exec(line)) {
        read = ITEM_RE.lastIndex;
        const id = m[1] ?? m[2];
        if (id === undefined || KEYWORDS.has(id)) continue;
        const first = placed.get(id);
        if (first === undefined) placed.set(id, i + 1);
        else if (m[2] !== undefined && m[3] === undefined && !again.has(id)) {
          again.set(id, first);
        }
      }
      // A line this does not read to its end is not one it can judge.
      if (read < line.length) continue;
      for (const [id, first] of again) {
        const where =
          first === i + 1 ? 'on this line' : `on line ${fileLine(first)}`;
        findings.push({
          message: `block \`${id}\` already has a place (${where}): mermaid draws a block once, so this one is not drawn. Give the second block an id of its own, or delete it.`,
          line: i + 1,
        });
      }
    }
    return findings;
  },
};

function strayMessage(s: BlockStray): string {
  if (s.kind === 'pipe') {
    const label = clipName(s.label);
    const inside =
      label === ''
        ? `Drop it: \`${labeledEdge(s.link, '')}\``
        : `Write the label inside the edge: \`${labeledEdge(s.link, label)}\``;
    const note = s.link.startsWith('<')
      ? ' (a labeled edge gets no start arrowhead)'
      : '';
    return `\`|${label}|\` is not an edge label in a block diagram: mermaid draws it as a block and joins the edge to that. ${inside}${note}.`;
  }
  if (s.kind === 'tip') {
    return `the \`${s.char}\` before \`${clipName(s.link)}\` is not an edge end in a block diagram: mermaid draws it as a block of its own and starts the edge there. Only the far end takes one: drop this \`${s.char}\`.`;
  }
  return `\`${clipName(s.text)}\` is not an edge in a block diagram: mermaid draws it as a block. Use \`space\` for a gap, or delete it.`;
}

/**
 * Flowchart edge syntax a block diagram does not have, which mermaid reads as
 * the id of a block: a pipe label (`A -->|x| B`), an edge that starts with an
 * `x` or `o` (`A x--x B`), and `~~~`. An `x` or `o` the diagram names as a
 * block somewhere else is that block.
 */
export const blockStrayNode: Rule = {
  id: 'block-stray-node',
  appliesTo: (block) => /^block(?:-beta)?$/.test(block.type),
  evaluate: ({ lines, headerLine }) => {
    const acc: AccDescrState = { open: false };
    const names = new Set<string>();
    const found: { strays: BlockStray[]; line: number }[] = [];
    for (let i = Math.max(headerLine - 1, 0); i < lines.length; i++) {
      if (scanAccDescr(acc, lines, i, false) !== null) continue;
      const read = readBlockLine(lines[i]);
      for (const name of read.names) names.add(name);
      if (read.strays.length > 0) {
        found.push({ strays: read.strays, line: i + 1 });
      }
    }
    const findings: RuleFinding[] = [];
    for (const { strays, line } of found) {
      const stray = strays.find((s) => s.kind !== 'tip' || !names.has(s.char));
      if (stray) findings.push({ message: strayMessage(stray), line });
    }
    return findings;
  },
};
