import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  isDiagramFile,
  makeFenceCloseRe,
  makeFenceOpenRe,
  skipFencedBlock,
} from './fences.js';
import { locateFrontmatter } from './header.js';
import { detectDiagramType } from './type-detect.js';

/**
 * The diagram families the formatter knows how to lay out. Every other type
 * passes through byte for byte: indentation is structure in some of them
 * (mindmap, kanban, treeView, ishikawa, treemap, venn), JSON and YAML are data,
 * eventmodeling closes a data block only at the start of a line, and a
 * railroad grammar aligns its continued productions by hand. A family is
 * added only once a probe has rendered its diagrams formatted, over the
 * upstream docs, the language-service goldens and a conformance corpus, and
 * found mermaid 13's verdict, model and SVG unchanged.
 *
 * Every family but sankey ({@link LIGHT_FAMILIES}) is re-indented: its
 * statements one step under the header, and deeper by block nesting (`end`,
 * `}`) and, in the {@link SECTIONED} families, one more step under a
 * `section` (a cynefin domain).
 */
type Family =
  | 'flowchart'
  | 'sequence'
  | 'state'
  | 'class'
  | 'block'
  | 'er'
  | 'c4'
  | 'requirement'
  | 'gantt'
  | 'journey'
  | 'timeline'
  | 'cynefin'
  | 'agentflow'
  | 'usecase'
  | 'zenuml'
  | 'wardley'
  /** Statements with no nesting, whose strings span lines as mermaid's shared rule lexer reads them. */
  | 'rules'
  /** Statements with no nesting, whose strings are `"…"` only. */
  | 'flat'
  /**
   * xychart: as `flat`, but its lexer leaves a context one line break at a
   * time, so the number of blank lines is kept.
   */
  | 'xychart'
  /**
   * sankey: never re-indented (see {@link LIGHT_FAMILIES}). A row's first
   * field starts at the line's first character, so a quoted field written
   * after a blank is a syntax error.
   */
  | 'sankey';

const FAMILIES: Record<string, Family> = {
  flowchart: 'flowchart',
  graph: 'flowchart',
  'flowchart-elk': 'flowchart',
  swimlane: 'flowchart',
  'swimlane-beta': 'flowchart',
  sequenceDiagram: 'sequence',
  stateDiagram: 'state',
  'stateDiagram-v2': 'state',
  classDiagram: 'class',
  'classDiagram-v2': 'class',
  block: 'block',
  'block-beta': 'block',
  erDiagram: 'er',
  C4Context: 'c4',
  C4Container: 'c4',
  C4Component: 'c4',
  C4Dynamic: 'c4',
  C4Deployment: 'c4',
  requirementDiagram: 'requirement',
  gantt: 'gantt',
  journey: 'journey',
  timeline: 'timeline',
  cynefin: 'cynefin',
  'cynefin-beta': 'cynefin',
  agentflow: 'agentflow',
  'agentflow-beta': 'agentflow',
  usecase: 'usecase',
  'usecase-beta': 'usecase',
  zenuml: 'zenuml',
  wardley: 'wardley',
  'wardley-beta': 'wardley',
  pie: 'rules',
  gitGraph: 'rules',
  packet: 'rules',
  'packet-beta': 'rules',
  architecture: 'rules',
  'architecture-beta': 'rules',
  radar: 'rules',
  info: 'rules',
  'radar-beta': 'rules',
  quadrantChart: 'flat',
  xychart: 'xychart',
  'xychart-beta': 'xychart',
  sankey: 'sankey',
  'sankey-beta': 'sankey',
};

/**
 * The families laid out without re-indenting: every line keeps the leading
 * whitespace it has and its tail (see {@link TRIMS_TAILS}), and the formatter
 * only collapses runs of blank lines.
 */
const LIGHT_FAMILIES: ReadonlySet<Family> = new Set<Family>(['sankey']);

/**
 * The families whose statements group under a header line rather than inside
 * a block: a gantt, journey or timeline `section`, a cynefin domain. The
 * header sits at its block's depth and the lines after it one step deeper,
 * until the next header.
 */
const SECTIONED: ReadonlySet<Family> = new Set<Family>([
  'gantt',
  'journey',
  'timeline',
  'cynefin',
]);

/** Sequence blocks closed by `end`. */
const SEQUENCE_OPEN_RE =
  /^(?:alt|opt|loop|par|par_over|critical|break|rect|box)(?:\s|$)/;
/** Sequence branches that sit at their block's own depth. */
const SEQUENCE_BRANCH_RE = /^(?:else|and|option)(?:\s|$)/;
const END_RE = /^end\s*;?$/;

/**
 * Options for {@link formatBlockBody} and {@link formatText}.
 *
 * @public
 */
export interface FormatOptions {
  /**
   * One level of indentation: a number of spaces, or `'tab'`. Defaults to 4,
   * the width Mermaid's own documentation uses.
   */
  indent?: number | 'tab';
}

/**
 * mermaid's default `maxTextSize`: it refuses to render a diagram longer than
 * this. Only the page or app that renders a diagram can change it (a diagram's
 * own config cannot), so `fmt` holds every diagram to the default.
 */
const MAX_TEXT_SIZE = 50_000;

/**
 * Why `fmt` left a Mermaid block as it was rather than lay it out:
 *
 * - `unbalanced-blocks`: an `end` or `}` with nothing open, or a block (or a
 *   multi-line construct such as `accDescr {` or a state `note`) never closed
 * - `open-string`: an odd number of `"` leaves a string open to the end
 * - `fence-indent`: a line of a fenced block lacks the fence's indentation
 * - `mixed-line-endings`: the block (or `.mmd` file) mixes CRLF and LF
 * - `other-line-break`: the block holds, outside a quoted string, a lone CR,
 *   VT, FF, NEL, U+2028 or U+2029, which some mermaid lexers read as a line
 *   break
 * - `too-long`: indenting the block would take it past mermaid's default
 *   `maxTextSize` (50,000 characters), which it is under now
 * - `unclosed-fence`: the block's fence is never closed
 * - `inline-block`: a block-beta `block` or `end` shares a line with other
 *   statements, so the line cannot be placed at one depth
 * - `disabled`: the diagram turns formatting off with a
 *   `%% mermaid-lint-fmt: off` line ({@link FMT_OFF_DIRECTIVE})
 *
 * @public
 */
export type FormatSkipReason =
  | 'unbalanced-blocks'
  | 'open-string'
  | 'fence-indent'
  | 'mixed-line-endings'
  | 'other-line-break'
  | 'too-long'
  | 'unclosed-fence'
  | 'inline-block'
  | 'disabled';

/**
 * A short description of each {@link FormatSkipReason}, as `mermaid-lint fmt`
 * prints it after `left unformatted: `.
 *
 * @public
 */
