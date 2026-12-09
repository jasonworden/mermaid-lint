/**
 * Human phrases for mermaid's jison/langium grammar token names.
 *
 * Values that start with a backtick are treated as literal punctuation or
 * keywords (rendered verbatim, e.g. `` `]` ``); anything else is treated as
 * a named, more abstract phrase (e.g. `a node name`). That distinction
 * drives the truncation ranking in {@link summarizeExpected}: concrete
 * literals are more actionable for a diagram author than abstract classes,
 * so they survive truncation first. Whitespace is the exception and ranks
 * last of all — see {@link WHITESPACE_TOKENS}.
 *
 * Tokens not listed here are never guessed at — {@link humanizeToken} falls
 * back to the raw token name, backticked, so we never invent meaning for a
 * token we don't recognize.
 */
const TOKEN_PHRASES: Record<string, string> = {
  // Mermaid's collapsed-newline artifact and real newline/EOF tokens.
  '1': 'the end of the line',
  NEWLINE: 'the end of the line',
  NL: 'the end of the line',
  EOF: 'the end of the diagram',
  EOF_IN_STRUCT: 'an unclosed block',

  // Free-form text categories.
  TXT: 'message text',
  TEXT: 'text',
  UNICODE_TEXT: 'text',
  STR: 'a quoted string',
  SPACE: 'a space',
  NODE_STRING: 'a node name',
  IDENTIFIER: 'an identifier',
  ACTOR: 'a participant name',
  GENERICTYPE: 'a generic type',
  MEMBER: 'a class member',
  LABEL: 'a label',
  NUM: 'a number',
  LINK: 'an arrow',
  START_LINK: 'an arrow',
  LINK_ID: 'a link ID',
  INVALID: 'an unexpected character',

  // Punctuation and shape delimiters: rendered as literal backticked text.
  SQE: '`]`',
  SQS: '`[`',
  PE: '`)`',
  PS: '`(`',
  PIPE: '`|`',
  STADIUMEND: '`])`',
  SUBROUTINEEND: '`]]`',
  CYLINDEREND: '`)]`',
  DIAMOND_STOP: '`}`',
  DOUBLECIRCLEEND: '`)))`',
  SHAPE_DATA: '`@{`',
  TAGSTART: '`<`',
  TAGEND: '`>`',
  TRAPEND: '`\\]`',
  INVTRAPEND: '`/]`',
  STRUCT_START: '`{`',
  STRUCT_STOP: '`}`',
  COMMA: '`,`',
  COLON: '`:`',
  SEMI: '`;`',
  AMP: '`&`',
  MINUS: '`-`',
  MULT: '`*`',
  PLUS: '`+`',
  BRKT: '`#`',
  DOWN: '`v`',

  // Literal grammar keywords.
  DEFAULT: '`default`',
  end: '`end`',
  loop: '`loop`',
  alt: '`alt`',
  subgraph: '`subgraph`',
  note: '`note`',
  participant: '`participant`',
};

/**
 * usecase-beta's token names, layered over {@link TOKEN_PHRASES} for that type
 * only. Its grammar reuses names another grammar already means differently —
 * `ACTOR` is the `actor` keyword here but a participant name in
 * sequenceDiagram — so these cannot join the shared table.
 *
 * Every arrow spelling is one phrase. A failure that lists arrows lists all
 * nine, and naming them individually would crowd out everything else the
 * parser would also have accepted.
 */
