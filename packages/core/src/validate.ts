import { FLOWCHART_DIRECTIONS } from './directions.js';
import { explainParseError } from './explain/index.js';
import { parseRawError } from './explain/parse-raw.js';
import type { Block } from './extract.js';
import { locateFrontmatter, locateHeader } from './header.js';
import { host } from './host.js';
import {
  BUNDLED,
  type Mermaid13Handle,
  type MermaidLike,
  type MermaidSource,
} from './mermaid-types.js';
import { parsedLineToBodyLine } from './preprocess.js';
import { RULE_DEFAULTS, type ResolvedRules } from './rules.js';
import {
  type SemanticRelated,
  type SemanticWarning,
  checkSemantics,
  inLineOrder,
} from './semantic/index.js';
import { type SuppressionIndex, buildSuppressionIndex } from './suppress.js';
import { detectDiagramType } from './type-detect.js';
import {
  type Mermaid13Warning,
  mermaidWarningFindings,
  validateWithMermaid13,
  validateWithMermaid13Sync,
} from './validate13.js';

export type { SemanticRelated, SemanticWarning };

/**
 * A syntax error from diagram validation, with an optional location relative to
 * the diagram body.
 *
 * @public
 */
export interface ValidationError {
  /**
   * Human-readable error message.
   *
   * For a parser failure this is the *translated* text from `explainParseError`
   * — it names the defect and cites no line, because the position is already
   * carried structurally in {@link ValidationError.line}. So nothing in here
   * needs body→file mapping; a caller printing it beside a file position may
   * use it verbatim. {@link ValidationError.raw} is what carries mermaid's own
   * citations, and is what any such mapping should act on.
   *
   * One exception, and it is mermaid's rather than ours: for failures a diagram
   * *module* raises after parsing succeeds, the translation layer passes
   * mermaid's own prose through byte for byte, because that prose is written
   * for humans already and every transformation available would make it worse.
   * A module is free to cite a line inside that sentence, and treeView-beta
   * does — `Line 2: Unexpected indentation...`. `citationRe` recognizes
   * this module citation form so its line participates in position extraction
   * and body mapping, matching {@link ValidationError.line}. For that family
   * {@link ValidationError.raw} is byte-identical to this field, so a caller
   * rendering both will print the same sentence twice.
   */
  message: string;
  /**
   * mermaid's original message, verbatim except that every line number matching
   * `citationRe` has been mapped into body coordinates, matching
   * {@link ValidationError.line}.
   *
   * "Matching `citationRe`" is the whole of the guarantee: recognized parser
   * and module citations (including treeView's `Line N:`) are mapped into
   * body coordinates, matching {@link ValidationError.line}.
   *
   * Present only for parser failures — structural defects never reach a parser.
   * `blockToDiagnostics` maps these citations on to file coordinates when it
   * builds a `Diagnostic`; code calling `validateBlock` directly and surfacing
   * this beside a file position should do the same.
   */
  raw?: string;
  /**
   * The one corrected source line the explanation is confident about, when it
   * is confident about one — the author's own line, rewritten.
   *
   * Quoted text, not prose: it holds whatever the author wrote, so it must
   * never be run through `mapParserMessageLines`. A line reading `Parse error
   * on line 2->>Bob: hi` is a sequence message, not a citation, and rewriting
   * the number in it would corrupt the user's own source.
   */
  suggestion?: string;
  /** True when `--fix` writes exactly {@link ValidationError.suggestion}. */
  fixable?: boolean;
  /** 1-indexed line within the diagram body, when known. */
  line?: number;
  /** 1-indexed column within the diagram body, when known. */
  col?: number;
  /**
   * mermaid's own code for the defect, on mermaid 13: its first diagnostic's
   * (`UNCLOSED`, `UNEXPECTED`, `UNKNOWN_DIRECTION`), or the error's when it
   * carries no diagnostics (`UNSUPPORTED_DIAGRAM`). The codes are mermaid's,
   * an open set; a tool can key on one where the message may be reworded.
   * Absent on the legacy mermaid 12 pipeline and for a structural error.
   */
  code?: string;
  /**
   * Where the offending text ends, on mermaid 13: the 1-indexed line and the
   * column just past its last character, in the diagram body. Present only
   * with {@link ValidationError.line} and {@link ValidationError.col}, and
   * only where mermaid named a range that starts there and is not empty.
   */
  endLine?: number;
  /** See {@link ValidationError.endLine}. */
  endCol?: number;
  /**
   * True when the error is a defect in the *document* rather than the diagram
   * — an unclosed fence or an empty block — so no diagram was ever parsed.
   *
   * Suppression directives deliberately do not apply to these. An unclosed
   * fence has no parseable body (its `body` is the `__UNCLOSED_FENCE__`
   * sentinel), so no in-diagram `%%` directive can reach it and a
   * `-disable-file mermaid` would be the only lever — a blunt one that would
   * hide a broken fence indefinitely. Suppressing "mermaid rejected this
   * diagram" should not also suppress "your Markdown never closed".
   */
  structural?: boolean;
}

/**
 * Outcome of {@link validateBlock}: either valid (with any semantic warnings)
 * or invalid (with the syntax error and any warnings collected so far).
 *
 * @public
 */
export type ValidationResult =
  | { ok: true; warnings: SemanticWarning[] }
  | { ok: false; error: ValidationError; warnings: SemanticWarning[] };

/**
 * Options for {@link validateWithMermaidJS} and {@link validateBlock}.
 *
 * @public
 */
export interface ValidateOptions {
  /**
   * Which `mermaid` gives the verdict (see `mermaidSource`). Defaults to the
   * copy core bundles, a mermaid 13. A project on mermaid 12 gets the legacy
   * pipeline, where merman answers first only for the one 12 release its
   * verdicts were checked against.
   */
  mermaid?: MermaidSource;
  /**
   * The render check: also render, with mermaid 13's `render`, every diagram
   * its `parse` accepts, so what only a render rejects (a gantt task with no
   * start) is the diagram's syntax error, and the warnings a render returns
   * with no position are reported. Off by default. Ignored on the legacy
   * mermaid 12 pipeline.
   */
  render?: boolean;
}

function getMermaid(source: MermaidSource): Promise<MermaidLike> {
  return host()
    .loadMermaid(source)
    .then((l) => l.mermaid);
}

/**
 * The line number mermaid cites in an error, always body-relative — the body is
 * all mermaid was handed.
 *
 * mermaid ships two parser families that word this identically but *lay it out*
 * differently, which is why the two need different anchoring below.
 */
const CITATION = String.raw`(?:Parse error|Lexical error|Lexer error) on line `;

/**
 * Langium prefixes its whole message with this, and is the only family that
 * does — so it doubles as the discriminator between the two layouts.
 */
const LANGIUM_PREFIX = 'Parsing failed:';

/**
 * jison puts one citation at the start of the message and echoes a snippet of
 * the user's diagram on the *next* line, so a citation is only ever real at a
 * line start. That anchor is load-bearing: a diagram may legitimately contain
 * the text "Parse error on line 9", and an unanchored pattern would rewrite the
 * user's own source back at them.
 *
 * The leading class excludes newlines deliberately. A plain `\s*` would, under
 * `m`, let every newline start a run that re-spans all the whitespace after it
 * — quadratic on a message carrying thousands of blank lines, the same
 * `js/polynomial-redos` shape the guards in `fix.ts` and `suppress.ts` avoid.
 * Excluding `\n` costs no matches, since any match whose leading whitespace
 * crossed a newline is found again at the later line-start anchor.
 */
const JISON_SOURCE = String.raw`^([^\S\n]*${CITATION})(\d+)`;

/**
 * Langium joins its lexer-error and parser-error groups with a space, all on
 * one line, so only the first of several citations starts a line — anchoring
 * here would map one number and leave the rest body-relative, putting two
 * coordinate systems in one message.
 *
 * Matching anywhere is safe because Langium always follows the line with a
 * column, and the lookahead requires it: the echoed token would have to spell
 * out a whole `on line N, column M` to be mistaken for a citation. The
 * lookahead is not consumed, so the column survives the rewrite untouched.
 */
