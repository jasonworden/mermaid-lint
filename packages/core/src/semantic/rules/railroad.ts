import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * The four railroad keywords: mermaid's own constructor form, and one per
 * grammar notation. Every one of them writes a rule as `name <op> definition ;`
 * — `=` or `::=` in EBNF, `=` in ABNF and the constructor form, `<-` in PEG —
 * so a single scanner reads the rule names of all four.
 */
const RAILROAD_TYPES: ReadonlySet<string> = new Set([
  'railroad-beta',
  'railroad-ebnf-beta',
  'railroad-abnf-beta',
  'railroad-peg-beta',
]);

function isRailroad(block: Block): boolean {
  return RAILROAD_TYPES.has(block.type);
}

/** A rule name, at the start of a statement. Sticky, so it reads in place. */
const RULE_NAME_RE = /[A-Za-z_][\w-]*/y;

interface RailroadRuleName {
  name: string;
  line: number;
}

/**
 * Read the name every rule statement opens with, in order.
 *
 * mermaid's railroad grammars end every rule with `;`, and a rule may span
 * lines or share one with the next, so the scan walks characters rather than
 * lines: a statement starts at the beginning of the body and after each `;`.
 * Between the two it skips the rule's definition, stepping over the places a
 * `;` does not end one — a quoted terminal (`terminal(";")`, `";"`), an EBNF
 * `(* … *)` comment, a PEG `#` comment. The other statements a body may hold
 * (`title`, `accTitle`, `accDescr`) carry no `;` and end with their line, or
 * with the `}` of an `accDescr { … }` block.
 *
 * Only well-formed bodies matter: anything else fails to parse, and the
 * syntax error is what the author sees.
 *
 * `headerLine` is the 1-indexed header (see `locateHeader`); the scan starts
 * on the line after it.
 */
function parseRailroadRuleNames(
  lines: string[],
  headerLine: number,
  type: string,
): RailroadRuleName[] {
  const text = lines.slice(headerLine).join('\n');
  const names: RailroadRuleName[] = [];
  let line = headerLine + 1;
  let atStatementStart = true;
  let i = 0;

  const skipToLineEnd = () => {
    while (i < text.length && text[i] !== '\n') i++;
  };
  const skipPast = (close: string) => {
    const end = text.indexOf(close, i);
    const stop = end === -1 ? text.length : end + close.length;
    for (; i < stop; i++) if (text[i] === '\n') line++;
  };
  const lineRest = () => {
    const end = text.indexOf('\n', i);
    return text.slice(i, end === -1 ? text.length : end);
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (type === 'railroad-ebnf-beta' && text.startsWith('(*', i)) {
      skipPast('*)');
      continue;
    }
    if (type === 'railroad-peg-beta' && ch === '#') {
      skipToLineEnd();
      continue;
    }

    if (atStatementStart) {
      if (text.startsWith('%%', i)) {
        skipToLineEnd();
        continue;
      }
      const rest = lineRest();
      if (/^(?:title|accTitle)\b/.test(rest)) {
        skipToLineEnd();
        continue;
      }
      if (/^accDescr\s*\{/.test(rest)) {
        skipPast('}');
        continue;
      }
      if (/^accDescr\b/.test(rest)) {
        skipToLineEnd();
        continue;
      }
      RULE_NAME_RE.lastIndex = i;
      const m = RULE_NAME_RE.exec(text);
      if (m !== null) {
        names.push({ name: m[0], line });
        i += m[0].length;
      }
      atStatementStart = false;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const end = text.indexOf(ch, i + 1);
      const newline = text.indexOf('\n', i + 1);
      // A quote left open runs to the end of its line, never past it.
      i =
        end === -1 || (newline !== -1 && newline < end)
          ? newline === -1
            ? text.length
            : newline
          : end + 1;
      continue;
    }
    if (ch === ';') atStatementStart = true;
    i++;
  }

  return names;
}

// mermaid keeps every definition: two `expr = … ;` statements draw two
// separate `expr` diagrams rather than one merged rule, and neither is
// reported. Names are compared exactly, as mermaid compares them — `Expr` and
// `expr` are two rules.
export const railroadDuplicateRule: Rule = {
  id: 'railroad-duplicate-rule',
  appliesTo: isRailroad,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const seen = new Map<string, number>();
    const findings: RuleFinding[] = [];
    for (const { name, line } of parseRailroadRuleNames(
      lines,
      headerLine,
      block.type,
    )) {
      const first = seen.get(name);
      if (first === undefined) {
        seen.set(name, line);
        continue;
      }
      findings.push({
        message: `railroad rule \`${name}\` is defined more than once (first on line ${fileLine(first)}); mermaid draws each definition as a separate diagram instead of merging them.`,
        line,
      });
    }
    return findings;
  },
};