export const FORMAT_SKIP_REASONS: Readonly<Record<FormatSkipReason, string>> = {
  'unbalanced-blocks':
    'its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)',
  'open-string': 'an odd number of `"` leaves a string open',
  'fence-indent': "a line lacks the fence's indentation",
  'mixed-line-endings': 'it mixes CRLF and LF line endings',
  'other-line-break':
    'it holds a lone CR, VT, FF, NEL, U+2028 or U+2029 outside a string, which some mermaid lexers read as a line break',
  'too-long':
    "indenting it would take it past 50,000 characters, mermaid's default `maxTextSize`, which it is under now",
  'unclosed-fence': 'its fence is never closed',
  'inline-block':
    'a `block` or `end` shares a line with other statements, so it cannot be indented',
  disabled: 'formatting is turned off by a `%% mermaid-lint-fmt: off` line',
};

/**
 * The comment that keeps `fmt` away from one diagram: a body line reading
 * `%% mermaid-lint-fmt: off`, anywhere in the diagram. Text after `off` is a
 * free-form reason. The whole diagram is then left byte for byte and reported
 * as skipped with reason `disabled`; there is no way to turn formatting off
 * for only part of a diagram.
 *
 * @public
 */
export const FMT_OFF_DIRECTIVE = '%% mermaid-lint-fmt: off';

const FMT_OFF_RE = /^\s*%%\s*mermaid-lint-fmt\s*:\s*off(?:\s|$)/;

/**
 * Whether a diagram body of a type `fmt` lays out turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}. A type it does not lay out is left alone anyway,
 * so its directive is not reported.
 */
function formattingDisabled(body: string): boolean {
  return (
    isFormattable(body) && body.split('\n').some((l) => FMT_OFF_RE.test(l))
  );
}

/**
 * A Mermaid block {@link formatTextWithReport} left as it was, though its
 * diagram type is one the formatter lays out.
 *
 * @public
 */
export interface FormatSkip {
  /**
   * 1-based line of the block in the document: its opening fence, or 1 for a
   * `.mmd` file.
   */
  line: number;
  /** Why it was left alone. */
  reason: FormatSkipReason;
}

/**
 * One run of lines {@link formatTextWithReport} rewrote, as a replacement:
 * input lines `startLine` to `endLine` became `lines`. Formatting drops blank
 * lines, so `lines` can be shorter than the range it replaces, or empty.
 * Lines are split on `\n`, so a CRLF line keeps its `\r`.
 *
 * @public
 */
export interface FormatChange {
  /** 1-based first line of the input that changed. */
  startLine: number;
  /** 1-based last line of the input that changed, inclusive. */
  endLine: number;
  /**
   * 1-based line of the formatted text where `lines` begin: where the range
   * ends up, even when `lines` is empty.
   */
  formattedStartLine: number;
  /** The lines that replace the range in the formatted text. */
  lines: string[];
}

/**
 * The result of {@link formatTextWithReport}.
 *
 * @public
 */
export interface FormatReport {
  /** The formatted text, as {@link formatText} returns it. */
  text: string;
  /** The blocks left unformatted, in document order. */
  skipped: FormatSkip[];
  /**
   * The Mermaid blocks found, counted as the lint run counts them: every
   * opened Mermaid fence, closed or not, or 1 for a `.mmd` file.
   */
  diagrams: number;
  /** How many of those blocks the formatter changed. */
  formatted: number;
  /**
   * What changed, in document order: at most one run per Mermaid block,
   * from its first changed line to its last, in input line numbers. Empty
   * when `text` is the input.
   */
  changes: FormatChange[];
}

/**
 * The one run where `after` differs from `before`, trimmed of the lines they
 * share at each end, or `null` when they are the same. `beforeStart` and
 * `afterStart` are the 1-based lines where each begins in its document.
 */