const LANGIUM_SOURCE = String.raw`(${CITATION})(\d+)(?=, column )`;

/**
 * Module errors (e.g. treeView-beta) open with a leading `Line N:` citation.
 *
 * Anchored strictly to the start of the message (without `m`) so it only
 * matches the module's own opening citation and never user-authored content
 * echoed later in the error. Group 1 = head, 2 = digits.
 */
const MODULE_SOURCE = String.raw`^([^\S\n]*Line )(\d+)(?=:)`;

/**
 * usecase-beta (mermaid 12) closes every failure it raises — lexer, parser and
 * its own post-parse checks alike — with `at line N, column M [start,end)`.
 * Its declaration-conflict checks cite twice, current then previous:
 * `ID 'User' has conflicting labels at line 3, column 9 [39,43); previous
 * declaration at line 2, column 9 [21,25)`, either citation optionally
 * followed by ` (label "…")` when the id was generated from a quoted label.
 *
 * Anchored to the very end of the message (no `m`), which is the mirror of
 * `MODULE_SOURCE`'s reasoning: the text before it echoes the author's tokens
 * (`but found --> 'json Session@' <--`), so only the citations that *end* the
 * message are mermaid's own. The lookahead accepts the end of the message, or
 * the `; previous declaration` clause and then the end, so the one-match read
 * takes the *current* citation — the defect's own position — and the
 * rewrite-all form maps both. The lookahead keeps the column and the
 * character span out of the match; the span indexes the preprocessed text and
 * has no body-relative equivalent, so it is left as mermaid wrote it.
 *
 * The pattern is keyed on the message alone, not on the diagram type, because
 * `mapParserMessageLines` is handed nothing else. So another module's sentence
 * would match too if it ended in author text spelling out this exact form,
 * span and all — a participant named `x at line 3, column 4 [1,2`, say. That
 * is the whole of the exposure, and it is not one a real diagram reaches.
 */
const USECASE_SPAN = String.raw`, column \d+ \[\d+,\d+\)(?: \(label "[^"\n]*"\))?`;
const TRAILING_SOURCE = String.raw`( at line )(\d+)(?=${USECASE_SPAN}(?:; previous declaration at line \d+${USECASE_SPAN})?$)`;

/**
 * eventmodeling's duplicate-frame check (mermaid 12.1) names the repeat's line
 * at the end of its one sentence: `Duplicate event modeling frame ID "1" on
 * line 3`. Matched whole, start to end, because `on line N` alone is far too
 * ordinary a phrase to recognize anywhere else.
 */
const EVENTMODELING_DUPLICATE_SOURCE = String.raw`^(Duplicate event modeling frame ID "[^"\n]*" on line )(\d+)$`;

/** Every citation family, in read-one and rewrite-all forms. Group 1 = head, 2 = digits. */
const JISON_RE = new RegExp(JISON_SOURCE, 'm');
const JISON_RE_ALL = new RegExp(JISON_SOURCE, 'gm');
const LANGIUM_RE = new RegExp(LANGIUM_SOURCE);
const LANGIUM_RE_ALL = new RegExp(LANGIUM_SOURCE, 'g');
const MODULE_RE = new RegExp(MODULE_SOURCE);
const MODULE_RE_ALL = new RegExp(MODULE_SOURCE, 'g');
const TRAILING_RE = new RegExp(TRAILING_SOURCE);
const TRAILING_RE_ALL = new RegExp(TRAILING_SOURCE, 'g');
const EVENTMODELING_DUPLICATE_RE = new RegExp(EVENTMODELING_DUPLICATE_SOURCE);
const EVENTMODELING_DUPLICATE_RE_ALL = new RegExp(
  EVENTMODELING_DUPLICATE_SOURCE,
  'g',
);

/** Langium follows the line with a column; jison stops at the line. */
const PARSER_COL_RE = /^, column (\d+)/;

/** Pick the pattern matching how this message lays its citations out. */
function citationRe(message: string, all: boolean): RegExp {
  if (message.startsWith(LANGIUM_PREFIX))
    return all ? LANGIUM_RE_ALL : LANGIUM_RE;
  if (MODULE_RE.test(message)) return all ? MODULE_RE_ALL : MODULE_RE;
  if (TRAILING_RE.test(message)) return all ? TRAILING_RE_ALL : TRAILING_RE;
  if (EVENTMODELING_DUPLICATE_RE.test(message))
    return all ? EVENTMODELING_DUPLICATE_RE_ALL : EVENTMODELING_DUPLICATE_RE;
  return all ? JISON_RE_ALL : JISON_RE;
}

/**
 * An unrecognized diagram type makes mermaid quote the entire body back and
 * cite no line of its own. Nothing in such a message is a citation, so neither
 * reading nor rewriting may touch it — the numbers there are the user's text.
 */
const ECHOES_BODY = 'No diagram type detected';

/** A body-relative position, as far as any one signal could determine it. */
interface CitedPosition {
  line: number;
  col?: number;
}

/**
 * Narrow to a usable coordinate, 1-indexed unless `min` says otherwise.
 *
 * Rejects `null`, `undefined` and `NaN`, and anything below `min`: Chevrotain
 * 13 (mermaid 12) positions its end-of-input sentinel at `-1` where Chevrotain
 * 11 used `NaN`, and a "position" of line -1 is no more a position than `NaN`
 * was.
 */
function coord(value: unknown, min = 1): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= min
    ? value
    : undefined;
}

/**
 * The position mermaid's Langium-based parsers attach to the error object.
 *
 * pie, packet-beta, gitGraph, architecture-beta, treemap-beta, radar-beta and
 * eventmodeling parse via Langium and throw without jison's `hash`, but they
 * carry a `result`
 * holding the very errors mermaid formatted its message from — so the position
 * is available as data rather than as prose. Lexer errors carry `line`/`column`
 * directly; parser errors carry the offending token.
 *
 * When input runs out mid-construct the offending token is Chevrotain's
 * end-of-input sentinel, whose `startLine`/`startColumn` are not positions at
 * all (`-1` under Chevrotain 13, `NaN` before it; `coord` refuses both) — which
 * is what makes mermaid print a literal `on line ?, column ?` with no number
 * for the prose fallback to read either. The error still names the last token it
 * *did* consume, and that one is positioned, so an unterminated construct is
 * blamed on the last real line rather than on the block opener. This mirrors
 * what the jison branch already does for `subgraph`/`loop` with no `end`.
 * radar-beta is the only grammar observed to reach the sentinel — its siblings
 * stop at the trailing newline instead — but nothing here is radar-specific.
 */
function structuredPosition(
  err: Record<string, unknown>,
): CitedPosition | undefined {
  const result = err.result as Record<string, unknown> | undefined;
  if (!result) return undefined;

  const lexer = (
    result.lexerErrors as { line?: unknown; column?: unknown }[]
  )?.[0];
  const lexLine = coord(lexer?.line);
  if (lexLine !== undefined)
    return { line: lexLine, col: coord(lexer?.column) };

  const parserError = (
    result.parserErrors as {
      token?: Record<string, unknown>;
      previousToken?: Record<string, unknown>;
    }[]
  )?.[0];
  for (const token of [parserError?.token, parserError?.previousToken]) {
    const parseLine = coord(token?.startLine);
    if (parseLine !== undefined)
      return { line: parseLine, col: coord(token?.startColumn) };
  }

  return undefined;
}

/**
 * The body-relative position mermaid names in its own error prose, when it
 * names one. The last resort, for grammars that surface a position in neither
 * `hash` nor `result` — jison's lexical errors, which give a `hash` with no
 * `loc`.
 */
