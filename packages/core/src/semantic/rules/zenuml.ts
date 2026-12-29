import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

// ZenUML is bundled by mermaid as of 13. The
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
    // The last character of `text`, which costs a copy of it to read back
    // while it is still being built.
    let last = '';
    let counting = true;
    // An async message's text and a title run to the end of the line, so a
    // brace after their `:` is text, not a block. Decided as the line is
    // read, never by rescanning it.
    const title = /^\s*title\b/.test(raw);
    let arrow = false;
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
        last = '"';
        i = j;
        continue;
      }
      if (ch === '>' && last === '-') arrow = true;
      if (ch === ':' && (arrow || title)) counting = false;
      if (counting && ch === '{') depth++;
      if (counting && ch === '}') depth = Math.max(0, depth - 1);
      text += ch;
      last = ch;
    }
    out.push({ line: n + 1, text: text.trim(), depth: start });
  }
  return out;
}

const unquote = (name: string): string =>
  name.startsWith('"') && name.endsWith('"') && name.length >= 2
    ? name.slice(1, -1)
    : name;

/** The keywords of mermaid 13.0.0's ZenUML lexer, which are never a name. */
const KEYWORDS: ReadonlySet<string> = new Set([
  'zenuml',
  'group',
  'new',
  'return',
  'if',
  'else',
  'while',
  'for',
  'forEach',
  'foreach',
  'loop',
  'opt',
  'par',
  'try',
  'catch',
  'finally',
  'critical',
  'section',
  'frame',
  'ref',
  'const',
  'readonly',
  'static',
  'await',
  'true',
  'false',
  'null',
  'nil',
]);

type Token = { kind: 'prefix' | 'name' | 'as' | 'style'; text: string };

const isIdentStart = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}_$]/u.test(ch);
const isIdentPart = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\d_$]/u.test(ch);
const isDigit = (ch: string | undefined): boolean =>
  ch !== undefined && ch >= '0' && ch <= '9';

/**
 * The tokens of a line that may declare participants, as mermaid's ZenUML
 * lexer reads them (`parser/lexer.ts`): annotators (`@Actor`), stereotypes
 * (`<<svc>>`), names (identifiers, `"strings"`), `as`, colors (`#fff`,
 * `#red`) and numbers (a width). `undefined` for a line holding anything
 * else, such as a message. One pass over the line.
 */
function declarationTokens(text: string): Token[] | undefined {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    let j = i + 1;
    if (ch === '@') {
      while (j < text.length && /[\w-]/.test(text[j])) j++;
      if (j === i + 1) return undefined;
      tokens.push({ kind: 'prefix', text: text.slice(i, j) });
    } else if (ch === '<' && text[i + 1] === '<') {
      const close = text.indexOf('>>', i + 2);
      if (close === -1) return undefined;
      j = close + 2;
      tokens.push({ kind: 'prefix', text: text.slice(i, j) });
    } else if (ch === '"') {
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      j = Math.min(j + 1, text.length);
      tokens.push({ kind: 'name', text: text.slice(i, j) });
    } else if (ch === '#') {
      while (j < text.length && isIdentPart(text[j])) j++;
      if (j === i + 1) return undefined;
      tokens.push({ kind: 'style', text: text.slice(i, j) });
    } else if (isDigit(ch) || isIdentStart(ch)) {
      while (j < text.length && isDigit(text[j])) j++;
      if (isDigit(ch) && !isIdentStart(text[j])) {
        // A number (a width), with an optional fraction.
        if (text[j] === '.' && isDigit(text[j + 1])) {
          j++;
          while (j < text.length && isDigit(text[j])) j++;
        }
        tokens.push({ kind: 'style', text: text.slice(i, j) });
      } else {
        while (
          j < text.length &&
          (isIdentPart(text[j]) ||
            (text[j] === '-' && isIdentPart(text[j + 1])))
        ) {
          j++;
        }
        const word = text.slice(i, j);
        if (KEYWORDS.has(word)) return undefined;
        tokens.push({ kind: word === 'as' ? 'as' : 'name', text: word });
      }
    } else {
      return undefined;
    }
    i = j;
  }
  return tokens;
}

interface Declaration {
  name: string;
  alias?: string;
  /** A color or width follows it. */
  styled: boolean;
  starter: boolean;
  /** Annotators or stereotypes stand before its name. */
  prefixed: boolean;
  /** Its last annotator other than `@Starter` (`Actor` for `@Actor`). */
  annotator?: string;
  /** Its last stereotype (`db` for `<<db>>`). */
  stereotype?: string;
  /** Its last color (`#f00`). */
  color?: string;
  /** Its last width (`200`). */
  width?: string;
}