export function changedRun(
  before: string[],
  after: string[],
  beforeStart: number,
  afterStart: number,
): FormatChange | null {
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  if (head === before.length && head === after.length) return null;
  let tail = 0;
  while (
    tail < shorter - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  return {
    startLine: beforeStart + head,
    endLine: beforeStart + before.length - tail - 1,
    formattedStartLine: afterStart + head,
    lines: after.slice(head, after.length - tail),
  };
}

function indentUnit(opts?: FormatOptions): string {
  const indent = opts?.indent ?? 4;
  return indent === 'tab' ? '\t' : ' '.repeat(indent);
}

/**
 * Whether a line leaves a multi-line construct open, so that the lines after it
 * belong to that construct rather than being statements of their own.
 *
 * The constructs are text — a quoted label continued on the next line, an
 * `accDescr { … }` block, a `%%{ … }%%` directive, a state `note … end note` —
 * and their leading whitespace can be part of what renders. The formatter leaves
 * them byte for byte. An odd count of `"` errs towards "open": treating a
 * stray quote as an open string only means the formatter declines to touch the
 * lines after it.
 */
type Region = {
  until: (trimmed: string) => boolean;
  /**
   * Whether the line that closes the region is a statement line of its own,
   * so it may open a region in turn (a bare `title` right after a bare
   * `section`).
   */
  chain?: boolean;
  /** Left open at the end, why the body is declined. */
  reason: FormatSkipReason;
  /**
   * Whether the region runs to the end of the body, every line kept as
   * written, which is no reason to decline it ({@link restOfBody}).
   */
  rest?: boolean;
} | null;

function openRegion(trimmed: string, family: Family): Region {
  if (clickReadsOn(trimmed, family)) return restOfBody();
  // A `%%{` directive left open, at the start of the line or after text
  // (`--%%{`), runs on to its `}%%` as written.
  const bare = withoutDirectives(trimmed);
  const lastOpen = bare.lastIndexOf('%%{');
  if (lastOpen !== -1 && !bare.includes('}%%', lastOpen + 3)) {
    return { until: (t) => t.includes('}%%'), reason: 'unbalanced-blocks' };
  }
  // A Markdown string ("` … `") runs to its closing backtick and quote, so
  // a quote inside it does not end it: left open, it reads on as written.
  if (trimmed.split('"`').length > trimmed.split('`"').length) {
    return { until: (t) => t.includes('`"'), reason: 'open-string' };
  }
  // An HTML tag left open, even in a comment: mermaid takes the text up to
  // its `>`, quotes and line breaks included, for the tag.
  if (/<[A-Za-z!/]/.test(trimmed.slice(trimmed.lastIndexOf('>') + 1))) {
    return { until: (t) => t.includes('>'), reason: 'unbalanced-blocks' };
  }
  // A directive that ends a statement's line takes the line break with it,
  // so mermaid reads the next line as the rest of that statement.
  if (!trimmed.startsWith('%%') && trimmed.endsWith('}%%')) {
    return nextStatementLine();
  }
  if (
    /^accDescr\s*\{/.test(trimmed) &&
    !withoutDirectives(trimmed).includes('}')
  ) {
    // A directive inside it may span lines; its braces are not the block's.
    let inDirective = false;
    return {
      until: (t) => {
        let rest = t;
        if (inDirective) {
          const end = rest.indexOf('}%%');
          if (end < 0) return false;
          inDirective = false;
          rest = rest.slice(end + 3);
        }
        rest = withoutDirectives(rest);
        const open = rest.indexOf('%%{');
        if (open >= 0) {
          inDirective = true;
          return rest.slice(0, open).includes('}');
        }
        return rest.includes('}');
      },
      reason: 'unbalanced-blocks',
    };
  }
  if (
    family === 'state' &&
    /^note\s+(?:left|right)\s+of\s/i.test(trimmed) &&
    !trimmed.includes(':')
  ) {
    return {
      until: (t) => /^end\s+note\b/i.test(t),
      reason: 'unbalanced-blocks',
    };
  }
  if (family === 'flowchart' || family === 'agentflow') {
    const edge = edgeLabelRegion(trimmed);
    if (edge) return edge;
  }
  if (family === 'flowchart') {
    const code = trimmed.replace(/"[^"]*"/g, '""');
    // A subgraph title in brackets reads on into the next line as written.
    if (
      /\bsubgraph\b/.test(code) &&
      countChar(code, '[') > countChar(code, ']')
    ) {
      let open = countChar(code, '[') - countChar(code, ']');
      return {
        until: (t) => {
          const c = t.replace(/"[^"]*"/g, '""');
          open += countChar(c, '[') - countChar(c, ']');
          return open <= 0;
        },
        reason: 'unbalanced-blocks',
      };
    }
    // The lexer reads `end` as a keyword wherever it stands, so a subgraph
    // title holding it reads the next line as the rest of the statement (a
    // `click` is handled by clickReadsOn).
    if (/^subgraph\s[^;]*\bend\b/.test(code)) return nextStatementLine();
    // A node's shape (`A[`, `A(`, `A{`, `A@{`) left open reads its text, or
    // its YAML, on into the next lines as written.
    const shape = lexisRegion(trimmed, FLOWCHART_SHAPES);
    if (shape) return shape;
  }
  if (family === 'usecase') {
    // A `<<stereotype>>` left open reads on into the next line as written.
    const code = trimmed.replace(/"[^"]*"/g, '""');
    if (code.split('<<').length > code.split('>>').length) {
      return { until: (t) => t.includes('>>'), reason: 'unbalanced-blocks' };
    }
  }
  if (family === 'class') {
    // A backtick name and a `~` generic read their text across lines as
    // written, and a `call` with no arguments looks for them on the next.
    for (const ch of ['`', '~']) {
      if (countChar(trimmed, ch) % 2 === 1) {
        return {
          until: (t) => countChar(t, ch) % 2 === 1,
          reason: 'unbalanced-blocks',
        };
      }
    }
  }
  if (family === 'agentflow') {
    // `flow` or `connector` with no name reads on into the next line.
    if (/^(?:flow|connector)$/.test(trimmed)) return nextStatementLine();
  }
  const lexis = LEXIS[family];
  if (lexis) return lexisRegion(trimmed, lexis);
  if (family === 'gantt' || family === 'journey' || family === 'timeline') {
    // jison's `\s` takes a line break, so a keyword whose argument runs to
    // the end of the line, written with none, reads the next line as it.
    if (endsWithBareKeyword(trimmed, family)) return nextStatementLine();
    // Text after a one-line `accDescr { … }` reads on into the next line.
    if (/^accDescr\s*\{[^}]*\}\s*\S/.test(trimmed)) return nextStatementLine();
    // The same goes for a timeline event with no text (`2004 :`): it reads
    // the next line's leading whitespace as its text.
    if (family === 'timeline' && trimmed.endsWith(':')) {
      return nextStatementLine();
    }
    // A gantt `click … call f(…)` reads its arguments across lines, and a
    // `call f` with none looks for them on the next line.
    if (family === 'gantt' && /^click\s.*\bcall\b/i.test(trimmed)) {
      let open = 0;
      const count = (t: string) => {
        for (const ch of t) open += ch === '(' ? 1 : ch === ')' ? -1 : 0;
      };
      count(trimmed);
      if (open > 0) {
        return {
          until: (t) => {
            count(t);
            return open <= 0;
          },
          reason: 'unbalanced-blocks',
        };
      }
    }
  }
  if (!trimmed.startsWith('%%') && countQuotes(trimmed) % 2 === 1) {
    return { until: (t) => countQuotes(t) % 2 === 1, reason: 'open-string' };
  }
  return null;
}

/**
 * A region of every line left in the body, kept as written. It follows a
 * `click` in a form whose reading mermaid's lexer carries on across line
 * breaks in ways too varied to follow (a `click` inside a title, one with no
 * callback, a `call` with no arguments): the lines after it keep their
 * indentation, and the lines before it are laid out as usual.
 */
function restOfBody(): Region {
  return { until: () => false, reason: 'unbalanced-blocks', rest: true };
}

/**
 * A region of the lines up to and including the next one that is neither
 * blank nor a `%%` comment, which mermaid reads as the rest of a statement
 * left without its argument: its leading whitespace is part of the argument.
 */
function nextStatementLine(): Region {
  return {
    until: (t) => t !== '' && !(t.startsWith('%%') && !t.startsWith('%%{')),
    reason: 'unbalanced-blocks',
    chain: true,
  };
}

/**
 * A flowchart-style edge label left open at the end of its line: an odd
 * number of `|` (`A -->|first`), or text after `--`, `==` or `-.` with no
 * arrow to close it (`A -- first`). mermaid reads the label on into the next
 * line, leading whitespace included.
 */
const OPEN_PIPE_LABEL_RE = /(?:--|==|-\.|\.-|~~)[>ox]?\s*\|[^|]*$/;

function edgeLabelRegion(trimmed: string): Region {
  const code = trimmed.replace(/"[^"]*"/g, '""');
  if (code.startsWith('%%')) return null;
  // Only a `|` right after an arrow opens a label: an odd count elsewhere
  // (`A[a|b]`) is text, and the line ends where it does.
  if (countChar(code, '|') % 2 === 1 && OPEN_PIPE_LABEL_RE.test(code)) {
    return {
      until: (t) => countChar(t, '|') % 2 === 1,
      reason: 'unbalanced-blocks',
    };
  }
  if (openEdgeText(code)) {
    return {
      until: (t) => EDGE_CLOSER_RE.test(t),
      reason: 'unbalanced-blocks',
    };
  }
  return null;
}

/** An arrow or link that ends an edge's text (`-->`, `---`, `==>`, `.->`). */
const EDGE_CLOSER_RE = /-{2}>|--[-xo]|==>|==[=xo]|\.->|\.-[xo]|-\.-/;

/** Whether `code` ends inside an edge's text: an opener with no closer after. */
function openEdgeText(code: string): boolean {
  const opener = /(?:--|==|-\.)(?![-=.>xo])/g;
  let last = -1;
  for (let m = opener.exec(code); m; m = opener.exec(code)) {
    // `---`, `-->` and the like are links, not text openers.
    if (m.index > 0 && '-=.'.includes(code[m.index - 1])) continue;
    last = m.index + m[0].length;
  }
  return last >= 0 && !EDGE_CLOSER_RE.test(code.slice(last));
}

function countChar(s: string, c: string): number {
  let n = 0;
  for (const ch of s) if (ch === c) n++;
  return n;
}

/**
 * The keywords of gantt, journey and timeline whose argument jison reads with
 * `\s[^\n]+` (or the like), as the last word of a line. Such a word is a
 * keyword with no argument only where a statement starts
 * ({@link endsWithBareKeyword}).
 */
const BARE_KEYWORD_RE: Record<'gantt' | 'journey' | 'timeline', RegExp> = {
  gantt:
    /(?<![\w-])(?:title|section|dateFormat|axisFormat|tickInterval|includes|excludes|todayMarker|weekday|weekend|accDescription|accTitle|accDescr);?$/i,
  journey: /(?<![\w-])(?:title|section|accTitle|accDescr);?$/i,
  timeline: /(?<![\w-])(?:title|section|accTitle|accDescr);?$/i,
};

/**
 * What may stand before a bare keyword on its line, the start of a statement:
 * nothing, a `;` or the `}` of an `accDescr { … }`, the header (`gantt title`,
 * `timeline TD title`), or in gantt a `weekday` or `weekend`, whose argument
 * is one word (`weekday monday title`).
 */
const STATEMENT_START_RE: Record<'gantt' | 'journey' | 'timeline', RegExp> = {
  gantt: /(?:^|[;}]|^gantt|^week(?:day|end)\s+\S+)$/i,
  journey: /(?:^|[;}]|^journey)$/,
  timeline: /(?:^|[;}]|^timeline(?:\s+\S+)?)$/,
};