function citedPosition(message: string): CitedPosition | undefined {
  if (message.startsWith(ECHOES_BODY)) return undefined;
  const m = citationRe(message, false).exec(message);
  if (!m) return undefined;
  const col = PARSER_COL_RE.exec(message.slice(m.index + m[0].length));
  return { line: Number(m[2]), col: col ? Number(col[1]) : undefined };
}

/**
 * Rewrite every line number mermaid cites in its own prose, mapping each
 * through `map`.
 *
 * The numbers are body-relative but are read beside a file-absolute position,
 * so inside a Markdown fence they point at unrelated prose. Rule messages fix
 * this at the interpolation site via `RuleContext.fileLine`; parser output has
 * no such site, so the finished string is mapped instead.
 *
 * @internal
 */
export function mapParserMessageLines(
  message: string,
  map: (bodyLine: number) => number,
): string {
  if (message.startsWith(ECHOES_BODY)) return message;
  return message.replace(
    citationRe(message, true),
    (_full, head: string, n: string) => `${head}${map(Number(n))}`,
  );
}

/**
 * The position jison attaches to the offending token, when it attaches one.
 *
 * `loc` almost always names a token that sits on a single line, so `first_line`
 * and `last_line` agree and either end would do. They diverge when the token
 * runs across a newline, and the two ends then mean different things:
 *
 * - With a concrete token in `hash.text` — a stray `@` in `erDiagram`, a `:` in
 *   `timeline` — `first_line` is where the *whitespace* run leading up to that
 *   token began, back on the last line of valid content, and `last_line` is
 *   where the character itself sits. `last_line` is the defect, and is also the
 *   line mermaid's own message formatter cites, so taking it keeps the position
 *   and the prose from contradicting each other.
 * - With `hash.text` empty, no token was ever matched: the lexer ran off the
 *   end of an unterminated construct — `A[Start` with no `]` — and swallowed
 *   every line below it. `first_line` is where that construct opened, which is
 *   the defect; `last_line` is merely where scanning gave up.
 *
 * Surveyed across the jison grammars mermaid ships, that split held for every
 * diverging case found: er, timeline and journey stray tokens want `last_line`;
 * flowchart's unterminated `[`, `(`, `{` and `"` want `first_line`. So this
 * reads `hash.text` rather than preferring one end outright — the two ends are
 * not ranked, they answer different questions.
 *
 * jison counts columns from 0; every other signal here is 1-indexed. The column
 * is dropped when `last_line` wins, because `first_column` measures the line
 * the token *started* on rather than the one being blamed — `refineColumn`
 * locates the token on the blamed line instead.
 */
function jisonPosition(
  loc: Record<string, unknown> | undefined,
  hash: Record<string, unknown> | undefined,
): CitedPosition | undefined {
  const first = coord(loc?.first_line);
  if (first === undefined) return undefined;

  const last = coord(loc?.last_line);
  const token = typeof hash?.text === 'string' ? hash.text : '';
  if (last !== undefined && last !== first && token.trim().length > 0)
    return { line: last };

  const col = coord(loc?.first_column, 0);
  return { line: first, col: col === undefined ? undefined : col + 1 };
}

/**
 * How long a body may be before bisection declines to look.
 *
 * Bisection costs `log2(lines)` extra parses, each over a prefix of the body,
 * so the work grows as `lines * log2(lines)` — a thousand-line diagram probes
 * ten times and settles in well under a second. Past that the guess stops being
 * worth the wait, and a diagram that large has bigger problems than a caret.
 */
const MAX_BISECT_LINES = 1000;

/** The message mermaid rejects `body` with, or `undefined` if it accepts it. */
async function parseMessage(
  body: string,
  source: MermaidSource,
): Promise<string | undefined> {
  try {
    const mermaid = await getMermaid(source);
    await mermaid.parse(body, { suppressErrors: false });
    return undefined;
  } catch (err: unknown) {
    const e = err as Record<string, unknown>;
    return typeof e?.message === 'string' ? e.message : String(err);
  }
}

/**
 * The body line an error first appears on, found by re-parsing prefixes of the
 * body.
 *
 * The last resort for errors that are not parse errors at all. A diagram module
 * runs its own checks on what it built *after* parsing succeeds — mindmap's
 * "only one root", gitGraph's "branch which is not yet created", packet-beta's
 * "not contiguous", architecture-beta's missing parent — and throws a plain
 * `Error` carrying no `hash`, no `result` and no cited line. Nothing in the
 * message names a position because the code raising it never had one, so
 * `structuredPosition` and `citedPosition` both come back empty and the
 * diagnostic collapses onto the block opener.
 *
 * The body still knows, though: the shortest prefix that reproduces the *same*
 * message is the one whose last line introduced the offending construct. That
 * makes this a measurement rather than a guess — and it degrades safely, since
 * a prefix failing some other way simply does not match. Requiring an exact
 * message match is what keeps it honest, and the full body always matches (it
 * is the parse we just made), so the search always terminates on a real answer.
 *
 * Prefixes are cut from the body itself, so the line returned is body-relative
 * already and must not be mapped through `parsedLineToBodyLine` a second time.
 *
 * The one message that must never be bisected is the echoed-body one: it quotes
 * the diagram back, so no prefix can ever match it except the whole body, and
 * the search would blame the last line of a diagram whose *type* was the defect.
 */
