import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

// ZenUML is bundled by mermaid 13 only (`majors: [13]` in `rules.ts`). Both
// rules read the source line by line, the way mermaid's ZenUML lexer splits
// it: `//`, `%%` and `/* */` comments drop out, a `"…"` string ends at its
// closing quote or the end of its line, and braces outside strings open and
// close blocks.

function isZenuml(block: Block): boolean {
  return block.type === 'zenuml';
}

interface ZenLine {
  /** 1-indexed body line. */
  line: number;
  /** The line with its comments removed and strings kept, trimmed. */
  text: string;
  /** Block depth at the start of the line. */
  depth: number;
}

/** Each body line with comments dropped, and the block depth it starts at. */
function zenLines(lines: string[]): ZenLine[] {
  const out: ZenLine[] = [];
  let depth = 0;
  let inComment = false;
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n];
    let text = '';
    let counting = true;
    const start = depth;
    for (let i = 0; i < raw.length; i++) {
      if (inComment) {
        const close = raw.indexOf('*/', i);
        if (close === -1) break;
        inComment = false;
        i = close + 1;
        continue;
      }
      const two = raw.slice(i, i + 2);
      if (two === '//' || two === '%%') break;
      if (two === '/*') {
        inComment = true;
        i++;
        continue;
      }
      const ch = raw[i];
      if (ch === '"') {
        let j = i + 1;
        while (j < raw.length && raw[j] !== '"') j += raw[j] === '\\' ? 2 : 1;
        text += raw.slice(i, j + 1);
        i = j;
        continue;
      }
      // An async message's text and a title run to the end of the line, so
      // a brace in them is text, not a block.
      if (ch === ':' && /->|^\s*title\b/.test(text)) counting = false;
      if (counting && ch === '{') depth++;
      if (counting && ch === '}') depth = Math.max(0, depth - 1);
      text += ch;
    }
    out.push({ line: n + 1, text: text.trim(), depth: start });
  }
  return out;
}

const NAME = String.raw`(?:"(?:[^"\\]|\\.)*"|[\p{L}_$][\p{L}\d_$-]*)`;
const PREFIXES = String.raw`(?:(?:@[\w-]+|<<[^>]*>>)\s*)*`;

/** A participant declaration, as it may stand above the first message. */
const DECLARATION_RE = new RegExp(
  String.raw`^${PREFIXES}${NAME}(?:\s+as\s+${NAME})?(?:\s+(?:#\w+|\d+(?:\.\d+)?))*$`,
  'u',
);

/** A declaration giving an alias, with no colour or width: [1] name, [2] alias. */
const ALIAS_RE = new RegExp(
  String.raw`^${PREFIXES}(${NAME})\s+as\s+(${NAME})$`,
  'u',
);

/** Lines above the first message that are not one: `title`, `accTitle`, … */
const PREAMBLE_RE =
  /^(?:title(?:\s(?!\s*[=.(:])|$)|acc(?:Title|Descr)\s*[:{]|@Starter\s*\(|@(?:start|end)(?:zen)?uml\b|group\b)/;

const unquote = (name: string): string =>
  name.startsWith('"') ? name.slice(1, -1) : name;

export const zenumlLateAlias: Rule = {
  id: 'zenuml-late-alias',
  appliesTo: isZenuml,
  evaluate: ({ lines, headerLine, fileLine }) => {
    const findings: RuleFinding[] = [];
    let first: number | undefined;
    for (const { line, text, depth } of zenLines(lines)) {
      if (depth > 0 || text === '' || line === headerLine) continue;
      if (first === undefined) {
        if (!PREAMBLE_RE.test(text) && !DECLARATION_RE.test(text)) {
          first = line;
        }
        continue;
      }
      const alias = ALIAS_RE.exec(text);
      if (alias === null || /^@Starter\b/.test(text)) continue;
      const name = unquote(alias[1]);
      const label = unquote(alias[2]);
      findings.push({
        message: `participant "${name}" is given the alias "${label}" below the first message (line ${fileLine(first)}), so mermaid 13 does not apply it: the lifeline keeps the name "${name}", and "${name}" and "${label}" are each drawn as one more message. Declare the participant above that message.`,
        line,
      });
    }
    return findings;
  },
};

/**
 * A trimmed `group [name] {…` line's name and what follows its `{`, parsed by
 * hand so a long line costs linear time.
 */
function groupLine(text: string): { name: string; inside: string } | undefined {
  if (!text.startsWith('group') || /[\w$]/.test(text[5] ?? ''))
    return undefined;
  const brace = text.indexOf('{');
  if (brace === -1) return undefined;
  return { name: text.slice(5, brace).trim(), inside: text.slice(brace + 1) };
}

export const zenumlEmptyGroup: Rule = {
  id: 'zenuml-empty-group',
  appliesTo: isZenuml,
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];
    const all = zenLines(lines);
    for (let i = 0; i < all.length; i++) {
      const group = groupLine(all[i].text);
      if (group === undefined) continue;
      let { inside } = group;
      // A multi-line group: what stands before the line that closes it.
      for (let j = i + 1; !inside.includes('}') && j < all.length; j++) {
        inside += ` ${all[j].text}`;
      }
      const close = inside.indexOf('}');
      if (close === -1 || inside.slice(0, close).trim() !== '') continue;
      const name = unquote(group.name);
      findings.push({
        message:
          name === ''
            ? 'a group with no name and no participants is not drawn by mermaid 13; add a participant to it or remove it.'
            : `group "${name}" has no participants, so mermaid 13 does not draw it; add a participant to it or remove it.`,
        line: all[i].line,
      });
    }
    return findings;
  },
};
