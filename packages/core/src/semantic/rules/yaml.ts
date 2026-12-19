import type { Block } from '../../extract.js';
import { indentWidth } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

// The YAML diagram is bundled by mermaid 13 only (`majors: [13]` in
// `rules.ts`). It draws a string on one line, with each line break in it
// escaped as a visible `\n`, unless the string is a literal block (`|`), whose
// lines it draws one under another (`cell` in mermaid 13.0.0's
// `diagram-json/src/layout/boxes.ts`).
//
// No YAML parser is reachable from a semantic rule (they run ahead of any
// parse, and synchronously), so this reads the lines itself. It needs only
// to know where a node's value starts, and to step over what cannot hold a
// block scalar header: comments, quoted and flow values (which may run over
// several lines), and the continuation lines of a plain value. The tests
// hold its verdicts to mermaid 13's own model of the same text.

function isYaml(block: Block): boolean {
  return block.type === 'yaml' || block.type === 'yaml-beta';
}

/**
 * A block scalar header, the whole value: `>` (folded) or `|` (literal), its
 * indentation and chomping indicators in either order. Captures [1]=the
 * style, [2]=the indicators.
 */
const BLOCK_HEADER_RE = /^([>|])([1-9]?[+-]?|[+-][1-9])$/;

/** Where a quoted or flow value left off at the end of a line. */
interface Open {
  /** The quote still open, if any. */
  quote?: '"' | "'";
  /** The `[`/`{` still open around it. */
  depth: number;
}

/**
 * Scan `text` from `from` as flow content (a quoted scalar, or a flow
 * collection with quoted scalars in it), starting in state `open`. Returns
 * the index just past its end, or `undefined` with `open` updated when the
 * line ends first.
 */
function scanFlow(text: string, from: number, open: Open): number | undefined {
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (open.quote === '"') {
      if (c === '\\') k++;
      else if (c === '"') {
        open.quote = undefined;
        if (open.depth === 0) return k + 1;
      }
    } else if (open.quote === "'") {
      if (c === "'" && text[k + 1] === "'") k++;
      else if (c === "'") {
        open.quote = undefined;
        if (open.depth === 0) return k + 1;
      }
    } else if (c === '"' || c === "'") open.quote = c;
    else if (c === '[' || c === '{') open.depth++;
    else if (c === ']' || c === '}') {
      open.depth--;
      if (open.depth === 0) return k + 1;
    } else if (c === '#' && /\s/.test(text[k - 1] ?? ' ')) return undefined;
  }
  return undefined;
}

/** `text` without a `# comment`, which needs whitespace (or nothing) before it. */
function stripComment(text: string): string {
  const m = /(?:^|[ \t])#/.exec(text);
  return (m === null ? text : text.slice(0, m.index)).trimEnd();
}

/** One line's node: where its value starts, and the key it belongs to. */
interface Node {
  /** The column of the innermost node (the key, or the list item's `-`). */
  indent: number;
  /** The key, unquoted, or `undefined` for a list item or a bare value. */
  key?: string;
  /** The value's text, from its first character to the end of the line. */
  value: string;
  /** The column the value starts at. */
  valueAt: number;
}

/**
 * Read a line's node: peel `- ` list markers, then a `key:` (plain or
 * quoted). A line with neither is a bare value (or text the caller steps
 * over).
 */