async function bisectedLine(
  body: string,
  message: string,
  source: MermaidSource,
): Promise<number | undefined> {
  if (message.startsWith(ECHOES_BODY)) return undefined;
  const lines = body.split('\n');
  if (lines.length > MAX_BISECT_LINES) return undefined;

  // Lower bound over "this prefix already fails the same way". `hi` only ever
  // moves to a prefix that matched, and starts on the body that did.
  let lo = 1;
  let hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (
      (await parseMessage(lines.slice(0, mid).join('\n'), source)) === message
    )
      hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Sharpen the reported column against the line it lands on.
 *
 * jison sets `first_column` from where the *previous* token ended, so it points
 * at the whitespace before the defect — or, when tokens run together, at the
 * token before it. It also sometimes names a column past the end of the line
 * entirely. `hash.text` carries the offending token itself, so searching for it
 * from the reported column lands on the real thing; only jison sets it, which
 * is why Langium's already-exact columns pass through untouched.
 *
 * Falls back to the first non-blank column rather than a column that does not
 * exist on the line — a caret on the first real character beats one past the
 * end, or none at all.
 */
function refineColumn(
  body: string,
  bodyLine: number | undefined,
  reported: number | undefined,
  jisonFirstColumn: number | undefined,
  err: Record<string, unknown>,
): number | undefined {
  if (bodyLine === undefined) return reported;
  const text = body.split('\n')[bodyLine - 1];
  if (text === undefined) return reported;

  const token = err.hash as Record<string, unknown> | undefined;
  const raw = typeof token?.text === 'string' ? token.text : '';
  if (raw.trim().length > 0) {
    const at = text.indexOf(raw, jisonFirstColumn ?? 0);
    if (at >= 0) return at + 1;
  }

  if (reported !== undefined && reported <= text.length) return reported;
  const firstNonBlank = text.search(/\S/);
  return firstNonBlank >= 0 ? firstNonBlank + 1 : reported;
}

/**
 * A parser's verdict on one diagram. mermaid 13 adds the warnings it returned
 * for a diagram that parses; the legacy pipeline has none.
 */
type Verdict =
  | { ok: true; warnings?: readonly Mermaid13Warning[] }
  | { ok: false; error: ValidationError };

async function runMermaidValidation(
  body: string,
  source: MermaidSource,
  render = false,
): Promise<Verdict> {
  // Outside the try: a source that cannot load is the caller's problem to
  // report, not a verdict on this diagram.
  const { mermaid, major } = await host().loadMermaid(source);
  // mermaid 13, the default: a different parser with its own error shape
  // (#229). Everything below is the legacy mermaid 12 pipeline, which has no
  // render check.
  if (major === 13) return validateWithMermaid13(mermaid, body, { render });
  try {
    await mermaid.parse(body, { suppressErrors: false });
    return { ok: true as const };
  } catch (err: unknown) {
    const e = err as Record<string, unknown>;
    const raw = typeof e?.message === 'string' ? e.message : String(err);
    const hash = e?.hash as Record<string, unknown> | undefined;
    const loc = hash?.loc as Record<string, unknown> | undefined;

    // Three signals, in descending order of how directly each names the defect.
    //
    // `loc` is jison's offending token, which is what a diagnostic position
    // should mean, so it wins — see `jisonPosition` for which end of a token
    // that spans a newline answers that. `result` is the same thing for Langium
    // grammars, as data rather than prose. The cited number is read from
    // wording rather than structure, for grammars that publish neither — and on
    // an unclosed delimiter it names the line the lexer gave up on rather than
    // the one that opened it. When all three come back empty the error is not a
    // parse error at all, and `bisectedLine` below re-derives the position from
    // the body.
    const jison = jisonPosition(loc, hash);
    const found: CitedPosition | undefined =
      jison ?? structuredPosition(e) ?? citedPosition(raw);

    // Every number above counts lines in mermaid's *preprocessed* copy, not the
    // body — see `parsedLineToBodyLine`. Mapping here keeps `ValidationError`
    // wholly body-relative, so the adapters' body→file step stays the only
    // other hop. It also lands an unterminated construct (`subgraph`/`loop`
    // with no `end`, which fails on the EOF token one line past the end) back
    // on the last real line, where the missing terminator belongs.
    const toBody = (n: number) => parsedLineToBodyLine(body, n);
    const line =
      found === undefined
        ? await bisectedLine(body, raw, source)
        : toBody(found.line);

    // `raw` inherits what `message` used to do: it is the only field left
    // carrying mermaid's citations, so it is the only one mapped. Mapped once,
    // here, and handed to both consumers — the explain layer echoes this string
    // verbatim for the `module` family, so feeding it the unmapped copy would
    // put a parsed-copy line number inside an otherwise body-relative message.
    const mapped = mapParserMessageLines(raw, toBody);

    // Translated last, because the rules re-read the source line mermaid blamed
    // and `line` is only final here — after the signal chain, the body mapping
    // and any bisection have all had their say.
    const explanation = explainParseError({
      parsed: parseRawError(mapped),
      raw: mapped,
      type: detectDiagramType(body),
      body,
      line,
    });

    return {
      ok: false as const,
      error: {
        message: explanation.message,
        raw: mapped,
        // Deliberately unmapped — see `ValidationError.suggestion`.
        suggestion: explanation.suggestion,
        fixable: explanation.fixable,
        line,
        col: refineColumn(
          body,
          line,
          found?.col,
          // Only ever the column of the line being blamed: `jisonPosition`
          // withholds it when it takes the far end of a token that spans a
          // newline, so the token search below starts at the head of that line
          // rather than at an offset measured against a different one.
          jison?.col === undefined ? undefined : jison.col - 1,
          e,
        ),
      },
    };
  }
}

/**
 * Validate raw diagram source with mermaid.js (the bundled mermaid 13 unless
 * `options.mermaid` names another), the authoritative engine for error
 * location and final verdict. A project on mermaid 12 boots a jsdom window
 * lazily on first call; mermaid 13 needs none.
 * Returns a syntax error without semantic warnings; use {@link validateBlock}
 * for the full pipeline.
 *
 * @param body - Raw Mermaid diagram source.
 * @param options - Which `mermaid` to parse with, and whether to render too
 *   (see {@link ValidateOptions}).
 * @returns `{ ok: true }` if mermaid.js parses it, else `{ ok: false, error }`.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function validateWithMermaidJS(
  body: string,
  options: ValidateOptions = {},
): Promise<{ ok: true } | { ok: false; error: ValidationError }> {
  const verdict = await runMermaidValidation(
    body,
    options.mermaid ?? BUNDLED,
    options.render,
  );
  // mermaid 13's warnings reach a caller as `mermaid-warnings` findings,
  // through `validateBlock`; this verdict stays a verdict.
  return verdict.ok ? { ok: true } : verdict;
}

/**
 * Diagram types whose `MERMAN_OK` verdict is not trustworthy, so the fast path
 * must not act on it.
 *
 * merman reports these as valid without truly parsing the body. Taking the fast
 * path on that verdict skips mermaid.js entirely, so a broken diagram yields
 * *zero* diagnostics rather than a late one — a correctness bug, not a latency
 * one. See #153. As of merman 0.12:
 *
 * - `agentflow` / `agentflow-beta` — new in mermaid 12, and merman already
 *   parses it, loosely: a stray `@@@@` or `}` line, an unterminated string and
 *   an unclosed `[` are all accepted.
 * - `classDiagram` / `classDiagram-v2` — a line of stray punctuation (`@@@@`,
 *   `A ; B`, `Foo$`) is skipped rather than rejected, almost anywhere in the
 *   body. This is new in 0.10; 0.7 was strict here.
 * - `block` / `block-beta` — accepts an unterminated string and a doubled `end`.
 * - `mindmap` — accepts a node of unbalanced shape delimiters (`))((`).
 * - `kanban` — accepts some malformed bodies (it does catch others, e.g. an
 *   unterminated `@{` metadata block).
 * - `eventmodeling` — accepted anything at all under 0.7. 0.12 rejects the
 *   bodies that put it here, and a wider probe against mermaid 12 (557 broken
 *   bodies mutated from upstream's own examples) found no false accept. The
 *   entry is kept all the same: dropping it buys speed for one rare type, and
 *   a miss costs a broken diagram reported clean.
 *
 * A second group was found by running mmd-toolkit's conformance fixtures
 * (39,010 inputs with mermaid's recorded verdict) through the pipeline. Each
 * type below leaked in five or more fixtures that no other check here catches,
 * and the examples are inputs mermaid rejects and merman accepts; why mermaid
 * rejects each was not looked into.
 *
 * - C4 (`C4Context` and the other four headers) — `Person(a, A)` with a bare
 *   word for the label, `Rel (a, b, "Uses")` with a space before the `(`.
 * - `quadrantChart` — `y-axis B -> T`, `x-axis L -- > R`, `A[1]: [0.3, 0.6]`,
 *   `quadrant-1 a@b`.
 * - `xychart` / `xychart-beta` — `x-axis Year 2024`, `y-axis Q1`.
 * - `requirementDiagram` — `text: a-b`, `requirement -r {`.
 * - `ishikawa` / `ishikawa-beta` — blank lines between the header and the
 *   first node.
 * - `radar-beta` — `axis titleX`, `axis 1a`.
 * - the `railroad-*-beta` family — `r = "a"; s = "b";` on one line.
 * - `treemap` / `treemap-beta` — `"A":1 :::styled`, `"A",,1`.
 * - `wardley-beta` — `component 12 [0.1,0.2]`, `A-.->B`.
 *
 * Listing a type costs it the fast path entirely, so a gap that has one
 * recognizable shape is checked for by shape instead — see
 * `mermanVerdictIsTrustworthy`.
 *
 * A merman false *negative* needs no such list: rejecting a valid diagram only
 * costs the fallback, which then overrules it. Only false positives escape.
 *
 * This list cannot cover a type nobody has noticed yet, so it is a floor rather
 * than a guarantee. The invalid parity fixtures are what turn the next such
 * regression into a CI failure instead of silence — see `parity.test.ts`.
 */
const MERMAN_UNTRUSTED_TYPES = [
  'agentflow',
  'block',
  'c4',
  'classdiagram',
  'eventmodeling',
  'ishikawa',
  'kanban',
  'mindmap',
  'quadrantchart',
  'radar',
  'railroad',
  'requirement',
  'treemap',
  'wardley',
  'xychart',
];

/**
 * Whether a header keyword belongs to one of the untrusted types.
 *
 * The keyword is the header's first word as written, and mermaid reads it more
 * loosely than an exact name: it detects most types by prefix (`requirement`
 * and `requirementDiagram`, `treemap` and `treemap-beta`) and several without
 * regard to letter case (`Ishikawa-Beta`, `WARDLEY-BETA`). merman accepts some
 * of those spellings too. So the keyword is matched by prefix, in lower case.
 * A trusted type that merely shares a prefix would lose its fast path and
 * nothing else; none does today.
 */
function isMermanUntrustedType(type: string): boolean {
  const keyword = type.toLowerCase();
  return MERMAN_UNTRUSTED_TYPES.some((prefix) => keyword.startsWith(prefix));
}

/**
 * Whether a `subgraph` line opens a `[title` it never closes.
 *
 * merman accepts `subgraph one[Group A` and mermaid does not. Quoted text is
 * dropped first so a bracket inside a quoted title is not counted.
 */
function hasUnclosedSubgraphTitle(lines: string[]): boolean {
  for (const line of lines) {
    if (!/^\s*subgraph\b/.test(line)) continue;
    const unquoted = line.replace(/"[^"]*"/g, '');
    const opens = unquoted.split('[').length - 1;
    const closes = unquoted.split(']').length - 1;
    if (opens !== closes) return true;
  }
  return false;
}

/**
 * Types parsed by mermaid's flowchart grammar, which is where merman is loose
 * in the ways the checks below look for. `flowchart-elk` and `swimlane-beta`
 * are the same grammar under another header, and leak the same shapes.
 */
const FLOWCHART_FAMILY: ReadonlySet<string> = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'swimlane-beta',
]);

