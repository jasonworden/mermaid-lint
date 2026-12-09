/** Which parser produced a failure, which decides how its text is read. @internal */
export type ErrorFamily =
  | 'jison-parse'
  | 'jison-lexical'
  | 'langium'
  | 'chevrotain'
  | 'no-diagram-type'
  | 'module';

/** One parser failure, normalized to a token signature every rule can read. @internal */
export interface ParsedParserError {
  family: ErrorFamily;
  /** Token names mermaid listed as acceptable. Empty when none are carried. */
  expected: string[];
  /** The token mermaid found instead. Undefined when none is carried. */
  got?: string;
}

/** Every quoted token in a jison expected-list, e.g. `'SQE'`, `'-)'`, `','`. */
const QUOTED_RE = /'([^']*)'/g;

/** jison's trailer. Anchored to a line start; the list may contain commas. */
const JISON_EXPECT_RE = /^Expecting (.+), got (.+)$/m;

const JISON_LEXICAL_RE = /^(?:Lexical|Lexer) error on line \d+\./m;

const LANGIUM_PREFIX = 'Parsing failed:';
const ECHOES_BODY = 'No diagram type detected';

/** Langium's single-token form. */
const LANGIUM_ONE_RE = /Expecting token of type '([^']*)' but found `([^`]*)`/;
/** Langium's sequence form: bracketed token lists, then a `but found` clause. */
const LANGIUM_SEQ_RE = /\[([^\]]*)\]/g;
const LANGIUM_FOUND_RE = /but found: '([^']*)'/;

/**
 * usecase-beta (mermaid 12) parses with Chevrotain directly rather than through
 * Langium, so its failures carry neither prefix above. mermaid wraps each one
 * as `Error parsing|lexing <type> diagram: <chevrotain message> at line N,
 * column M [start,end)`; group 1 is Chevrotain's own message.
 */
const CHEVROTAIN_RE =
  /^Error (?:parsing|lexing) [\w-]+ diagram: (.*) at line \d+, column \d+ \[\d+,\d+\)$/s;
/**
 * `Expecting token of type --> END <-- but found --> '}' <--`. The arrows are
 * spelled `-{2}>` and `<-{2}`: a literal `-->` in a regex trips CodeQL's
 * HTML-comment filter check, though nothing here is HTML.
 */
const CHEVROTAIN_ONE_RE =
  /^Expecting token of type -{2}> (\S+) <-{2} but found -{2}> '(.*)' <-{2}$/s;
/** Each numbered alternative, e.g. `  12. [IDENTIFIER, METADATA_START, NEWLINE]`. */
const CHEVROTAIN_ALT_RE = /^\s*\d+\. \[([^\]]*)\]/gm;
const CHEVROTAIN_SEQ_RE =
  /^Expecting: one of these possible Token sequences:\n.*\nbut found: '(.*)'$/s;
const CHEVROTAIN_REDUNDANT_RE =
  /^Redundant input, expecting EOF but found: (.*)$/s;
const CHEVROTAIN_LEXER_RE = /^unexpected character: ->(.*?)<- at offset: /s;

/**
 * Chevrotain reports what it found as source text, and the two invisible
 * cases as text nobody can read: a line break, or nothing at all past the end
 * of the input. Name them with the tokens {@link humanizeToken} already
 * phrases for every other family.
 */
function chevrotainFound(text: string): string {
  if (text === '') return 'EOF';
  if (/^[\r\n]+$/.test(text)) return 'NEWLINE';
  return text;
}

/**
 * Read a Chevrotain message. Only a sequence's *first* token is what the
 * parser wanted at this point — `[IDENTIFIER, METADATA_START, NEWLINE]` is a
 * lookahead path, and its later tokens say nothing about the failing position.
 * A shape not recognized here falls back to `module`, mermaid's text verbatim,
 * rather than a sentence built from a signature that was never read.
 */
function parseChevrotain(message: string): ParsedParserError {
  const one = CHEVROTAIN_ONE_RE.exec(message);
  if (one)
    return {
      family: 'chevrotain',
      expected: [one[1]],
      got: chevrotainFound(one[2]),
    };

  const seq = CHEVROTAIN_SEQ_RE.exec(message);
  if (seq) {
    const firsts = [...message.matchAll(CHEVROTAIN_ALT_RE)].map((m) =>
      m[1].split(',')[0].trim(),
    );
    return {
      family: 'chevrotain',
      expected: [...new Set(firsts)].filter(Boolean),
      got: chevrotainFound(seq[1]),
    };
  }

  const redundant = CHEVROTAIN_REDUNDANT_RE.exec(message);
  if (redundant)
    return {
      family: 'chevrotain',
      expected: ['EOF'],
      got: chevrotainFound(redundant[1]),
    };

  const lexer = CHEVROTAIN_LEXER_RE.exec(message);
  if (lexer) return { family: 'chevrotain', expected: [], got: lexer[1] };

  return { family: 'module', expected: [], got: undefined };
}

function quotedTokens(text: string): string[] {
  return [...text.matchAll(QUOTED_RE)].map((m) => m[1]);
}

function unquote(text: string): string {
  const m = /^'(.*)'$/.exec(text.trim());
  return m ? m[1] : text.trim();
}

/** Read mermaid's own error text into that signature. @internal */
export function parseRawError(raw: string): ParsedParserError {
  if (raw.startsWith(ECHOES_BODY))
    return { family: 'no-diagram-type', expected: [], got: undefined };

  if (raw.startsWith(LANGIUM_PREFIX)) {
    const one = LANGIUM_ONE_RE.exec(raw);
    if (one) return { family: 'langium', expected: [one[1]], got: one[2] };
    const seq = [...raw.matchAll(LANGIUM_SEQ_RE)].flatMap((m) =>
      m[1].split(',').map((t) => t.trim()),
    );
    const found = LANGIUM_FOUND_RE.exec(raw);
    return {
      family: 'langium',
      expected: [...new Set(seq)].filter(Boolean),
      got: found?.[1],
    };
  }

  const chevrotain = CHEVROTAIN_RE.exec(raw);
  if (chevrotain) return parseChevrotain(chevrotain[1]);

  const jison = JISON_EXPECT_RE.exec(raw);
  if (jison)
    return {
      family: 'jison-parse',
      expected: quotedTokens(jison[1]),
      got: unquote(jison[2]),
    };

  if (JISON_LEXICAL_RE.test(raw))
    return { family: 'jison-lexical', expected: [], got: undefined };

  return { family: 'module', expected: [], got: undefined };
}