/**
 * The participant declarations a line holds, or `undefined` when it is not a
 * line of declarations. ZenUML takes several on one line (`A B C`, `@Actor A
 * @Database B`, `A as X Y`): each is any annotators and stereotypes, a name,
 * an optional `as` and a one-word alias, then any colors and widths
 * (`parseParticipantDecl` in mermaid 13.0.0's `parser/parser-base.ts`).
 */
function declarations(text: string): Declaration[] | undefined {
  const tokens = declarationTokens(text);
  if (tokens === undefined || tokens.length === 0) return undefined;
  const out: Declaration[] = [];
  let i = 0;
  while (i < tokens.length) {
    let starter = false;
    const prefixed = tokens[i]?.kind === 'prefix';
    let annotator: string | undefined;
    let stereotype: string | undefined;
    while (tokens[i]?.kind === 'prefix') {
      const { text: prefix } = tokens[i];
      if (prefix.toLowerCase() === '@starter') starter = true;
      else if (prefix.startsWith('@')) annotator = prefix.slice(1);
      else stereotype = prefix.slice(2, -2).trim();
      i++;
    }
    if (tokens[i]?.kind !== 'name') return undefined;
    const declaration: Declaration = {
      name: unquote(tokens[i].text),
      styled: false,
      starter,
      prefixed,
      annotator,
      stereotype,
    };
    i++;
    if (tokens[i]?.kind === 'as') {
      if (tokens[i + 1]?.kind !== 'name') return undefined;
      declaration.alias = unquote(tokens[i + 1].text);
      i += 2;
    }
    while (tokens[i]?.kind === 'style') {
      declaration.styled = true;
      const { text: style } = tokens[i];
      if (style.startsWith('#')) declaration.color = style;
      else declaration.width = style;
      i++;
    }
    out.push(declaration);
  }
  return out;
}