/**
 * A styling or `click` statement opening after a `;` on a shared line:
 * `A --> B;classDef hot`, `A --> B;click A call cb`.
 */
const STATEMENT_AFTER_SEMI_RE =
  /;\s*(?:classDef|style|linkStyle|class|click)\b/;

/**
 * A styling or `class` statement with a parenthesis anywhere after the
 * keyword. `click` is left out: a callback takes its arguments in parentheses.
 */
const PAREN_IN_STYLING_RE = /^\s*(?:classDef|style|linkStyle|class)\b.*[()]/;

/**
 * Whether a styling or `class` statement carries a parenthesis.
 *
 * A CSS function value — `style C fill:rgb(1,2,3)`,
 * `classDef hot fill:rgba(255,0,0,0.5)`, `linkStyle 0 stroke:hsl(...)` — is a
 * parse error in the flowchart grammar, which lexes a style value as words,
 * colons, commas and `#`s and nothing else. merman accepts it. So does
 * mermaid's state grammar, which reads a style value to the end of the line;
 * that is why this is checked only for {@link FLOWCHART_FAMILY}. A stray `(`
 * or `)` in the id or class name is rejected the same way.
 */
function hasParenInStyling(lines: string[]): boolean {
  return lines.some((line) => PAREN_IN_STYLING_RE.test(line));
}

/**
 * Whether any line ends in a space, a tab, a comma or a colon.
 *
 * merman trims a line before it reads it; most of mermaid's grammars do not.
 * A trailing space after `requirement test_req {`, after a `subgraph one[Title]`
 * or after `autonumber`, a trailing tab on a quadrant point, a trailing comma
 * on a requirement attribute or a `subgraph` line — each is a parse error in
 * mermaid that merman reports as valid, and a whitespace-only line is one too
 * in the indentation-sensitive grammars (treemap, ishikawa). The affected
 * types and lines are too many and too scattered to list (the probe found them
 * in a dozen grammars), so this is checked for every type and every line.
 *
 * What that costs is the fast path for a *valid* diagram carrying such a line.
 * Measured on mermaid's own doc examples and this repo's diagrams: none of 576
 * had trailing whitespace, and three ended a line of a multi-line JSON or
 * constructor argument list in a comma.
 *
 * A colon that ends a line has nothing after it to label: `A :` and
 * `A --> B :` in a state diagram and `a : e1 :` in a timeline are parse errors
 * in mermaid, and merman reads each as an empty label.
 *
 * A line ending in `\r` is judged without it: mermaid normalizes line endings
 * before it parses. Closing `;`s are looked past as well — `id: 1,;` and
 * `subgraph one[Title] ;` are the same two defects with a terminator after
 * them, and merman accepts those too.
 */
function hasLooseLineEnd(lines: string[]): boolean {
  for (const raw of lines) {
    let end = raw.endsWith('\r') ? raw.length - 1 : raw.length;
    while (end > 0 && raw[end - 1] === ';') end--;
    const last = raw[end - 1];
    if (last === ' ' || last === '\t' || last === ',' || last === ':')
      return true;
  }
  return false;
}

/** A styling or `click` statement at a line start: keyword, then the rest. */
const STATEMENT_RE = /^\s*(classDef|style|linkStyle|class|click)\b(.*)$/;

/**
 * Whether a body carries a styling or `click` statement in a shape merman
 * accepts and mermaid does not.
 *
 * These statements exist in a dozen grammars and merman reads them leniently
 * in all of them. Every one of the following passes merman and is a parse
 * error in mermaid:
 *
 * - a statement with too little after the keyword — a bare `click` or
 *   `classDef`, `classDef hot`, `style A`, `linkStyle default`;
 * - junk after the statement — `class a hot "x`, `style A fill:#f96 "x`;
 * - a `click` in more shapes than are worth listing: a tooltip or URL string
 *   that is empty, never closed or closed with a `;`, a callback without its
 *   parentheses, a word between the id and `href`;
 * - a `;` anywhere but hard against the end of the statement —
 *   `class a hot ;`, `classDef hot fill:#f96;;`, `class a hot;x`;
 * - a statement that shares its line with the one before it, after a `;` —
 *   `A --> B;click A call cb`, `A --> B;class A hot "x`. Such a line is not
 *   taken apart; mermaid gets it as it is.
 *
 * So a `click` always goes to mermaid, and a styling statement is trusted only
 * in the one shape known to be safe: the keyword, at least two arguments, no
 * quote, and at most one closing `;`. A line that merely starts with
 * one of these words — a gantt task called `class design`, a participant named
 * `style` — is read the same way, and at worst costs that diagram its fast
 * path.
 *
 * `class` is a declaration keyword in class diagrams, which never reach this
 * check: the whole type is untrusted (see `isMermanUntrustedType`).
 */
function hasLooseStatement(lines: string[]): boolean {
  for (const raw of lines) {
    if (STATEMENT_AFTER_SEMI_RE.test(raw)) return true;
    const statement = STATEMENT_RE.exec(
      raw.endsWith('\r') ? raw.slice(0, -1) : raw,
    );
    if (!statement) continue;
    const keyword = statement[1];
    if (keyword === 'click') return true;
    let rest = statement[2].trim();

    const semi = rest.indexOf(';');
    if (semi !== -1) {
      if (semi !== rest.length - 1 || /\s;$/.test(rest)) return true;
      rest = rest.slice(0, -1);
    }

    const args = rest.split(/\s+/).filter(Boolean);
    if (args.length < 2) return true;
    if (rest.includes('"')) return true;

    if (keyword === 'linkStyle') {
      // `linkStyle 0 stroke:#f00;` and `linkStyle 0 stroke:red,fill:#0f0;` are
      // parse errors in mermaid, while `linkStyle 0 stroke:#f00` and
      // `linkStyle 0 stroke:red;` are not, and neither is the same `#f00;` on a
      // `style` or `classDef` line. merman accepts all of them.
      if (semi !== -1 && rest.includes('#')) return true;
      // An edge number with a leading zero: `linkStyle 00 stroke:red`,
      // `linkStyle 0,01 stroke:red`.
      if (args[0].split(',').some((n) => n.length > 1 && n.startsWith('0')))
        return true;
    }
  }
  return false;
}

/** A quoted string, which the shape checks below look past. */
const QUOTED_RE = /"[^"]*"/g;

/**
 * An innermost bracketed label: `[text]`, `(text)`, `{text}` or `|text|`. No
 * class admits its own opening character, so a run of openers costs one pass.
 */