/**
 * Whether a gantt, journey or timeline line ends with a keyword that has no
 * argument, so that mermaid reads the next line as its argument: alone,
 * after another statement, on the header line, or split by a directive
 * (`ti%%{…}%%tle`). The same word ending another statement's text is part of
 * that text, which runs to the end of the line: a section named `Section`, a
 * title, period or event ending in `title`, a journey task's actor.
 */
function endsWithBareKeyword(trimmed: string, family: Family): boolean {
  if (family !== 'gantt' && family !== 'journey' && family !== 'timeline') {
    return false;
  }
  const bare = withoutDirectives(trimmed);
  const keyword = BARE_KEYWORD_RE[family].exec(bare);
  if (!keyword) return false;
  return STATEMENT_START_RE[family].test(
    bare.slice(0, keyword.index).trimEnd(),
  );
}

/**
 * What can carry a statement over a line break in one of the newer families,
 * read as its mermaid 13 lexer reads it:
 *
 * - `quotes`: the characters that open a string, which may span lines (the
 *   shared rule lexer's `"…"` and `'…'`, with `\` escapes).
 * - `brackets`: the openers of a run that may span lines (a `@{ … }` metadata
 *   or JSON body, a radar `{ … }` list, an xychart `[ … ]` array). A family
 *   whose `{ … }` is a block it nests leaves `{` out.
 * - `blockComments`: whether `/* … *\/` comments exist.
 * - `lineComments`: the comment markers that end the scan of a line.
 * - `text`: the statements read to the end of their line, never scanned for
 *   strings (`title Alice's map`).
 *
 * A line that leaves any of them open starts a region the formatter keeps
 * byte for byte, up to and including the line that closes it. Reading too
 * much as open only leaves more lines as written; reading too little would
 * re-indent text inside a string, so every doubt errs towards open.
 */
interface Lexis {
  quotes: string;
  brackets: string;
  blockComments: boolean;
  lineComments: readonly string[];
  text: RegExp | null;
  /**
   * Whether the lexer skips a `---` … `---` block anywhere in the body (the
   * shared rule lexer's `YAML` trivia), whose closing `---` counts only at
   * the start of a line.
   */
  yaml?: boolean;
}

const RULE_TEXT_RE = /^(?:title(?:\s|$)|accTitle\s*:|accDescr\s*:)/;

/**
 * The families whose lexers read a `click` across line breaks: a region
 * whose last line holds one keeps the rest of the body as written.
 */
const CLICK_FAMILIES: ReadonlySet<Family> = new Set<Family>([
  'flowchart',
  'agentflow',
  'class',
  'gantt',
]);

/**
 * Whether a line holds a `click` in a form whose reading the lexer carries on
 * across line breaks ({@link restOfBody}): in a flowchart, any `click` but a
 * whole statement (`click A cb`, `click A call f(x)`), including one inside a
 * title or after another statement, and the same in a class diagram or
 * gantt; in agentflow, one inside a name or with no quoted URL or arguments.
 */