/** Lines above the first message that are not one: `title`, `accTitle`, … */
const PREAMBLE_RE =
  /^(?:title(?:\s(?!\s*[=.(:])|$)|acc(?:Title|Descr)\s*[:{]|@(?:start|end)(?:zen)?uml\b|group\b)/;

/** A `@Starter(...)` call (any case) at the start of a trimmed line. */
const STARTER_CALL_RE = /^@starter\s*\(/i;

export const zenumlLateAlias: Rule = {
  id: 'zenuml-late-alias',
  appliesTo: isZenuml,
  evaluate: ({ lines, headerLine, fileLine }) => {
    const findings: RuleFinding[] = [];
    // The line of the first top-level message, which ends the head.
    let first: number | undefined;
    // mermaid 13 (`startsParticipantDecl` in `parser/parser.ts`) reads a
    // line that opens with a bare name (no `as`, color or width after it)
    // as a declaration only in the head, and only before a `@Starter(...)`
    // call; anywhere else that name is a message (a self call). An
    // annotator, a stereotype, `as`, a color or a width always declares.
    let starter = false;
    const flag = (units: readonly Declaration[], line: number, at: number) => {
      // mermaid applies a late declaration with a color or width, or one
      // that names the starter; only a plain alias is lost.
      for (const { name, alias, styled, starter: named } of units) {
        if (alias === undefined || styled || named) continue;
        // The first message may be on this very line, before the alias.
        const where =
          at === line
            ? `after the first message, on its line (line ${fileLine(at)})`
            : `below the first message (line ${fileLine(at)})`;
        findings.push({
          message: `participant "${name}" is given the alias "${alias}" ${where}, so mermaid 13 does not apply it: the lifeline keeps the name it had, and "${name}" and "${alias}" are each drawn as one more message. Declare the participant above that message.`,
          line,
        });
      }
    };
    for (const zen of zenLines(lines)) {
      const { line, depth } = zen;
      let { text } = zen;
      if (depth > 0 || text === '' || line === headerLine) continue;
      if (STARTER_CALL_RE.test(text)) {
        // The call ends implicit declarations; what follows its `)` on the
        // line is read as a line of its own.
        starter = true;
        const close = text.indexOf(')');
        text = close === -1 ? '' : text.slice(close + 1).trim();
        if (text === '') continue;
      }
      if (first !== undefined) {
        flag(declarations(text) ?? [], line, first);
        continue;
      }
      if (PREAMBLE_RE.test(text)) continue;
      const units = declarations(text);
      if (units === undefined) {
        first = line;
        continue;
      }
      const [lead] = units;
      const explicit = lead.prefixed || lead.alias !== undefined || lead.styled;
      if (explicit || !starter) continue;
      // A bare name after `@Starter(...)`: a message, and the rest of the
      // line is read after it.
      first = line;
      flag(units.slice(1), line, first);
    }
    return findings;
  },
};

/**
 * A trimmed `group [name] {…` line's name and what follows its `{`, parsed by
 * hand so a long line costs linear time.
 */
function groupLine(text: string): { name: string; inside: string } | undefined {
  if (!text.startsWith('group') || isIdentPart(text[5])) return undefined;
  const brace = unquotedIndex(text, '{');
  if (brace === -1) return undefined;
  return { name: text.slice(5, brace).trim(), inside: text.slice(brace + 1) };
}

export const zenumlEmptyGroup: Rule = {
  id: 'zenuml-empty-group',
  absence: true,
  appliesTo: isZenuml,
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];
    const all = zenLines(lines);
    // For each line, the next line at or below it holding a `}`, and how
    // many lines with any text stand above it: a multi-line group's close
    // and emptiness in constant time, so the pass stays linear.
    const nextClose: number[] = new Array(all.length + 1).fill(-1);
    for (let i = all.length - 1; i >= 0; i--) {
      nextClose[i] = all[i].text.includes('}') ? i : nextClose[i + 1];
    }
    const filled: number[] = [0];
    for (const { text } of all)
      filled.push(filled[filled.length - 1] + (text === '' ? 0 : 1));
    for (let i = 0; i < all.length; i++) {
      const group = groupLine(all[i].text);
      if (group === undefined) continue;
      const { inside } = group;
      let empty: boolean;
      if (inside.includes('}')) {
        empty = inside.slice(0, inside.indexOf('}')).trim() === '';
      } else {
        const close = nextClose[i + 1];
        if (close === -1) continue;
        const text = all[close].text;
        empty =
          inside.trim() === '' &&
          filled[close] - filled[i + 1] === 0 &&
          text.slice(0, text.indexOf('}')).trim() === '';
      }
      if (!empty) continue;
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

/**
 * The index of the first `ch` in `text` outside a `"…"` string, or -1. A
 * string ends at its closing quote or the end of the text, as in the lexer.
 */
function unquotedIndex(text: string, ch: string): number {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    } else if (text[i] === ch) return i;
  }
  return -1;
}

/** A line's statements: its text split at each `;` outside a string. */
function statements(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  for (let semi = unquotedIndex(rest, ';'); semi !== -1; ) {
    out.push(rest.slice(0, semi).trim());
    rest = rest.slice(semi + 1);
    semi = unquotedIndex(rest, ';');
  }
  out.push(rest.trim());
  return out.filter((statement) => statement !== '');
}

interface Placed {
  declaration: Declaration;
  /** 1-indexed body line. */
  line: number;
  /** The group it is declared in: its order among the groups, name and line. */
  group?: { index: number; name: string; line: number };
}

/**
 * Every participant declaration mermaid 13 applies, in source order: those in
 * the head (above the first message, as `zenumlLateAlias` reads it), those in
 * a `group { … }` (at any depth), those below the first message with a
 * color or width, which mermaid applies too, and those inside a block with
 * anything but a bare name. A plain declaration below the first message is
 * a message, and is left out. Statements split at `;`.
 */
function placedDeclarations(lines: string[], headerLine: number): Placed[] {
  const out: Placed[] = [];
  let first: number | undefined;
  let starter = false;
  let groups = 0;
  let open: Placed['group'];
  const add = (
    units: readonly Declaration[] | undefined,
    line: number,
    group?: Placed['group'],
  ) => {
    for (const declaration of units ?? [])
      out.push({ declaration, line, group });
  };
  for (const zen of zenLines(lines)) {
    const { line, depth, text: whole } = zen;
    if (open !== undefined) {
      const close = unquotedIndex(whole, '}');
      add(
        declarations(close === -1 ? whole : whole.slice(0, close)),
        line,
        open,
      );
      if (close !== -1) open = undefined;
      continue;
    }
    if (whole === '' || line === headerLine) continue;
    const group = groupLine(whole);
    if (group !== undefined) {
      groups++;
      const at = { index: groups, name: unquote(group.name), line };
      const close = unquotedIndex(group.inside, '}');
      if (close === -1) open = at;
      add(
        declarations(
          close === -1 ? group.inside : group.inside.slice(0, close),
        ),
        line,
        at,
      );
      continue;
    }
    for (let text of statements(whole)) {
      if (depth > 0) {
        // Inside a block, a declaration with an annotator, a stereotype,
        // an alias, a color or a width applies; a bare name is a message.
        const units = declarations(text);
        const lead = units?.[0];
        if (lead?.prefixed || lead?.alias !== undefined || lead?.styled)
          add(units, line);
        continue;
      }
      if (STARTER_CALL_RE.test(text)) {
        starter = true;
        const close = text.indexOf(')');
        text = close === -1 ? '' : text.slice(close + 1).trim();
        if (text === '') continue;
      }
      if (first !== undefined) {
        add(
          declarations(text)?.filter((d) => d.styled),
          line,
        );
        continue;
      }
      if (PREAMBLE_RE.test(text)) continue;
      const units = declarations(text);
      if (units === undefined) {
        first = line;
        continue;
      }
      const [lead] = units;
      if (
        lead.prefixed ||
        lead.alias !== undefined ||
        lead.styled ||
        !starter
      ) {
        add(units, line);
        continue;
      }
      first = line;
      add(
        units.slice(1).filter((d) => d.styled),
        line,
      );
    }
  }
  return out;
}

/** The attributes `zenumlRedeclaredParticipant` compares, and how it names each. */
const ATTRIBUTES: readonly {
  key: 'alias' | 'annotator' | 'stereotype' | 'color' | 'width';
  label: string;
  show: (value: string) => string;
  /** The form two values that draw alike share. */
  same: (value: string) => string;
}[] = [
  { key: 'alias', label: 'alias', show: (v) => `"${v}"`, same: (v) => v },
  {
    key: 'annotator',
    label: 'annotator',
    show: (v) => `\`@${v}\``,
    same: (v) => v.toLowerCase(),
  },
  {
    key: 'stereotype',
    label: 'stereotype',
    show: (v) => `\`<<${v}>>\``,
    same: (v) => v,
  },
  {
    key: 'color',
    label: 'color',
    show: (v) => `\`${v}\``,
    same: (v) => v.toLowerCase(),
  },
  {
    key: 'width',
    label: 'width',
    show: (v) => v,
    same: (v) => String(Number(v)),
  },
];

export const zenumlRedeclaredParticipant: Rule = {
  id: 'zenuml-redeclared-participant',
  appliesTo: isZenuml,
  evaluate: ({ lines, headerLine, fileLine }) => {
    const findings: RuleFinding[] = [];
    // Per participant, each attribute's value so far and the line it is on.
    const seen = new Map<
      string,
      Map<string, { value: string; line: number }>
    >();
    for (const { declaration, line } of placedDeclarations(lines, headerLine)) {
      let attributes = seen.get(declaration.name);
      if (attributes === undefined) {
        attributes = new Map();
        seen.set(declaration.name, attributes);
      }
      const changes: string[] = [];
      for (const { key, label, show, same } of ATTRIBUTES) {
        const value = declaration[key];
        if (value === undefined) continue;
        const prior = attributes.get(key);
        if (prior !== undefined && same(prior.value) !== same(value)) {
          changes.push(
            `${label} ${show(value)} here and ${show(prior.value)} on line ${fileLine(prior.line)}`,
          );
        }
        attributes.set(key, { value, line });
      }
      if (changes.length === 0) continue;
      findings.push({
        message: `participant "${declaration.name}" is declared again with a different ${changes.join(', and ')}; mermaid 13 draws it with the later ${changes.length === 1 ? 'value' : 'values'}, without a warning. Declare the participant once.`,
        line,
      });
    }
    return findings;
  },
};

export const zenumlParticipantInTwoGroups: Rule = {
  id: 'zenuml-participant-in-two-groups',
  appliesTo: isZenuml,
  evaluate: ({ lines, headerLine, fileLine }) => {
    const findings: RuleFinding[] = [];
    const firstGroup = new Map<string, NonNullable<Placed['group']>>();
    for (const { declaration, line, group } of placedDeclarations(
      lines,
      headerLine,
    )) {
      if (group === undefined) continue;
      const prior = firstGroup.get(declaration.name);
      if (prior === undefined) {
        firstGroup.set(declaration.name, group);
        continue;
      }
      if (prior.index === group.index) continue;
      const earlier =
        prior.name === '' ? 'an unnamed group' : `group "${prior.name}"`;
      const later =
        group.name === ''
          ? `${prior.name === '' ? 'another' : 'an'} unnamed group`
          : `group "${group.name}"`;
      findings.push({
        message: `participant "${declaration.name}" is in ${earlier} (line ${fileLine(prior.line)}) and in ${later} too; mermaid 13 draws each group around it, so the two groups overlap. Put the participant in one group.`,
        line,
      });
    }
    return findings;
  },
};