const BRACKETED_RE = /\[[^\][]*\]|\([^()]*\)|\{[^{}]*\}|\|[^|]*\|/g;

/** A word, then spaces, then the opening character of a node shape. */
const SPACE_BEFORE_SHAPE_RE = /\w[ \t]+[[({]/;

/**
 * Words the flowchart grammar reads as keywords inside a style value:
 * `style A fill:default`, `classDef hot fill:end`, `style A text-align:end`,
 * `style A click fill:red`, `linkStyle 0 stroke:default` are parse errors in
 * mermaid. `interpolate` is one too as a value (`fill:interpolate`) and is
 * valid as `linkStyle 0 interpolate basis`; both go to mermaid.
 */
const FLOWCHART_STYLE_KEYWORD_RE =
  /\b(?:default|end|graph|flowchart|subgraph|click|call|href|interpolate|classDef|class|linkStyle|_self|_blank|_parent|_top|v)\b/;

/** A styling statement: keyword, first argument, then the styles. */
const STYLING_ARGUMENTS_RE = /^\s*(?:classDef|style|linkStyle)\s+\S+(.*)$/;

/**
 * Whether a flowchart line has one of the shapes below, each of which merman
 * accepts and mermaid rejects. They are what people type by accident, and
 * were found among mmd-toolkit's conformance fixtures; the verdicts are
 * observed, the causes were not looked into.
 *
 * - An empty label: `A[]`, `A()`, `A{}`, `A[[]]`, `A -->|| B`.
 * - A space between an id and its shape: `A [x]`, `A --> B (x)`, `B {x}`.
 * - A `subgraph` with no name, or with a comma or parenthesis in its name:
 *   `subgraph`, `subgraph a,b`, `subgraph One (two)`.
 * - The word `call` outside a label: `A --> call`, `call --> B`,
 *   `subgraph Phone call`.
 * - A keyword inside a style value; see {@link FLOWCHART_STYLE_KEYWORD_RE}.
 *
 * Each test is broader than the defect, and so also sends valid lines to
 * mermaid: `A -- to (x) --> B` (a space before a parenthesis in edge text),
 * `subgraph s [One, two]`, `A -- call --> B`, `linkStyle 0 interpolate basis`.
 * Quoted text is never looked into, so `A["f()"]`, `A["call [x]"]` and
 * `subgraph "One, two"` keep the fast path.
 */
function hasLooseFlowchartLine(lines: string[]): boolean {
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('%%')) continue;
    // A quoted string becomes one letter, so `A[""]` is not read as `A[]`.
    const line = trimmed.replace(QUOTED_RE, 'q');

    if (
      line.includes('[]') ||
      line.includes('()') ||
      line.includes('{}') ||
      line.includes('||')
    )
      return true;

    if (/^subgraph\b/.test(line)) {
      const name = line.slice('subgraph'.length).trim();
      if (name === '' || name === ';') return true;
      if (name.includes(',') || name.includes('(')) return true;
    } else if (SPACE_BEFORE_SHAPE_RE.test(line)) {
      return true;
    }

    if (/\bcall\b/.test(line.replace(BRACKETED_RE, ''))) return true;

    const styles = STYLING_ARGUMENTS_RE.exec(line);
    if (styles && FLOWCHART_STYLE_KEYWORD_RE.test(styles[1])) return true;
  }
  return false;
}

/**
 * Words a gitGraph branch name may not be, or (for `title`) start with:
 * `branch commit`, `branch merge`, `branch LR`, `branch NORMAL`,
 * `branch title-fix` are parse errors in mermaid.
 */
const GIT_KEYWORDS = [
  'gitgraph',
  'commit',
  'branch',
  'merge',
  'checkout',
  'switch',
  'cherry-pick',
  'title',
  'normal',
  'reverse',
  'highlight',
  'tb',
  'bt',
  'lr',
];

/** A `branch` statement and the first word of its name. */
const GIT_BRANCH_RE = /^\s*branch\s+(\S+)/;

/**
 * Whether a gitGraph names a branch in a way merman accepts and mermaid does
 * not: an unquoted name that starts with a digit (`branch 1`, `branch 1abc`,
 * `branch 0.1`, `branch 2024-release`) or is a keyword (`branch commit`,
 * `branch LR`, `branch NORMAL`, `branch titleA`).
 *
 * Checked as a prefix and without regard to letter case, which is broader
 * than what mermaid rejects: `branch 1.0`, `branch commit-fix` and
 * `branch normal` are valid and go to mermaid all the same. A quoted name
 * (`branch "1"`) is valid and keeps the fast path.
 */
function hasLooseBranchName(lines: string[]): boolean {
  for (const line of lines) {
    const name = GIT_BRANCH_RE.exec(line)?.[1].toLowerCase();
    if (name === undefined) continue;
    if (name[0] >= '0' && name[0] <= '9') return true;
    if (GIT_KEYWORDS.some((keyword) => name.startsWith(keyword))) return true;
  }
  return false;
}

/** A note placed beside a state whose id starts with a word character. */
const STATE_NOTE_PLACEMENT_RE = /^note\s+(?:left|right)\s+of\s+\w/i;

/** A `classDef` statement and the class name it defines. */
const CLASS_DEF_NAME_RE = /^\s*classDef\s+(\S+)/;

/**
 * Whether a state diagram line has one of the shapes below, each of which
 * merman accepts and mermaid rejects (observed verdicts; the causes were not
 * looked into).
 *
 * - Two colons on a line, quoted text and `:::class` aside:
 *   `note left of A : a:b`, `A : x::y`, `A --> B : x::y`. Broader than the
 *   defect: `A : time 10:30` is valid.
 * - A floating note, `note "text" as N`, which mermaid rejects when the text
 *   starts with "as" in any letter case (`note "assume" as N`). All of them
 *   go to mermaid.
 * - A note placed any other way than `note left of <id>` or
 *   `note right of <id>`: `note left ofA : x`, `note left of : x`. An id that
 *   does not start with a word character, as in the valid
 *   `note right of [*] : x`, goes to mermaid too.
 * - A `classDef` whose name is not letters, digits and underscores, or starts
 *   with `default`: `classDef a-b fill:red`, `classDef a.b fill:red`,
 *   `classDef default fill:#f00`. `classDef defaults fill:red` is valid.
 */
function hasLooseStateLine(lines: string[]): boolean {
  for (const raw of lines) {
    const line = raw.trim().replace(QUOTED_RE, 'q');

    const colons = line.replaceAll(':::', '').split(':').length - 1;
    if (colons >= 2) return true;

    if (/^note\s/i.test(line) && !STATE_NOTE_PLACEMENT_RE.test(line))
      return true;

    const name = CLASS_DEF_NAME_RE.exec(line)?.[1];
    if (name !== undefined) {
      if (!/^\w+$/.test(name)) return true;
      if (name.toLowerCase().startsWith('default')) return true;
    }
  }
  return false;
}

/**
 * An arrowhead, then a `-` glued to `x`, `X` or `|`: in a sequence diagram
 * `A ->> -x: b`, `A->>-x: b`, `A ->> -Xy: b` and `A -) -x: b` are parse
 * errors in mermaid that merman accepts, while `A ->> -B: b` and `A-xB: lost`
 * are valid. Tested on the whole line, so message text such as
 * `A->>B: redirect > -x` goes to mermaid as well.
 */
const SEQUENCE_GLUED_MINUS_RE = /[>)]\s*-[xX|]/;

/** A colon, then a digit: `A ||--o{ B : 12`, `A:::12`. */
const ER_COLON_DIGIT_RE = /:\s*\d/;

/** An ER `classDef` or `style` statement with a dot anywhere on its line. */
const ER_DOTTED_STYLING_RE = /^\s*(?:classDef|style)\b[^.]*\./;