const USECASE_TOKEN_PHRASES: Record<string, string> = {
  ACTOR: '`actor`',
  SYSTEM_BOUNDARY: '`systemBoundary`',
  END: '`end`',
  DIRECTION: '`direction`',
  NOTE: '`note`',
  FOR: '`for`',
  CLASS_DEF: '`classDef`',
  CLASS: '`class`',
  STYLE: '`style`',
  INCLUDE: '`include`',
  EXTEND: '`extend`',
  TRUE: '`true`',
  FALSE: '`false`',
  TD: '`TD`',
  TB: '`TB`',
  BT: '`BT`',
  LR: '`LR`',
  RL: '`RL`',
  ACC_TITLE_LINE: '`accTitle`',
  ACC_DESCR_LINE: '`accDescr`',
  ACC_DESCR_BLOCK: '`accDescr`',
  JSON_DECLARATION_START: '`json`',
  METADATA_START: '`@{`',
  AT: '`@`',
  STEREOTYPE_START: '`<<`',
  STEREOTYPE_END: '`>>`',
  CLASS_SEPARATOR: '`:::`',
  LBRACE: '`{`',
  RBRACE: '`}`',
  LBRACKET: '`[`',
  RBRACKET: '`]`',
  LPAREN: '`(`',
  RPAREN: '`)`',
  DASH: '`-`',
  DOT: '`.`',
  PERCENT: '`%`',
  FORWARD_SOLID: 'an arrow',
  BACKWARD_SOLID: 'an arrow',
  MARKERLESS_SOLID: 'an arrow',
  FORWARD_CIRCLE: 'an arrow',
  BACKWARD_CIRCLE: 'an arrow',
  FORWARD_CROSS: 'an arrow',
  BACKWARD_CROSS: 'an arrow',
  GENERALIZATION: 'an arrow',
  DEPENDENCY_ARROW: 'an arrow',
  PLAIN_STRING: 'a quoted string',
  MARKDOWN_STRING: 'a Markdown string',
  LABEL_TEXT: 'label text',
  STEREOTYPE_TEXT: 'stereotype text',
  NUMBER: 'a number',
  HASH_COLOR: 'a color',
};

/** Per-diagram-type layers over {@link TOKEN_PHRASES}, keyed by header keyword. */
const TYPE_TOKEN_PHRASES: Record<string, Record<string, string>> = {
  'usecase-beta': USECASE_TOKEN_PHRASES,
};

/**
 * The token vocabulary for one diagram type: the shared table, with that
 * type's own layer on top when it has one. @internal
 */
export function tokenPhrasesFor(type: string): Record<string, string> {
  const layer = TYPE_TOKEN_PHRASES[type];
  return layer === undefined ? TOKEN_PHRASES : { ...TOKEN_PHRASES, ...layer };
}

/**
 * Tokens that only say "whitespace may go here".
 *
 * True, and never what the author needs to hear: nobody fixes a diagram by
 * adding a space where the parser stopped. mermaid 12 lists `SPACE` among the
 * tokens that may follow a flowchart node, which pushed `an arrow` — the one
 * useful entry — out of the five that survive truncation. Ranked below even
 * the unmapped fallbacks so it is shown only when nothing else is left.
 */
const WHITESPACE_TOKENS: ReadonlySet<string> = new Set(['SPACE']);

/**
 * Truncation priority: concrete literals first, then named phrases, then
 * unmapped fallbacks, then whitespace.
 */
type Rank = 0 | 1 | 2 | 3;

interface Classified {
  phrase: string;
  rank: Rank;
}

function classify(token: string, phrases: Record<string, string>): Classified {
  const mapped = phrases[token];
  if (mapped !== undefined) {
    if (WHITESPACE_TOKENS.has(token)) return { phrase: mapped, rank: 3 };
    return { phrase: mapped, rank: mapped.startsWith('`') ? 0 : 1 };
  }
  // Unmapped: pass the raw token through as a literal rather than inventing meaning.
  return { phrase: `\`${token}\``, rank: 2 };
}

/** A human phrase for one grammar token name. @internal */
export function humanizeToken(
  token: string,
  phrases: Record<string, string> = TOKEN_PHRASES,
): string {
  return classify(token, phrases).phrase;
}

function joinPhrases(shown: string[], remainder: number): string {
  if (remainder > 0) return `${shown.join(', ')}, or ${remainder} more`;
  if (shown.length === 0) return '';
  if (shown.length === 1) return shown[0];
  if (shown.length === 2) return `${shown[0]} or ${shown[1]}`;
  return `${shown.slice(0, -1).join(', ')}, or ${shown[shown.length - 1]}`;
}

/** A humanized, deduped, capped list: "`]`, a node name, or 24 more". @internal */
export function summarizeExpected(
  expected: string[],
  max = 5,
  phrases: Record<string, string> = TOKEN_PHRASES,
): string {
  const seen = new Map<string, Rank>();
  for (const token of expected) {
    const { phrase, rank } = classify(token, phrases);
    if (!seen.has(phrase)) seen.set(phrase, rank);
  }
  if (seen.size === 0) return '';

  const sorted = [...seen.entries()]
    .map(([phrase, rank], index) => ({ phrase, rank, index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.phrase);

  const shown = sorted.slice(0, max);
  const remainder = sorted.length - shown.length;
  return joinPhrases(shown, remainder);
}
