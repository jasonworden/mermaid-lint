import type { Block } from '../../extract.js';
import { indentWidth } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

// The YAML diagram is bundled by mermaid 13 only (`majors: [13]` in
// `rules.ts`). It draws a string on one line, with each line break in it
// escaped as a visible `\n`, unless the string is a literal block (`|`), whose
// lines it draws one under another (`cell` in mermaid 13.0.0's
// `diagram-json/src/layout/boxes.ts`).

function isYaml(block: Block): boolean {
  return block.type === 'yaml' || block.type === 'yaml-beta';
}

/**
 * A block scalar header at the end of a line: `>` (folded) or `|` (literal),
 * its indentation and chomping indicators in either order, and an optional
 * `# comment`. Captures [1]=the style, [2]=the indicators. An anchor before
 * it (`&x`) is taken off by hand, so the pattern has no run of `\S` to
 * backtrack over.
 */
const BLOCK_HEADER_RE = /([>|])([1-9]?[+-]?|[+-][1-9])(?:[ \t]+#.*)?$/;

interface BlockHeader {
  folded: boolean;
  /** The key the scalar is the value of, or `undefined` for a list item. */
  key?: string;
  /** The chomping indicator: `-` strip, `+` keep, `''` clip. */
  chomp: string;
}

/**
 * The block scalar a line opens, if any: its `>` or `|` must be the whole
 * value of a `key:` or a `- ` list item, or stand alone on the line. One at
 * the end of a plain value (`a: x >`) is text.
 */
function blockHeader(text: string): BlockHeader | undefined {
  const m = BLOCK_HEADER_RE.exec(text);
  if (m === null) return undefined;
  const before = text.slice(0, m.index);
  if (before !== '' && !/[ \t]$/.test(before)) return undefined;
  const words = before.trim().split(/\s+/);
  if (words[words.length - 1]?.startsWith('&')) words.pop();
  const prefix = words.join(' ');
  const folded = m[1] === '>';
  const chomp = m[2].replace(/\d/g, '');
  if (prefix === '' || /(?:^|\s)-$/.test(prefix)) return { folded, chomp };
  if (!prefix.endsWith(':')) return undefined;
  const key = prefix
    .slice(0, -1)
    .replace(/^(?:-\s+)+/, '')
    .trim();
  const unquoted =
    key.length >= 2 && /^(["']).*\1$/.test(key) ? key.slice(1, -1) : key;
  return { folded, key: unquoted, chomp };
}

export const yamlFoldedLineBreak: Rule = {
  id: 'yaml-folded-line-break',
  appliesTo: isYaml,
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i].replace(/\r$/, '');
      if (raw.trim().startsWith('#') || raw.trim().startsWith('%%')) continue;
      const header = blockHeader(raw);
      if (header === undefined) continue;
      // The scalar's content: every following line more indented than the
      // node that holds it (the key, or the list item's `-`), and the blank
      // lines among them.
      const indent =
        header.key === undefined
          ? indentWidth(raw)
          : (/^\s*(?:-\s+)*/.exec(raw)?.[0].length ?? 0);
      const content: string[] = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const line = lines[j].replace(/\r$/, '');
        if (line.trim() !== '' && indentWidth(line) <= indent) break;
        content.push(line);
      }
      while (content.length > 0 && content[content.length - 1].trim() === '') {
        content.pop();
      }
      // A literal block is drawn line by line; its content is skipped, so
      // a `key: >` inside it is not read as a header.
      if (content.length === 0 || !header.folded) {
        i = j - 1;
        continue;
      }
      // Folding joins lines with a space, but keeps a line break for a blank
      // line between two lines of text, and around a line indented deeper
      // than the first.
      const first = content.find((line) => line.trim() !== '') ?? '';
      const base = indentWidth(first);
      const inner = content.some(
        (line) => line.trim() === '' || indentWidth(line) > base,
      );
      const trailing = header.chomp !== '-';
      if (!trailing && !inner) {
        i = j - 1;
        continue;
      }
      const what =
        header.key === undefined
          ? 'this folded block scalar'
          : `the folded block scalar of \`${header.key}\``;
      findings.push({
        message: trailing
          ? `${what} ends in a line break, which mermaid 13 draws as a visible \`\\n\` after the text; write \`>-\` to drop it, or \`|\` to draw each line on its own.`
          : `${what} keeps a line break (a blank line, or a line indented deeper than the first), which mermaid 13 draws as a visible \`\\n\`; write \`|\` to draw each line on its own.`,
        line: i + 1,
      });
      i = j - 1;
    }
    return findings;
  },
};