/**
 * Whether an ER diagram line has one of the shapes below, each of which
 * merman accepts and mermaid rejects (observed verdicts).
 *
 * - A relationship label or class name that starts with a digit:
 *   `A ||--o{ B : 12`, `A ||--o{ B : 1-n`, `A:::12`. Any colon followed by a
 *   digit is taken for one, so the valid `accTitle: 2024 schema` goes to
 *   mermaid too; a quoted label (`: "1"`) keeps the fast path.
 * - A dot in a `classDef` or `style` statement: `classDef a.b fill:red`,
 *   `style A.B fill:red`.
 */
function hasLooseErLine(lines: string[]): boolean {
  return lines.some(
    (line) => ER_COLON_DIGIT_RE.test(line) || ER_DOTTED_STYLING_RE.test(line),
  );
}

/**
 * Whitespace other than a space, a tab and a line break: a vertical tab, a form
 * feed, a no-break space, the Unicode spaces, the line and paragraph
 * separators, a byte order mark.
 *
 * merman trims and splits on all of these as it does on a space. mermaid's
 * grammars mostly do not, so a header indented by U+2002, or a "blank" line
 * holding only U+2000, is text they reject.
 */
const ODD_WHITESPACE_RE =
  /[\v\f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;

/** A carriage return that is not half of a `\r\n` pair. */
const BARE_CARRIAGE_RETURN_RE = /\r(?!\n)/;

/** A line that mentions an accessibility keyword, in any letter case. */
const ACCESSIBILITY_KEYWORD_RE = /acc(?:Title|Descr)/i;

/** The one accessibility line trusted to merman: `accTitle: text` alone. */
const PLAIN_ACCESSIBILITY_LINE_RE = /^\s*acc(?:Title|Descr)\s*:\s*\S.*$/;

/**
 * Whether an accessibility keyword appears in any shape but the plain one.
 *
 * `accTitle` and `accDescr` are lexed by each grammar in its own way, and
 * merman reads them more loosely than most: an `accDescr {}` in the middle of
 * another statement, text after a closed description block, a keyword in
 * another letter case. So a line that mentions either keyword is trusted only
 * as `accTitle: text` or `accDescr: text` on a line of its own; the block form
 * `accDescr { ... }` and everything else go to mermaid.
 */
function hasLooseAccessibilityLine(lines: string[]): boolean {
  return lines.some(
    (line) =>
      ACCESSIBILITY_KEYWORD_RE.test(line) &&
      !PLAIN_ACCESSIBILITY_LINE_RE.test(line.replace(/\r$/, '')),
  );
}

/**
 * Whether a line carries a `%%` comment merman and mermaid read differently:
 * an empty one (a line of `%%` alone, which mermaid rejects above the header
 * in several grammars), or one that follows other text on its line, which
 * only some grammars allow.
 *
 * Written without a regular expression so that a long line costs one pass.
 */
function hasLooseComment(line: string): boolean {
  const at = line.indexOf('%%');
  if (at === -1) return false;
  if (line.slice(0, at).trim() !== '') return true;
  return line.slice(at + 2).trim() === '';
}

/**
 * A name every JavaScript object already has a member for.
 *
 * mermaid keeps ids in plain objects in several diagrams, so an id such as
 * `__proto__`, `constructor` or `hasOwnProperty` makes it throw a `TypeError`
 * after parsing. merman has no such objects and accepts the diagram.
 */
const OBJECT_MEMBER_NAME_RE =
  /__\w+__|\b(?:constructor|prototype|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toString|toLocaleString|valueOf)\b/;

/**
 * Decide whether merman's `valid` verdict is strong enough to skip mermaid.js.
 *
 * Only false *positives* matter here — a merman rejection already falls through
 * to mermaid.js, which overrules it. Every check below is therefore a known way
 * merman claims valid for something mermaid cannot parse. When in doubt, return
 * false: the cost is one mermaid.js call, and the cost of a wrong `true` is a
 * broken diagram reported as clean.
 *
 * @param body - Raw diagram source.
 * @returns `true` when the fast path may accept on merman's word alone.
 */
function mermanVerdictIsTrustworthy(body: string): boolean {
  // Read the type off the body rather than the caller's `block.type`: hand-built
  // blocks from the remark and textlint adapters don't always populate it, and a
  // guard that fails open on a missing field is the bug it exists to prevent.
  const type = detectDiagramType(body);

  if (isMermanUntrustedType(type)) return false;

  // Punctuation fused to the header keyword — `kanban;`, `timeline,` — hides
  // the type from every lookup here, the untrusted list included. mermaid
  // detects the type by prefix and then parses (or rejects) the rest itself.
  if (type.includes(';') || type.includes(',')) return false;

  if (body.includes('%%{') || body.includes('@{')) return false;
  // An empty string is no token in most grammars: `state "" as A`,
  // `note "" as N`, `x-axis ""`, `click A href ""`.
  if (body.includes('""')) return false;
  if (ODD_WHITESPACE_RE.test(body)) return false;
  if (OBJECT_MEMBER_NAME_RE.test(body)) return false;

  // mermaid reads a `\r` with no `\n` after it as a line break. Every check
  // below splits on `\n` alone and would judge such a body as one long line.
  if (BARE_CARRIAGE_RETURN_RE.test(body)) return false;

  const lines = body.split('\n');
  const header = locateHeader(lines);

  if (locateFrontmatter(lines)) return false;
  if (hasLooseAccessibilityLine(lines)) return false;
  if (lines.some(hasLooseComment)) return false;
  if (hasLooseLineEnd(lines)) return false;
  if (hasLooseStatement(lines)) return false;

  // A second header line is a parse error in mermaid, and merman accepts it for
  // some types (treeView-beta; timeline under 0.9). Checked for every type
  // because a false hit — a node that happens to be named after its diagram
  // type — only costs the fallback.
  for (let i = header.line; i < lines.length; i++) {
    if (lines[i].trim().split(/\s+/)[0] === type) return false;
  }

  if (FLOWCHART_FAMILY.has(type)) {
    // Omitting the direction entirely is valid, so only a present-and-unknown
    // token defects. Anything past the direction is the grammar's problem.
    const [, direction] = header.text.split(/\s+/);
    if (direction !== undefined && !FLOWCHART_DIRECTIONS.has(direction)) {
      return false;
    }
    if (hasUnclosedSubgraphTitle(lines)) return false;
    if (hasParenInStyling(lines)) return false;
    if (hasLooseFlowchartLine(lines)) return false;
  }

  // The types below are the ones most people write, so none of them is listed
  // as untrusted; each is checked for the few shapes known to leak instead.
  const keyword = type.toLowerCase();
  if (keyword.startsWith('gitgraph') && hasLooseBranchName(lines)) return false;
  if (keyword.startsWith('statediagram') && hasLooseStateLine(lines))
    return false;
  if (
    keyword === 'sequencediagram' &&
    lines.some((line) => SEQUENCE_GLUED_MINUS_RE.test(line))
  )
    return false;
  if (keyword === 'erdiagram' && hasLooseErLine(lines)) return false;
  // `topAxis` on a line of its own, in any letter case, and as the first word
  // of a task (`topAxis review :a1, 2024-01-01, 3d`) is rejected by mermaid.
  // Any mention goes to mermaid, the valid `Fix topAxis :a1, ...` included.
  if (keyword === 'gantt' && /topaxis/i.test(body)) return false;

  return true;
}

/**
 * Drop a semantic finding that says what the syntax error beside it already
 * says.
 *
 * One case today. mermaid 12 rejects a frontmatter block with anything above it
 * in every jison grammar, on the `---` line — exactly where
 * `frontmatter-must-be-first` anchors its finding — and the explain layer
 * translates that failure into the rule's own sentence. Reporting both prints
 * one defect twice at one position. The Langium grammars still accept such a
 * body, and there the rule's finding is the only report, so it is kept.
 */
function withoutRestatements(
  body: string,
  error: ValidationError,
  warnings: SemanticWarning[],
): SemanticWarning[] {
  if (detectDiagramType(body) !== '---') return warnings;
  const header = locateHeader(body.split('\n'));
  if (header.line === 1 || error.line !== header.line) return warnings;
  return warnings.filter((w) => w.rule !== 'frontmatter-must-be-first');
}

/**
 * Keep an error's lines inside the body. A `.mmd` file is parsed with its final
 * line breaks, so mermaid can place an end-of-input error (an unclosed
 * `subgraph`, say) on the empty line below the last one. No reader counts that
 * as a line of the file, and the same diagram in a fence is reported on its
 * last body line, so the position moves up to there, and so does every line
 * mermaid cites in `raw` (and in `message`, for the module errors where the
 * two are one text).
 */
function withinBody(body: string, error: ValidationError): ValidationError {
  const last = body.split('\n').length;
  const clamp = (n: number) => Math.min(n, last);
  const raw =
    error.raw === undefined
      ? undefined
      : mapParserMessageLines(error.raw, clamp);
  if (raw === error.raw && (error.line ?? 0) <= last) return error;
  return {
    ...error,
    ...(error.line === undefined ? {} : { line: clamp(error.line) }),
    ...(raw === undefined ? {} : { raw }),
    message: error.message === error.raw && raw ? raw : error.message,
  };
}

/**
 * Validate an extracted {@link Block} end to end: structural checks (unclosed /
 * empty fence), semantic warnings, then mermaid.js, whose verdict is final.
 *
 * By default that is the bundled mermaid 13, which parses every block itself.
 * A project on mermaid 12 gets the legacy pipeline: the fast Rust (`merman`)
 * parser first, with mermaid.js as the fallback for anything merman rejects.
 * There, bodies that fail `mermanVerdictIsTrustworthy` skip the fast path and
 * always consult mermaid.js, because merman claims to accept input it never
 * really parsed.
 *
 * @param block - The block to validate.
 * @param rules - Resolved per-rule severities for the semantic pass. Defaults
 *   to {@link RULE_DEFAULTS}.
 * @param index - Suppression index to consult for semantic findings. Forwarded
 *   to {@link checkSemantics}.
 * @param options - Which `mermaid` gives the verdict, and whether to render
 *   too (see {@link ValidateOptions}). Structural defects are reported
 *   without loading it.
 * @returns A {@link ValidationResult} carrying the verdict and any warnings.
 * @throws `MermaidSourceError` if `options.mermaid` cannot be loaded.
 * @public
 */
export async function validateBlock(
  block: Block,
  rules: ResolvedRules = RULE_DEFAULTS,
  index?: SuppressionIndex,
  options: ValidateOptions = {},
): Promise<ValidationResult> {
  const settled = structuralDefect(block);
  if (settled) return settled;

  // Loaded before anything parses, so an unusable source fails every block,
  // not only those merman happens to reject. The semantic pass waits for it
  // too: a rule may hold on one major only.
  const source = options.mermaid ?? BUNDLED;
  const { fastPath, major } = await host().loadMermaid(source);
  const prepared = beforeParse(block, rules, index, major);
  const { warnings, parsed } = prepared;

  // Legacy mermaid 12 only. merman's acceptances were checked against one 12
  // release, so it answers for that one alone; mermaid 13 and every other 12
  // decide each block themselves, and merman is not run.
  if (
    fastPath &&
    (await host().validateWithMerman(parsed)).valid &&
    mermanVerdictIsTrustworthy(parsed)
  ) {
    // Fast path: merman confirmed valid — skip mermaid.js entirely
    return { ok: true, warnings };
  }

  // mermaid.js is authoritative for error location and the final verdict. On
  // the legacy pipeline this is also the fallback for anything merman did not
  // accept (it may be stricter than mermaid on edge cases).
  return afterParse(
    prepared,
    await runMermaidValidation(parsed, source, options.render),
  );
}

/**
 * The synchronous twin of {@link validateBlock}, for hosts that cannot await
 * (an ESLint rule): the same structural checks, semantic pass and post-parse
 * steps, with a preloaded mermaid 13 as the only parser. It never asks the
 * host to run merman or load a mermaid, so it loads no jsdom or merman. (The
 * semantic pass still reads `host().files`, for
 * `click-target-not-found`, as it does on the async path.)
 *
 * @param block - The block to validate.
 * @param rules - Resolved per-rule severities for the semantic pass.
 * @param index - Suppression index to consult for semantic findings.
 * @param handle - A mermaid 13 from `preloadMermaid13`.
 * @internal
 */
export function validateBlockSync(
  block: Block,
  rules: ResolvedRules,
  index: SuppressionIndex | undefined,
  handle: Mermaid13Handle,
): ValidationResult {
  const settled = structuralDefect(block);
  if (settled) return settled;
  const prepared = beforeParse(block, rules, index, 13);
  return afterParse(
    prepared,
    validateWithMermaid13Sync(handle, prepared.parsed),
  );
}

/** A block with no structural defect, ready for a parser. */
interface Prepared {
  block: Block;
  rules: ResolvedRules;
  /** The suppression index the semantic pass used, for mermaid's warnings. */
  index: SuppressionIndex;
  warnings: SemanticWarning[];
  /** The text a parser is handed. */
  parsed: string;
}

/**
 * The verdict on a block with a structural defect (an unclosed or empty
 * fence), which no parser is asked about, or `undefined` for any other block.
 */
function structuralDefect(block: Block): ValidationResult | undefined {
  const { body } = block;

  if (body === '__UNCLOSED_FENCE__' && block.hiddenFences) {
    const n = block.hiddenFences;
    return {
      ok: false,
      error: {
        message:
          n === 1
            ? 'this code fence is not closed before the `mermaid` fence below it, so that diagram is part of it: it does not render and is not checked'
            : `this code fence is not closed before the ${n} \`mermaid\` fences below it, so those diagrams are part of it: they do not render and are not checked`,
        structural: true,
      },
      warnings: [],
    };
  }
  if (body === '__UNCLOSED_FENCE__') {
    return {
      ok: false,
      error: {
        message: 'unclosed ```mermaid fence (no closing ``` found)',
        structural: true,
      },
      warnings: [],
    };
  }
  if (!body.trim()) {
    return {
      ok: false,
      error: { message: 'empty mermaid block', structural: true },
      warnings: [],
    };
  }
  return undefined;
}

/**
 * What {@link validateBlock} and {@link validateBlockSync} do before a parser
 * runs on a block with no structural defect: run the semantic pass for the
 * major of the mermaid that will parse it, and return the text it is handed.
 */
function beforeParse(
  block: Block,
  rules: ResolvedRules,
  index: SuppressionIndex | undefined,
  major: number,
): Prepared {
  const { body } = block;

  // Built here when the caller passed none, as `checkSemantics` would, so the
  // semantic pass and mermaid's warnings share one.
  const suppression =
    index ?? buildSuppressionIndex(body.split('\n'), block.fileDirectives);
  return {
    block,
    rules,
    index: suppression,
    warnings: checkSemantics(block, rules, suppression, major),
    // A `.mmd` file is parsed as written, final line breaks included: to some
    // grammars they are syntax (see `Block.trailingNewlines`). They add lines
    // only below the body, so every line the parsers report still indexes it.
    parsed: body + (block.trailingNewlines ?? ''),
  };
}

/**
 * What {@link validateBlock} and {@link validateBlockSync} do with the
 * parser's verdict: add mermaid 13's warnings to a diagram that parses, or
 * keep an error inside the body and drop the warnings that restate it.
 */
function afterParse(prepared: Prepared, verdict: Verdict): ValidationResult {
  const { block, rules, index, warnings } = prepared;
  const body = block.body;
  if (verdict.ok) {
    return {
      ok: true,
      warnings: inLineOrder([
        ...warnings,
        ...mermaidWarningFindings(
          verdict.warnings ?? [],
          body,
          rules,
          index,
          warnings,
        ),
      ]),
    };
  }
  const error = withinBody(body, verdict.error);
  return {
    ok: false,
    error,
    warnings: withoutRestatements(body, error, warnings),
  };
}
