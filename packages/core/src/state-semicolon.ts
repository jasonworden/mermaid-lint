/**
 * Where a `;` breaks a state diagram's line, as mermaid 13.0.0's state lexer
 * reads one. It ends the text after a `:` at a `;`, and has no `;` between
 * statements: outside a text the character is part of a state's name. So the
 * rest of a text, or the `;` itself, is drawn as states of its own.
 *
 * Shared by the `state-semicolon` rule and its fix, so both read the same
 * lines.
 *
 * @module state-semicolon
 */

/** A name in a statement: mermaid ends one at a blank, `:`, `-` or `{`. */
const NAME = String.raw`[^\s:;{-]+`;
const STYLED_NAME = String.raw`${NAME}(?::::[^\s:;{-]+)?`;

/** `A : `, `A --> B : `: everything through the `:` of a statement's text. */
const TEXT_HEAD_RE = new RegExp(
  String.raw`^\s*(?:${STYLED_NAME}\s*-{2}>\s*)?${STYLED_NAME}\s*:(?!::)`,
);

/** `note left of A: `: everything through the `:` of a one-line note. */
const NOTE_HEAD_RE = /^\s*note\s+(?:left|right) of\s+[^\s:-]+\s*:(?=[^:;\r])/i;

/** The opening line of a note, whichever form it takes. */
const NOTE_RE = /^\s*note\s+(?:left|right) of\s+[^\s:-]+/i;
const NOTE_END_RE = /^\s*end note\b/i;

/**
 * Lines whose `;` mermaid reads as part of a value, or whose `;` is a syntax
 * error: styles, accessibility text, clicks and the header. A `direction`
 * takes its whole line, wherever on it the word stands.
 */
const WHOLE_LINE_RE =
  /^\s*(?:(?:classDef|class|style|scale)\s|(?:click|href|default)\b|acc(?:Title|Descr)\s*:|stateDiagram)|direction\s+(?:TB|BT|RL|LR)/i;

/**
 * A comment: `%%` anywhere, or a `#` that starts a word and not an entity
 * (`#59;`). A `[*]` is a word by itself.
 */
const COMMENT_RE = /%%|(?:^|\s|\[\*\])#(?!\w+;)/;

/** `state "text" as `, up to the id. */
const ALIAS_HEAD_RE = /^\s*state\s+"[^"]*"\s+as\s+/i;
/** `state A <<choice>>`, through the marker. */
const MARKER_HEAD_RE =
  /^\s*state\s[^<[]*(?:<<(?:fork|join|choice)>>|\[\[(?:fork|join|choice)\]\])/i;
const STATE_RE = /^\s*state\s/i;
/** What stands before a `;` without being part of a name. */
const CLOSED_HEAD_RE = /^\s*(?:hide empty description\b|\})/i;

/**
 * A character written `#name;`, whose `;` ends nothing; an HTML entity
 * (`&amp;`), whose `;` does; or a bare `;`.
 */
const SEMICOLON_RE = /#\w+;|&([A-Za-z]{2,}\d*);|;/g;

/** A statement by its first word, an arrow or a comment. */
const STATEMENT_RE =
  /-{2}>|%%|^\s*(?:\}|(?:state|note|class|classDef|style|click|hide|scale)\s)/i;

/**
 * Whether what follows a `;` may be more than the rest of its text: a
 * statement (`C : y`, `C --> D`) or a comment, or a `:` the text cannot hold
 * (any in a note; elsewhere two in a row, or one at the end).
 */
function moreThanText(after: string, isNote: boolean): boolean {
  if (isNote ? after.includes(':') : /::|:\s*$/.test(after)) return true;
  return after
    .split(';')
    .some((part) => STATEMENT_RE.test(part) || TEXT_HEAD_RE.test(part));
}

/** What a `;` does to one line of a state diagram. */
export type StateSemicolon =
  | {
      /** The `;` cuts a text. */
      kind: 'text';
      /** What mermaid still draws of the text. */
      drawn: string;
      /** The line's rest, from the `;`, which mermaid reads as statements. */
      rest: string;
      /** The HTML entity's name, where the `;` ends one (`&amp;`). */
      entity?: string;
      /** The line with the `;` written `#59;`, unless a statement follows. */
      fixed?: string;
    }
  /** The `;` ends a text, and is drawn as a state. */
  | { kind: 'end' }
  /** The `;` stands outside a text, and is in the name of a state. */
  | { kind: 'between'; state: string };