function clickReadsOn(trimmed: string, family: Family): boolean {
  if (!CLICK_FAMILIES.has(family) || !/click\b/i.test(trimmed)) return false;
  if (family === 'agentflow') {
    return /^click\s/.test(trimmed)
      ? !/["(]/.test(trimmed)
      : /\bclick\b/.test(trimmed);
  }
  const code = trimmed.replace(/"[^"]*"/g, '""');
  return (
    !WHOLE_CLICK_RE.test(code) || countChar(code, '(') > countChar(code, ')')
  );
}

/**
 * A flowchart `click` statement whole on its line: an id and a callback or
 * URL, and a `call` with its arguments.
 */
const WHOLE_CLICK_RE = /^click\s+\S+\s+(?!call\b)\S|^click\s+\S+\s+call\b.*\(/i;

/** The flowchart lexer's strings and shapes, for {@link lexisRegion}. */
const FLOWCHART_SHAPES: Lexis = {
  quotes: '"',
  brackets: '{[(',
  blockComments: false,
  lineComments: ['%%'],
  text: null,
};

const LEXIS: Partial<Record<Family, Lexis>> = {
  rules: {
    quotes: `"'`,
    brackets: '{[(',
    blockComments: false,
    lineComments: ['%%'],
    text: RULE_TEXT_RE,
    yaml: true,
  },
  cynefin: {
    quotes: `"'`,
    brackets: '{[(',
    blockComments: false,
    lineComments: ['%%'],
    text: RULE_TEXT_RE,
    yaml: true,
  },
  wardley: {
    quotes: `"'`,
    brackets: '[(',
    blockComments: false,
    lineComments: ['%%'],
    text: RULE_TEXT_RE,
    yaml: true,
  },
  usecase: {
    quotes: `"'`,
    brackets: '{[(',
    blockComments: false,
    lineComments: ['%%'],
    text: RULE_TEXT_RE,
  },
  agentflow: {
    quotes: '"',
    brackets: '{[(',
    blockComments: false,
    lineComments: ['%%'],
    text: RULE_TEXT_RE,
  },
  zenuml: {
    quotes: '"',
    // A condition or argument list reads its text across lines as written.
    brackets: '(',
    blockComments: true,
    lineComments: ['%%', '//'],
    text: /^title(?:\s|$)/,
  },
  flat: {
    quotes: '"',
    brackets: '[{',
    blockComments: false,
    lineComments: ['%%'],
    text: /^(?:title(?:\s|$)|accTitle\s*:|accDescr\s*:)/,
  },
};
LEXIS.xychart = LEXIS.flat;

/** Where a {@link Lexis} scan stands at the end of a line. */
interface ScanState {
  quote: string | null;
  comment: boolean;
  depth: number;
}

/** Scan one line from `state`, returning where it stands at the line's end. */
function scanLexis(line: string, lexis: Lexis, from: ScanState): ScanState {
  let { quote, comment, depth } = from;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (comment) {
      if (ch === '*' && line[i + 1] === '/') {
        comment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (lexis.lineComments.some((m) => line.startsWith(m, i))) break;
    if (lexis.blockComments && ch === '/' && line[i + 1] === '*') {
      comment = true;
      i++;
    } else if (lexis.quotes.includes(ch)) quote = ch;
    else if (lexis.brackets.includes(ch)) depth++;
    else if (depth > 0 && ')]}'.includes(ch)) depth--;
  }
  // A `\` that escapes the line break leaves the string open, as the lexer
  // fails the string there: open is the safe reading either way.
  return { quote, comment, depth };
}

const NEUTRAL: ScanState = { quote: null, comment: false, depth: 0 };

const isOpen = (s: ScanState) => s.quote !== null || s.comment || s.depth > 0;

function lexisRegion(trimmed: string, lexis: Lexis): Region {
  if (trimmed.startsWith('%%')) return null;
  if (lexis.text?.test(trimmed)) return null;
  let state = scanLexis(trimmed, lexis, NEUTRAL);
  if (!isOpen(state)) return null;
  const reason = (): FormatSkipReason =>
    state.quote ? 'open-string' : 'unbalanced-blocks';
  const region: NonNullable<Region> = {
    until: (t) => {
      state = scanLexis(t, lexis, state);
      region.reason = reason();
      return !isOpen(state);
    },
    reason: reason(),
  };
  return region;
}

function countQuotes(s: string): number {
  let n = 0;
  for (const ch of s) if (ch === '"') n++;
  return n;
}

/**
 * Whether the formatter keeps a line's trailing whitespace (beside the lines
 * that open a region, which `layoutBody` keeps itself). It trims a tail only
 * in a family of {@link TRIMS_TAILS}, and there only off a line that holds no
 * `%` (a comment or a directive, which mermaid strips and which can leave
 * the blank before the line break to the statement around it) and does not
 * read its tail as text: a C4 `title` keeps its trailing spaces in the SVG,
 * a zenuml `//` comment in its message's comment, and a wardley link label
 * runs from its `;` to the end of the line, where one of spaces alone is
 * still a label and none is a syntax error.
 */
function keepsTail(trimmed: string, family: Family): boolean {
  if (!TRIMS_TAILS.has(family)) return true;
  if (trimmed.includes('%')) return true;
  if (family === 'c4') return /^title\s/.test(trimmed);
  if (family === 'zenuml') return trimmed.startsWith('//');
  if (family === 'wardley') return trimmed.includes(';');
  return false;
}

/**
 * Whether a line is kept exactly as written, indentation and tail included.
 *
 * - A `%%{ … }%%` directive in a family of {@link READS_DIRECTIVE_BLANKS}:
 *   mermaid strips it before parsing, and those lexers read the whitespace
 *   it leaves (gantt rejects one that ends the text with no trailing space;
 *   xychart counts the line breaks around it).
 * - A flowchart or agentflow line holding `direction` and a word anywhere
 *   (in an `accTitle:`, a label, a style), which the lexer's direction rule
 *   reads differently at the start of a line than after indentation.
 * - A line that starts with a single `%`, which no type reads as a
 *   statement: gantt rejects a directive after one that is indented.
 * - In a family whose lexer skips `---` … `---` blocks ({@link Lexis.yaml}),
 *   a line that starts with `---` (once its directives are gone): the block's
 *   closer counts only at the start of a line.
 */
function isVerbatim(trimmed: string, family: Family): boolean {
  if (trimmed.startsWith('%%{') && READS_DIRECTIVE_BLANKS.has(family)) {
    return true;
  }
  // xychart reads a statement after an indented comment differently.
  if (family === 'xychart' && trimmed.startsWith('%%')) return true;
  // A line starting with one `%` is no statement in any type, and gantt
  // reads a directive after an indented one differently.
  if (trimmed.startsWith('%') && !trimmed.startsWith('%%')) return true;
  // `direction LR` anywhere on an indented line can be taken by the
  // flowchart lexer's direction rule, or left to the statement, by where the
  // line starts.
  if (
    (family === 'flowchart' || family === 'agentflow') &&
    /\bdirection\s+\S/.test(trimmed)
  ) {
    return true;
  }
  if (!LEXIS[family]?.yaml) return false;
  // A directive that starts a `---` with its dashes split around it may
  // close a YAML block, which counts only at the start of a line.
  if (trimmed.startsWith('-') && trimmed.includes('%%{')) return true;
  return withoutDirectives(trimmed).startsWith('---');
}

/** A line without its `%%{ … }%%` directives, which mermaid strips. */
function withoutDirectives(line: string): string {
  // By index, not a lazy regex: that one is quadratic on a line of `%%{`
  // with no `}%%`.
  let out = '';
  let at = 0;
  for (;;) {
    const open = line.indexOf('%%{', at);
    const close = open === -1 ? -1 : line.indexOf('}%%', open + 3);
    if (close === -1) return out + line.slice(at);
    out += line.slice(at, open);
    at = close + 3;
  }
}

/**
 * Characters that some of mermaid's lexers read as a line break (and every
 * one as whitespace) and `split('\n')` does not, so a statement after one
 * would be laid out as part of the line before it. A body with one outside a
 * quoted string is declined; inside a string it is label text, which the
 * formatter never touches.
 */
const OTHER_LINE_BREAK_RE = /[\r\v\f\u0085\u2028\u2029]/;

/**
 * Leading and trailing whitespace as the formatter owns it: spaces and tabs.
 * Any other whitespace (a no-break space, U+3000) may be part of a label, so
 * it stays, as `String.prototype.trim` would not leave it.
 */
const trimLine = (s: string) => trimLineEnd(trimLineStart(s));
const trimLineStart = (s: string) => s.replace(/^[ \t]+/, '');
const trimLineEnd = (s: string) => {
  // A loop, not `/[ \t]+$/`, which is quadratic on a long run of blanks
  // that does not end the line.
  let end = s.length;
  while (end > 0 && (s[end - 1] === ' ' || s[end - 1] === '\t')) end--;
  return s.slice(0, end);
};

/**
 * The families whose trailing whitespace the formatter trims (see
 * {@link keepsTail}); every other family keeps the tail of every line. A
 * trailing blank is harmless to keep and can be anything but harmless to
 * trim, so a family is listed only where its lexer reads blanks and line
 * breaks apart: blanks are skipped, a line break ends the statement, and only
 * strings, brackets and comments run on past it, which the formatter keeps as
 * regions. Rendered before and after with a blank added at every token
 * boundary of every statement (a statement cut there and continued on the
 * next line, or a whole one), these never changed.
 *
 * The rest read the blank in too many places to list. Their lexers are ports
 * of jison grammars, whose `\s` takes a line break, so a blank before the
 * break lets a statement run on into the next line where the line break
 * alone ends it: a state `A --> ` or `A : `, a sequence `A->> ` or
 * `Note over A `, a class or ER `A --> B : `, a requirement `id: `, a
 * flowchart `classDef c fill:#f00, `. Trimming then fails a valid diagram, and
 * the reverse happens too: a sequence `title ` with nothing after it is a
 * syntax error that the trimmed `title` is not, and a flowchart reads a
 * subgraph header's tail (`subgraph S ` gets a generated id, #283), and a
 * `linkStyle`'s or `classDef`'s in its style. Others read a keyword's argument
 * to the end of the line (a gantt or journey `title` or `section`, a timeline
 * period or event), take the line break after `A : ` as the argument (a gantt
 * task), or count it (xychart); a sankey value of spaces alone is a value, and
 * agentflow keeps a style's trailing spaces wherever it sits.
 */
const TRIMS_TAILS: ReadonlySet<Family> = new Set<Family>([
  'c4',
  'block',
  'rules',
  'cynefin',
  'usecase',
  'wardley',
  'zenuml',
]);

/** The families that reject a line of blanks where they accept an empty one. */
const READS_BLANK_LINES: ReadonlySet<Family> = new Set<Family>([
  'sankey',
  'xychart',
]);

/**
 * The families whose lexers read the whitespace a stripped `%%{ … }%%`
 * directive leaves behind, so a directive line is kept exactly as written
 * ({@link isVerbatim}).
 */
const READS_DIRECTIVE_BLANKS: ReadonlySet<Family> = new Set<Family>([
  'gantt',
  'journey',
  'timeline',
  'flat',
  'xychart',
  'sankey',
  'agentflow',
]);

/**
 * The families whose runs of blank lines are kept whole rather than
 * collapsed to one: xychart's lexer leaves the context a statement opened
 * (`x-axis A; line [1]`) one line break at a time, so `title Q1` three lines
 * later parses where one line later it does not.
 */
const KEEPS_BLANK_LINES: ReadonlySet<Family> = new Set<Family>(['xychart']);

type DepthChange = { close: boolean; open: boolean; branch: boolean };

const NO_DEPTH_CHANGE: DepthChange = {
  close: false,
  open: false,
  branch: false,
};

/**
 * How a structural line moves the depth: before it is printed, and after.
 * `null` for a line the formatter cannot place at one depth (block-beta's
 * `inline-block`), which makes it decline the diagram.
 */
function depthChange(trimmed: string, family: Family): DepthChange | null {
  if (trimmed.startsWith('%%')) return NO_DEPTH_CHANGE;
  switch (family) {
    case 'flowchart':
      return {
        close: END_RE.test(trimmed),
        // `subgraph A; B; end` opens and closes on one line.
        open: /^subgraph(?:\s|$)/.test(trimmed) && !trimmed.includes(';'),
        branch: false,
      };
    case 'sequence':
      return {
        close: END_RE.test(trimmed),
        open: SEQUENCE_OPEN_RE.test(trimmed),
        branch: SEQUENCE_BRANCH_RE.test(trimmed),
      };
    case 'state':
      return {
        close: trimmed.startsWith('}'),
        open: /^state\s.*\{$/.test(trimmed),
        branch: false,
      };
    case 'class':
    case 'er':
    case 'c4':
    case 'requirement':
    case 'wardley':
      return braceBlock(trimmed);
    case 'block':
      return blockBetaBlock(trimmed);
    case 'agentflow':
      return {
        close: END_RE.test(trimmed),
        open: /^(?:flow(?:\s|$)|global\s*$)/.test(trimmed),
        branch: false,
      };
    case 'usecase':
      return {
        close: END_RE.test(trimmed),
        open: /^systemBoundary(?:\s|$)/.test(trimmed),
        branch: false,
      };
    case 'zenuml':
      return zenumlBlock(trimmed);
    case 'gantt':
    case 'journey':
    case 'timeline':
    case 'cynefin':
    case 'rules':
    case 'flat':
    case 'xychart':
    case 'sankey':
      return NO_DEPTH_CHANGE;
  }
}

/**
 * ZenUML `{ … }` blocks: a line ending in `{` opens one, a line starting with
 * `}` closes one, and a line doing both (`} else {`, `} catch {`) is a branch
 * at its block's own depth. Braces anywhere else must balance on their line
 * (`if(x) { A->B: m }`); one that does not makes the formatter decline.
 */
function zenumlBlock(trimmed: string): DepthChange | null {
  const code = zenumlCode(trimmed);
  const close = code.startsWith('}');
  const open = code.endsWith('{') && code !== '}';
  const inner = code.slice(close ? 1 : 0, open ? -1 : undefined);
  let depth = 0;
  for (const ch of inner) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) return null;
  }
  if (depth !== 0) return null;
  if (close && open) return { close: false, open: false, branch: true };
  return { close, open, branch: false };
}

/** A ZenUML line without its strings and its `//` or `%%` comment, trimmed. */
function zenumlCode(trimmed: string): string {
  let out = '';
  let quote = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === '"') quote = false;
      continue;
    }
    if (trimmed.startsWith('//', i) || trimmed.startsWith('%%', i)) break;
    if (ch === '"') quote = true;
    else out += ch;
  }
  return out.trim();
}