function readNode(text: string): Node {
  let at = indentWidth(text);
  let indent = at;
  for (;;) {
    const marker = /^-(?:[ \t]+|$)/.exec(text.slice(at));
    if (marker === null) break;
    indent = at;
    at += marker[0].length;
  }
  const rest = text.slice(at);
  let keyEnd: number | undefined;
  let key: string | undefined;
  if (rest.startsWith('"') || rest.startsWith("'")) {
    const end = scanFlow(rest, 0, { depth: 0 });
    if (end !== undefined && /^[ \t]*:(?:[ \t]|$)/.test(rest.slice(end))) {
      key = rest.slice(1, end - 1);
      keyEnd = end + rest.slice(end).indexOf(':') + 1;
    }
  } else if (!/^[[{#&*!|>%@`]/.test(rest)) {
    const colon = /:(?:[ \t]|$)/.exec(rest);
    const hash = /(?:^|[ \t])#/.exec(rest);
    if (colon !== null && (hash === null || hash.index > colon.index)) {
      key = rest.slice(0, colon.index).trim();
      keyEnd = colon.index + 1;
    }
  }
  if (keyEnd === undefined) return { indent, value: rest, valueAt: at };
  const after = rest.slice(keyEnd);
  const lead = indentWidth(after);
  return {
    indent: at,
    key,
    value: after.slice(lead),
    valueAt: at + keyEnd + lead,
  };
}

export const yamlFoldedLineBreak: Rule = {
  id: 'yaml-folded-line-break',
  appliesTo: isYaml,
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    // A quoted or flow value still open from an earlier line.
    let open: Open | undefined;
    // Lines indented deeper than this continue a plain value.
    let plainIndent: number | undefined;
    // The column of the node on the line above, when its value is on the
    // next line; a header alone on its line belongs to it.
    let parentIndent = -1;
    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i].replace(/\r$/, '');
      if (open !== undefined) {
        if (scanFlow(raw, 0, open) !== undefined) open = undefined;
        continue;
      }
      if (raw.trim() === '') continue;
      if (plainIndent !== undefined) {
        if (indentWidth(raw) > plainIndent) continue;
        plainIndent = undefined;
      }
      const trimmed = raw.trim();
      if (trimmed.startsWith('#') || trimmed.startsWith('%%')) continue;
      const node = readNode(raw);
      const owner =
        node.key === undefined && node.valueAt === indentWidth(raw)
          ? parentIndent
          : node.indent;
      parentIndent = -1;
      let value = node.value.replace(/^&\S+(?:[ \t]+|$)/, '');
      if (
        value.startsWith('"') ||
        value.startsWith("'") ||
        /^[[{]/.test(value)
      ) {
        const state: Open = { depth: 0 };
        if (scanFlow(value, 0, state) === undefined) open = state;
        continue;
      }
      value = stripComment(value);
      if (value === '') {
        parentIndent = node.indent;
        continue;
      }
      const m = BLOCK_HEADER_RE.exec(value);
      if (m === null) {
        // A plain value: its continuation lines are text.
        plainIndent = node.indent;
        continue;
      }
      const headerAt = i;
      const explicit = /\d/.exec(m[2]);
      // The scalar's content: the following lines indented deeper than its
      // node (to the first one's indentation, or the explicit indicator's),
      // and the blank lines among them.
      const content: string[] = [];
      let contentIndent = explicit ? owner + Number(explicit[0]) : undefined;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const line = lines[j].replace(/\r$/, '');
        if (line.trim() === '') {
          content.push(line);
          continue;
        }
        const width = indentWidth(line);
        if (contentIndent === undefined) {
          if (width <= owner) break;
          contentIndent = width;
        } else if (width < contentIndent) break;
        content.push(line);
      }
      i = j - 1;
      const text = content.filter((line) => line.trim() !== '');
      if (text.length === 0 || m[1] !== '>') continue;
      // Folding joins lines with a space, but keeps a line break for a
      // blank line between two lines of text, and around a line indented
      // deeper than the content. Blank lines before the first line of text
      // and after the last are not drawn.
      const firstText = content.indexOf(text[0]);
      const lastText = content.lastIndexOf(text[text.length - 1]);
      const inner =
        content
          .slice(firstText, lastText + 1)
          .some((line) => line.trim() === '') ||
        text.some((line) => indentWidth(line) > (contentIndent ?? 0));
      const trailing = !m[2].includes('-');
      if (!trailing && !inner) continue;
      const what =
        node.key === undefined
          ? 'this folded block scalar'
          : `the folded block scalar of \`${node.key}\``;
      findings.push({
        message: trailing
          ? `${what} ends in a line break, which mermaid 13 draws as a visible \`\\n\` after the text; write \`>-\` to drop it, or \`|\` to draw each line on its own.`
          : `${what} keeps a line break (a blank line, or a line indented deeper than the first), which mermaid 13 draws as a visible \`\\n\`; write \`|\` to draw each line on its own.`,
        line: headerAt + 1,
      });
    }
    return findings;
  },
};