/** Mutable cursor for {@link scanStateNote}, one per body scan. */
export interface StateNoteState {
  /** True while inside a note whose `end note` has not arrived yet. */
  open: boolean;
}

/**
 * Advance a `note left of A … end note` scan by one line: whether the line is
 * part of such a block. A one-line note (`note left of A: text`) is not.
 */
export function scanStateNote(state: StateNoteState, line: string): boolean {
  if (state.open) {
    if (NOTE_END_RE.test(line)) state.open = false;
    return true;
  }
  if (!NOTE_RE.test(line) || NOTE_HEAD_RE.test(line)) return false;
  state.open = true;
  return true;
}

/**
 * What a `;` does to a line of a state diagram, or null where it does
 * nothing. The caller leaves out comments, `accDescr { … }` blocks and the
 * lines of a note block ({@link scanStateNote}).
 */
export function stateSemicolon(line: string): StateSemicolon | null {
  if (!line.includes(';') || WHOLE_LINE_RE.test(line)) return null;
  if (STATE_RE.test(line)) {
    const alias = ALIAS_HEAD_RE.exec(line);
    // A described alias takes the rest of its line, `;` included.
    if (alias !== null) {
      const id = line.slice(alias[0].length);
      return /[:{]/.test(id) ? null : between(id);
    }
    const marker = MARKER_HEAD_RE.exec(line);
    return marker === null ? null : between(line.slice(marker[0].length));
  }
  const note = NOTE_HEAD_RE.exec(line);
  const head = note ?? TEXT_HEAD_RE.exec(line);
  // The `:` stands in a comment.
  if (head !== null && COMMENT_RE.test(head[0])) return null;
  if (head === null) {
    return between(line.replace(CLOSED_HEAD_RE, ''));
  }
  return inText(line, head[0].length, note !== null);
}

function inText(
  line: string,
  start: number,
  isNote: boolean,
): StateSemicolon | null {
  const text = line.slice(start);
  let stop = -1;
  let entity: string | undefined;
  for (const m of text.matchAll(SEMICOLON_RE)) {
    if (m[0].startsWith('#')) continue;
    stop = m.index + m[0].length - 1;
    entity = m[1];
    break;
  }
  if (stop === -1) return null;
  // A note's text ends at a `:` too, and mermaid rejects what follows.
  if (isNote && text.slice(0, stop).includes(':')) return null;

  // A `;` at the very end was meant to end the statement, not to be drawn.
  let end = text.length;
  while (end > 0 && /[\s;]/.test(text[end - 1])) end--;
  const after = text.slice(stop + 1);
  if (entity === undefined && (stop >= end || /^[\s;]*%%/.test(after))) {
    return { kind: 'end' };
  }

  // mermaid drops the character right after a note's `:`.
  const drawn = text.slice(isNote ? 1 : 0, stop).trim();
  const slip = { kind: 'text' as const, drawn, rest: text.slice(stop).trim() };
  const fixed = moreThanText(after, isNote)
    ? undefined
    : line.slice(0, start) +
      text.replace(SEMICOLON_RE, (whole, name: string | undefined, at) => {
        if (whole.startsWith('#')) return whole;
        if (name !== undefined) return `#${name};`;
        return at >= end ? whole : '#59;';
      });
  return {
    ...slip,
    ...(entity === undefined ? {} : { entity }),
    ...(fixed === undefined ? {} : { fixed }),
  };
}

/** The first name with a `;` in it, outside a comment. */
function between(line: string): StateSemicolon | null {
  const code = line.slice(0, COMMENT_RE.exec(line)?.index);
  for (const [, style, word] of code.matchAll(/(:::)?(\[\*\]|[^\s:{-]+)/g)) {
    // A class name takes its `;`: no state is drawn for it.
    if (style === undefined && word.replace(/#\w+;/g, '').includes(';')) {
      return { kind: 'between', state: word };
    }
  }
  return null;
}