/**
 * A section header of a {@link SECTIONED} family, or a cynefin domain. A
 * cynefin domain name followed by `-->` starts a transition, not a domain.
 */
function isSectionHeader(trimmed: string, family: Family): boolean {
  if (family === 'cynefin') {
    return /^(?:complex|complicated|clear|chaotic|confusion)(?!\s*-->)/.test(
      trimmed,
    );
  }
  return /^section(?:\s|$)/i.test(trimmed);
}

/**
 * Whether a line belongs under the section header before it. In cynefin only
 * the items (strings) do, and any other statement ends the domain.
 */
function inSection(trimmed: string, family: Family): boolean {
  if (family !== 'cynefin') return true;
  return /^["']/.test(trimmed) || trimmed.startsWith('%%');
}

/**
 * block-beta `block … end` (and `block:id … end`). Its lexer reads tokens, not
 * lines, so `block` and `end` may share a line with other statements. Only a
 * line that starts with `block` and one that is only `end` are placed; either
 * word anywhere else outside a quoted string makes the formatter decline.
 */
function blockBetaBlock(trimmed: string): DepthChange | null {
  const unquoted = trimmed.replace(/"[^"]*"/g, '""');
  const opener = /^block(?::|\b)/.exec(unquoted);
  const rest = opener ? unquoted.slice(opener[0].length) : unquoted;
  if (unquoted !== 'end' && /\b(?:block|end)\b/.test(rest)) return null;
  return { close: unquoted === 'end', open: opener !== null, branch: false };
}

/**
 * `{ … }` blocks (class bodies and namespaces, ER attribute bodies, C4
 * boundaries and deployment nodes, requirement and element bodies): a line ending in `{` opens one,
 * and a line that is only `}` closes it. A brace anywhere else moves nothing, so
 * a one-line `class A { +x }` stays one statement, and one that leaves a block
 * open or closes one twice makes the formatter decline.
 */
function braceBlock(trimmed: string): DepthChange {
  return {
    close: trimmed === '}',
    open: trimmed.endsWith('{') && !/^accDescr\s*\{/.test(trimmed),
    branch: false,
  };
}

/**
 * Lay out one diagram body: re-indent it under its header and by block
 * nesting, trim trailing whitespace, collapse runs of blank lines, and drop
 * blank lines at either end.
 *
 * Only leading whitespace, trailing whitespace and blank lines change — never
 * the text of a statement — so the formatted diagram renders as the original
 * does. Every type whose indentation mermaid ignores is re-indented, from
 * flowchart to zenuml; sankey only loses extra blank lines. Types whose
 * indentation is structure (mindmap, kanban, treeView, ishikawa, treemap,
 * venn), eventmodeling, railroad, json and yaml are kept byte for byte, as
 * are a leading YAML frontmatter block, multi-line text constructs, the
 * lines mermaid reads as the argument of the line before, and the trailing
 * whitespace of a line where mermaid reads it (a class `style`, an ER
 * `classDef` or `style`, a C4 `title`, every line of gantt, journey,
 * timeline, quadrantChart, xychart, sankey and agentflow). A body whose blocks
 * do not balance (an `end` or `}` with nothing open, or a block left open), or
 * that has a line it cannot place at one depth, is returned unchanged rather
 * than half-formatted, as is one that turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}.
 *
 * Unlike {@link fixBlockBody}, this may change the number of lines, so it is
 * not for hosts that map fixes back line by line.
 *
 * @param body - Raw diagram source (no surrounding fences).
 * @param opts - Indentation (see {@link FormatOptions}).
 * @returns The formatted body, or `body` itself when it is not formatted.
 * @public
 */
export function formatBlockBody(body: string, opts?: FormatOptions): string {
  const laid = layoutBody(body, opts);
  return 'text' in laid ? laid.text : body;
}

/** Whether `fmt` lays out a body of this diagram type at all. */
function isFormattable(body: string): boolean {
  return FAMILIES[detectDiagramType(body)] !== undefined;
}

/**
 * {@link formatBlockBody}, saying why when it declines a body whose type it
 * lays out. A type it does not lay out comes back as `{ text: body }`.
 */
function layoutBody(
  body: string,
  opts?: FormatOptions,
): { text: string } | { skip: FormatSkipReason } {
  const family = FAMILIES[detectDiagramType(body)];
  if (!family) return { text: body };
  if (formattingDisabled(body)) return { skip: 'disabled' };
  if (OTHER_LINE_BREAK_RE.test(body.replace(/"[^"\n]*"/g, '""'))) {
    return { skip: 'other-line-break' };
  }
  const unit = indentUnit(opts);

  const lines = body.split('\n');
  const keepsBlankRuns =
    READS_DIRECTIVE_BLANKS.has(family) && body.includes('%%{');
  const frontmatter = locateFrontmatter(lines);
  const out: string[] = frontmatter ? lines.slice(0, frontmatter.end + 1) : [];
  const fmLength = out.length;

  let depth = 0;
  let seenHeader = false;
  let region: Region = null;
  let pendingBlanks = 0;
  // In a SECTIONED family: whether a section header has been seen, so the
  // lines after it sit one step deeper.
  let section = false;

  for (let i = frontmatter ? frontmatter.end + 1 : 0; i < lines.length; i++) {
    const line = lines[i];
    if (region) {
      out.push(line);
      const t = trimLine(line);
      if (region.until(t)) {
        region = region.chain
          ? openRegion(t, family)
          : CLICK_FAMILIES.has(family) && /click\b/.test(t)
            ? restOfBody()
            : endsWithBareKeyword(t, family)
              ? nextStatementLine()
              : null;
      }
      continue;
    }
    const trimmed = trimLine(line);
    // A line of blanks is a syntax error in sankey and xychart, where an
    // empty line is not, and a family that reads the blanks a directive
    // leaves reads one before it: it stays as written.
    if (
      trimmed.length === 0 &&
      line.length > 0 &&
      seenHeader &&
      (READS_BLANK_LINES.has(family) || keepsBlankRuns)
    ) {
      for (let b = 0; b < pendingBlanks; b++) out.push('');
      pendingBlanks = 0;
      out.push(line);
      continue;
    }
    if (trimmed.length === 0) {
      if (out.length > fmLength) pendingBlanks++;
      continue;
    }
    const blanks = KEEPS_BLANK_LINES.has(family)
      ? pendingBlanks
      : Math.min(pendingBlanks, 1);
    for (let b = 0; b < blanks; b++) out.push('');
    pendingBlanks = 0;

    const isHeader = !seenHeader && !trimmed.startsWith('%%');
    const change = isHeader ? NO_DEPTH_CHANGE : depthChange(trimmed, family);
    if (!change) return { skip: 'inline-block' };
    if (change.close) {
      if (depth === 0) return { skip: 'unbalanced-blocks' };
      depth--;
    }
    if (change.branch && depth === 0) return { skip: 'unbalanced-blocks' };
    let sectionStep = 0;
    if (SECTIONED.has(family) && !isHeader) {
      if (isSectionHeader(trimmed, family)) section = true;
      else if (!inSection(trimmed, family)) section = false;
      else if (section) sectionStep = 1;
      // A timeline event continued on a line of its own (`: Google`) sits
      // one step under its period.
      if (family === 'timeline' && trimmed.startsWith(':')) sectionStep++;
    }
    const level =
      seenHeader && !isHeader
        ? 1 + depth - (change.branch ? 1 : 0) + sectionStep
        : 0;

    region = openRegion(trimmed, family);
    // A line that opens a text region keeps its tail: its trailing whitespace
    // may be inside the string it opens.
    const keepsLineTail = region !== null || keepsTail(trimmed, family);
    if (isVerbatim(trimmed, family)) {
      out.push(line);
    } else if (LIGHT_FAMILIES.has(family)) {
      out.push(keepsLineTail ? line : trimLineEnd(line));
    } else {
      const content = keepsLineTail ? trimLineStart(line) : trimmed;
      out.push(unit.repeat(level) + content);
    }

    if (isHeader) seenHeader = true;
    if (change.open) depth++;
  }
  if (region && !region.rest) return { skip: region.reason };
  if (depth !== 0 && !region?.rest) return { skip: 'unbalanced-blocks' };
  const text = out.join('\n');
  if (text.length > MAX_TEXT_SIZE && body.length <= MAX_TEXT_SIZE) {
    return { skip: 'too-long' };
  }
  return { text };
}

/**
 * Format every Mermaid diagram in a document with {@link formatBlockBody},
 * returning the new text. A `.mmd` path formats the whole file as one diagram;
 * anything else is scanned for Mermaid fences as `extractMermaidBlocks` does.
 *
 * Text outside Mermaid blocks is never touched. A fenced block keeps its fence
 * lines and the fence's indentation prefix; one whose lines do not all carry
 * that prefix, an unclosed fence, and a block mixing CRLF and LF are left as
 * they are. A block's line endings are preserved. To learn which blocks were
 * left alone, and why, use {@link formatTextWithReport}.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation.
 * @returns The formatted text, unchanged if nothing needed formatting.
 * @public
 */
export function formatText(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): string {
  return formatTextWithReport(src, opts).text;
}

/**
 * {@link formatText}, also listing each Mermaid block it left unformatted
 * though it lays out that block's diagram type: its blocks do not balance, a
 * string is left open, its lines lack the fence's indentation, it mixes CRLF
 * and LF, its fence is never closed, or it turns formatting off with
 * {@link FMT_OFF_DIRECTIVE}. A block of a type the formatter does
 * not lay out is not listed: leaving it alone is by design, not a skip.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation.
 * @returns The formatted text, the skipped blocks in document order, and how
 * many Mermaid blocks were found and how many of them changed.
 * @public
 */
export function formatTextWithReport(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): FormatReport {
  const skipped: FormatSkip[] = [];
  const changes: FormatChange[] = [];
  if (opts?.path !== undefined && isDiagramFile(opts.path)) {
    const unchanged: FormatReport = {
      text: src,
      skipped,
      diagrams: 1,
      formatted: 0,
      changes,
    };
    const skip = (reason: FormatSkipReason): FormatReport => ({
      ...unchanged,
      skipped: [{ line: 1, reason }],
    });
    if (formattingDisabled(src.replace(/\r/g, ''))) return skip('disabled');
    const srcLines = src.split('\n');
    const eol = lineEnding(srcLines);
    if (eol === null) {
      return isFormattable(src.replace(/\r/g, ''))
        ? skip('mixed-line-endings')
        : unchanged;
    }
    const normalized = eol === '\r\n' ? src.replace(/\r\n/g, '\n') : src;
    // A loop, not /\n+$/: that regex is quadratic on a long run of newlines
    // followed by anything else (js/polynomial-redos).
    let end = normalized.length;
    while (end > 0 && normalized[end - 1] === '\n') end--;
    const trailing = end < normalized.length;
    const body = normalized.slice(0, end);
    const laid = layoutBody(body, opts);
    if ('skip' in laid) return skip(laid.skip);
    if (laid.text === body) return unchanged;
    const text = (laid.text + (trailing ? '\n' : '')).replace(/\n/g, eol);
    const run = changedRun(srcLines, text.split('\n'), 1, 1);
    return { ...unchanged, text, formatted: 1, changes: run ? [run] : changes };
  }

  const openRe = makeFenceOpenRe(opts?.fences ?? ALL_FENCE_MARKERS);
  if (!openRe) {
    return { text: src, skipped, diagrams: 0, formatted: 0, changes };
  }
  const lines = src.split('\n');
  const result: string[] = [];
  let diagrams = 0;
  let formatted = 0;
  let i = 0;
  while (i < lines.length) {
    const m = openRe.exec(lines[i]);
    if (!m) {
      // A fence of any other kind is copied through whole: a mermaid fence
      // quoted inside it is content, not a diagram to lay out.
      const next = Math.max(skipFencedBlock(lines, i), i + 1);
      result.push(...lines.slice(i, next));
      i = next;
      continue;
    }
    result.push(lines[i]);
    i++;
    diagrams++;
    const line = i; // the opening fence, 1-based
    const prefix = m[1];
    const closeRe = makeFenceCloseRe(prefix, m[2]);
    const start = i;
    while (i < lines.length && !closeRe.test(lines[i])) i++;
    const bodyLines = lines.slice(start, i);
    if (i >= lines.length) {
      // Unclosed: leave it for --fix, which knows how to close it.
      if (isFormattable(looseBody(bodyLines, prefix))) {
        skipped.push({ line, reason: 'unclosed-fence' });
      }
      result.push(...bodyLines);
      continue;
    }
    const fenced = formatFenced(bodyLines, prefix, opts);
    if ('skip' in fenced) {
      skipped.push({ line, reason: fenced.skip });
      result.push(...bodyLines);
    } else {
      if (fenced.lines !== bodyLines) formatted++;
      const run = changedRun(
        bodyLines,
        fenced.lines,
        start + 1,
        result.length + 1,
      );
      if (run) changes.push(run);
      result.push(...fenced.lines);
    }
    result.push(lines[i]); // the closing fence
    i++;
  }
  return { text: result.join('\n'), skipped, diagrams, formatted, changes };
}

/** `'\r\n'` or `'\n'` if every line ending in `lines` agrees, else `null`. */
function lineEnding(lines: string[]): '\r\n' | '\n' | null {
  // The last element follows the last newline (or is the whole text), so it
  // has no line ending of its own.
  const ended = lines.slice(0, -1);
  if (ended.length === 0) return '\n';
  const crlf = ended.filter((l) => l.endsWith('\r')).length;
  if (crlf === 0) return '\n';
  return crlf === ended.length ? '\r\n' : null;
}

/**
 * A fenced block's body as best it can be read when it cannot be formatted,
 * only to tell its diagram type: CRs dropped, and the fence's indentation
 * removed where a line has it.
 */
function looseBody(bodyLines: string[], prefix: string): string {
  return bodyLines
    .map((raw) => {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      return line.startsWith(prefix) ? line.slice(prefix.length) : line;
    })
    .join('\n');
}

function formatFenced(
  bodyLines: string[],
  prefix: string,
  opts?: FormatOptions,
): { lines: string[] } | { skip: FormatSkipReason } {
  const unchanged = { lines: bodyLines };
  const loose = looseBody(bodyLines, prefix);
  if (formattingDisabled(loose)) return { skip: 'disabled' };
  const decline = (reason: FormatSkipReason) =>
    isFormattable(loose) ? { skip: reason } : unchanged;
  const crCount = bodyLines.filter((l) => l.endsWith('\r')).length;
  if (crCount !== 0 && crCount !== bodyLines.length) {
    return decline('mixed-line-endings');
  }
  const cr = crCount === 0 ? '' : '\r';
  const stripped: string[] = [];
  for (const raw of bodyLines) {
    const line = cr ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) stripped.push(line.slice(prefix.length));
    else if (trimLine(line).length === 0) stripped.push('');
    else return decline('fence-indent');
  }
  const body = stripped.join('\n');
  const laid = layoutBody(body, opts);
  if ('skip' in laid) return laid;
  if (laid.text === body) return unchanged;
  return {
    lines: laid.text
      .split('\n')
      .map((l) => (l.length === 0 ? cr : `${prefix}${l}${cr}`)),
  };
}
