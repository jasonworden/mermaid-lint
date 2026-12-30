import { fixBlockPipeLabels } from './block-edges.js';
import { ruleDiagramType } from './diagram-types.js';
import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  isDiagramFile,
  makeFenceCloseRe,
  makeFenceOpenRe,
  skipFencedBlock,
} from './fences.js';
import { locateFrontmatter } from './header.js';
import { ID_CHARS } from './id-chars.js';
import { type ResolvedRules, RULE_DEFAULTS, type RuleId } from './rules.js';
import {
  EMBED_AFTER_SEMICOLON,
  EMBED_HOSTS,
  findEmbeddedDiagrams,
  foldedIds,
  MAX_EMBED_DEPTH,
} from './semantic/embedded.js';
import { type AccDescrState, scanAccDescr } from './semantic/helpers.js';
import {
  type StateNoteState,
  scanStateNote,
  stateSemicolon,
} from './state-semicolon.js';
import {
  buildSuppressionIndex,
  type Directive,
  parseFileDirectives,
  type SuppressionIndex,
} from './suppress.js';
import { detectDiagramType } from './type-detect.js';

/**
 * The diagram keyword a body opens with, as {@link detectDiagramType} reads
 * it. Typing off it rather than scanning for the header again is what keeps
 * `--fix` working on frontmatter-prefixed diagrams.
 */
function detectBlockType(body: string): string {
  return detectDiagramType(body);
}

/**
 * Apply a line-level rewrite across a diagram body, leaving alone the lines the
 * rewrites must not touch: `%%` comments and every line of a leading
 * frontmatter block.
 *
 * The frontmatter skip is what makes typing the block off its real header safe.
 * Both rewrites below are whole-body passes, and YAML values readily contain
 * arrow- and message-shaped text (`title: A -> B`) that they would happily
 * rewrite. Corrupting a user's YAML during `--fix` is strictly worse than
 * declining to fix at all.
 *
 * Rewrites map one line to one line, so this preserves the line count that
 * `fixBlockBody` guarantees to its callers.
 */
function rewriteDiagramLines(
  body: string,
  rewrite: (line: string) => string,
): string {
  const lines = body.split('\n');
  const frontmatter = locateFrontmatter(lines);
  const bodyStart = frontmatter ? frontmatter.end + 1 : 0;
  return lines
    .map((line, i) => {
      if (i < bodyStart) return line;
      if (line.trimStart().startsWith('%%')) return line;
      return rewrite(line);
    })
    .join('\n');
}

function normalizeFlowchartArrows(body: string): string {
  return rewriteDiagramLines(body, (line) => {
    // Split on quoted segments; only replace in unquoted parts
    const parts = line.split(/(["'][^"']*["'])/);
    return parts
      .map((part, i) => {
        if (i % 2 === 1) return part; // quoted — leave alone
        return part.replace(/(?<![=\-.])->(?![>-])/g, '-->');
      })
      .join('');
  });
}

// Matches sequence message lines missing a colon:
// indent, from-participant, arrow, to-participant (no spaces), space, message
// Participant names after the arrow have no spaces to avoid
// greedy matching bleeding into the message text.
//
// The activation-marker group is `(?:[+-]\s*)?`, not `(?:[+-]?\s*)?`: the `+`/`-`
// is required inside it so the group can never match bare whitespace already
// consumed by the preceding `\s*`. Allowing both to match the same space run made
// the target fail with quadratic backtracking on arrows followed by long
// space runs (js/polynomial-redos).
//
// The names are word characters in any script (`ID_CHARS`), so `甲->>乙 你好`
// gets its colon as `A->>B hello` does. The message holds no `:`: a line that
// has one is whole already, its target a name with a blank in it
// (`A->>B C: hi` is a message to `B C`), and a colon there would cut the name.
//
// A fullwidth colon (`：`, U+FF1A) is in `ID_CHARS`, and where the message
// has no ASCII colon it is the colon the author typed: `甲->>乙：你好` gets
// `: ` in its place, never a second colon after it (mermaid would then draw
// a participant called `乙：你好`). So the target stops at one.
//
// @internal — not part of the published API.
const SEQ_MESSAGE_HEAD = String.raw`^(\s*)([${ID_CHARS}][${ID_CHARS} ]*)((?:-{1,2}>>?|-{1,2}x)\s*(?:[+-]\s*)?)`;
const SEQ_MISSING_COLON_RE = new RegExp(
  String.raw`${SEQ_MESSAGE_HEAD}((?:(?!\uFF1A)[${ID_CHARS}])+)\s+([^:\s][^:]*)$`,
);
// [4]=the target, which may hold blanks as before an ASCII colon (and end
// in them: the caller trims it), [5]=the message. The target runs straight
// to the `：` with nothing optional between, so a long run of blanks is read
// once (js/polynomial-redos).
const SEQ_FULLWIDTH_COLON_RE = new RegExp(
  String.raw`${SEQ_MESSAGE_HEAD}([^:\uFF1A\s][^:\uFF1A]*)\uFF1A\s*([^:\s][^:]*)$`,
);

/**
 * A sequence statement that is not a message, by its keyword. Its text may
 * name an arrow (`title Login A->B explained`, `loop retry A->B until ok`)
 * and is whole without a colon. mermaid's lexer takes these keywords in any
 * case; a name that only starts like one (`Andrew`) is a participant.
 */
const SEQ_STATEMENT_RE =
  /^\s*(?:participant|actor|create|destroy|box|end|loop|rect|opt|alt|else|par|par_over|and|critical|option|break|note|activate|deactivate|title|accTitle|accDescr|autonumber|links?|properties|details)(?=\s|$)/i;

function fixSequenceColons(body: string): string {
  return rewriteDiagramLines(body, (line) => {
    if (SEQ_STATEMENT_RE.test(line)) return line;
    const m =
      (line.includes('\uFF1A') ? SEQ_FULLWIDTH_COLON_RE.exec(line) : null) ??
      SEQ_MISSING_COLON_RE.exec(line);
    if (!m) return line;
    // m[1]=indent, m[2]=from, m[3]=arrow, m[4]=to, m[5]=message
    return `${m[1]}${m[2]}${m[3]}${m[4].trimEnd()}: ${m[5]}`;
  });
}

/**
 * A note's text run straight on from `note left of A:`. mermaid reads the
 * character after the `:` as part of the note's header and drops it, so the
 * note `note left of A:hi` reads "i"; a blank after the `:` keeps it. An id
 * in quotes is left alone (mermaid 12 rejected it; 13.0.0 accepts it, and
 * what it draws for one has not been probed), and so is a text with a
 * `:` of its own (`note right of A:12:30`), which mermaid rejects with or
 * without the blank, so the syntax error covers it. Captures [1]=everything
 * through the `:`, [2]=the text, [3]=a CRLF line's `\r`.
 *
 * @internal — shared with the `state-truncated-text` rule, so the rule's
 * report and this fix agree on which lines they mean.
 */
export const STATE_NOTE_TIGHT_COLON_RE =
  /^(\s*note\s+(?:left|right)\s+of\s+[^\s:"]+:)([^\s:][^:]*?)(\r?)$/;

/**
 * A gantt `excludes` line. mermaid lower-cases its list, splits it on blanks
 * and commas, and stops at a `%%` comment. Captures [1]=the keyword and its
 * blanks, [2]=the list, [3]=the rest (a comment, a CRLF line's `\r`).
 *
 * @internal — shared with the `gantt-ignored-exclude` rule.
 */
export const GANTT_EXCLUDES_RE =
  /^(\s*excludes[ \t]+(?![ \t]))((?:(?!%%).)*)((?:%%.*)?\r?)$/i;

const WEEKDAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** The words of an `excludes` list that mermaid acts on. */
export const GANTT_EXCLUDE_WORDS: ReadonlySet<string> = new Set([
  'weekends',
  ...WEEKDAY_NAMES,
]);

/**
 * The words mermaid ignores in an `excludes` list that can mean one thing
 * only: `weekend`, a day's usual abbreviation, or a day name in the plural.
 *
 * @internal — shared with the `gantt-ignored-exclude` rule.
 */
export const GANTT_EXCLUDE_FIXES: ReadonlyMap<string, string> = new Map([
  ['weekend', 'weekends'],
  ['mon', 'monday'],
  ['tue', 'tuesday'],
  ['tues', 'tuesday'],
  ['wed', 'wednesday'],
  ['weds', 'wednesday'],
  ['thu', 'thursday'],
  ['thur', 'thursday'],
  ['thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
  ['sun', 'sunday'],
  ...WEEKDAY_NAMES.map((d): [string, string] => [`${d}s`, d]),
]);

function fixGanttExcludes(line: string): string {
  const m = GANTT_EXCLUDES_RE.exec(line);
  if (m === null) return line;
  const list = m[2].replace(
    /[^\s,]+/g,
    (word) => GANTT_EXCLUDE_FIXES.get(word.toLowerCase()) ?? word,
  );
  return `${m[1]}${list}${m[3]}`;
}

/** One word mermaid reads in one case only, written in another. */
export interface CaseSlip {
  /** The word as written. */
  from: string;
  /** The word as mermaid reads it. */
  to: string;
  /** What mermaid does with the line when it misses the word. */
  effect: string;
}

const C4_NAMES = new Map(
  [
    'label',
    'descr',
    'techn',
    'type',
    'sprite',
    'tags',
    'link',
    'bgColor',
    'fontColor',
    'borderColor',
    'shadowing',
    'shape',
    'legendText',
    'legendSprite',
    'textColor',
    'lineColor',
    'offsetX',
    'offsetY',
    'alias',
    'parentBoundary',
    'typeC4Shape',
    'nodeType',
    'from',
    'to',
    'wrap',
  ].map((n) => [n.toLowerCase(), n]),
);
const VENN_STYLE_KEYS = new Set([
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'color',
]);
const C4_TYPES = new Set([
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
]);
const DIRECTIVE_KEY_RE = /^(\s*%%\{\s*)(init|initialize)(?=\s*:)/i;
const XYCHART_ORIENTATION_RE = /^(\s*xychart(?:-beta)?[ \t]+)(horizontal)\b/i;

/**
 * Rewrite the parts of a line outside double quotes, where a word mermaid
 * reads is never part of a label.
 */
function outsideQuotes(
  line: string,
  rewrite: (part: string) => string,
): string {
  return line
    .split(/("[^"]*")/)
    .map((part, i) => (i % 2 === 1 ? part : rewrite(part)))
    .join('');
}

/**
 * The words on a line that mermaid reads in one case only and
 * ignore, without a word, in any other: a `%%{init: ...}%%` directive's key,
 * xychart's `horizontal`, a C4 `$name=` argument and a venn style key. The
 * line with each one rewritten is `fixed`.
 *
 * @internal — shared with the `keyword-case-ignored` rule, so the rule's
 * report and `--fix` agree on which words they mean.
 */
export function caseSlips(
  line: string,
  type: string,
): { slips: CaseSlip[]; fixed: string } {
  const slips: CaseSlip[] = [];
  const take = (from: string, to: string, effect: string): string => {
    if (from !== to) slips.push({ from, to, effect });
    return to;
  };
  let fixed = line.replace(
    DIRECTIVE_KEY_RE,
    (_, lead: string, key: string) =>
      lead + take(key, key.toLowerCase(), ' and the whole directive with it'),
  );
  if (fixed.trimStart().startsWith('%%')) return { slips, fixed };
  if (type === 'xychart' || type === 'xychart-beta') {
    fixed = fixed.replace(
      XYCHART_ORIENTATION_RE,
      (_, lead: string, word: string) =>
        lead + take(word, 'horizontal', ', and draws the chart vertical'),
    );
  } else if (C4_TYPES.has(type)) {
    fixed = outsideQuotes(fixed, (part) =>
      part.replace(
        /\$([A-Za-z][A-Za-z0-9]*)(?![A-Za-z0-9])(?=\s*=)/g,
        (whole, name: string) => {
          const to = C4_NAMES.get(name.toLowerCase());
          return to === undefined
            ? whole
            : `$${take(name, to, `, so it does not set \`${to}\``)}`;
        },
      ),
    );
  } else if (type === 'venn-beta' && /^\s*style\s/i.test(fixed)) {
    fixed = outsideQuotes(fixed, (part) =>
      part.replace(
        /(?<![\w-])([A-Za-z][\w-]*)(?![\w-])(?=\s*:)/g,
        (key: string) =>
          VENN_STYLE_KEYS.has(key.toLowerCase())
            ? take(key, key.toLowerCase(), ', so it does not draw that style')
            : key,
      ),
    );
  }
  return { slips, fixed };
}

/**
 * A sequence `link` statement, as mermaid 13.0.0's sequence lexer reads
 * one: the keyword, in any case, then blanks and
 * a character outside `[^/\\+()<>:\n,;\s-]` (its lookahead for the menu
 * keywords). Anything else after `link` makes it an actor's name, so
 * `link ->> B: text` is a message from a participant named `link`. The first
 * character of the actor is not a blank, so the blanks after the keyword have
 * one reading. Captures [1]=everything through the `:` and its blanks,
 * [2]=the text, [3]=a CRLF line's `\r`.
 */
const SEQUENCE_LINK_RE =
  /^(\s*link[ \t]+[^\s/\\+()<>:,;-][^:\r]*:[ \t]*(?![ \t]))([^\r]*)(\r?)$/i;

/** An address mermaid can open: a scheme (`https:`, `mailto:`) or a path. */
const ADDRESS_RE = /^(?:[a-z][a-z0-9+.-]*:|\/)/i;

/** A `link` whose label mermaid cuts, and the line written as meant. */
export interface LinkSlip {
  /**
   * `no-at`: no `@` at all; `cut`: no blank before the `@`; `no-label`:
   * nothing before the `@`.
   */
  kind: 'no-at' | 'cut' | 'no-label';
  /** The text after the `:`, trailing blanks off. */
  text: string;
  /** The menu label mermaid draws. */
  drawn: string;
  /** The label as written, where it can be told from the address. */
  label?: string;
  /** The line with the `@` (or its blank) put in, where that is clear. */
  fixed?: string;
}

/**
 * mermaid splits a sequence `link` at its first `@`: the label is
 * the text up to the character before it, so `Docs@url` draws "Doc", and
 * with no `@` the label is the text minus its last two characters and the
 * address the whole text; with the `@` first, the label is the text minus
 * its last character. A fix is offered only where the address is plain:
 * the last word, after a blank, or the text after the `@`, starts with a
 * scheme or a `/`.
 *
 * @internal — shared with the `sequence-link-label-cut` rule.
 */
export function sequenceLinkSlip(line: string): LinkSlip | null {
  const m = SEQUENCE_LINK_RE.exec(line);
  if (m === null) return null;
  const text = m[2].trimEnd();
  const tail = m[2].slice(text.length) + m[3];
  if (text === '') return null;
  const at = text.indexOf('@');
  if (at === -1) {
    const blank = Math.max(text.lastIndexOf(' '), text.lastIndexOf('\t'));
    const label = blank === -1 ? '' : text.slice(0, blank).trimEnd();
    const address = blank === -1 ? text : text.slice(blank + 1);
    const plain = label !== '' && ADDRESS_RE.test(address);
    return {
      kind: 'no-at',
      text,
      drawn: text.slice(0, -2),
      ...(plain ? { label, fixed: `${m[1]}${label} @ ${address}${tail}` } : {}),
    };
  }
  // Nothing before the `@`: mermaid cuts the text's last character for the
  // label (`@ https://x.io` draws "@ https://x.i"). No fix: there is no label
  // to keep.
  if (at === 0)
    return { kind: 'no-label', text, drawn: text.slice(0, -1).trim() };
  if (/\s/.test(text[at - 1])) return null;
  const label = text.slice(0, at).trim();
  const plain = ADDRESS_RE.test(text.slice(at + 1).trimStart());
  return {
    kind: 'cut',
    text,
    drawn: text.slice(0, at - 1).trim(),
    label,
    ...(plain
      ? { fixed: `${m[1]}${text.slice(0, at)} ${text.slice(at)}${tail}` }
      : {}),
  };
}

function fixSequenceLink(line: string): string {
  return sequenceLinkSlip(line)?.fixed ?? line;
}

function fixStateNoteColon(line: string): string {
  return line.replace(STATE_NOTE_TIGHT_COLON_RE, '$1 $2$3');
}

function fixStateSemicolon(line: string): string {
  const slip = stateSemicolon(line);
  return slip?.kind === 'text' ? (slip.fixed ?? line) : line;
}

/**
 * A correction a semantic rule names. Unlike the syntax fixes above it fixes
 * a diagram mermaid draws, so it is applied only where its rule would report
 * the line: the rule is on, at a severity the caller reports, and no
 * directive suppresses it there.
 */
interface RuleFix {
  rule: RuleId;
  /** Whether the rule checks a diagram of this type. */
  appliesTo(type: string): boolean;
  /** The line with the defect corrected, or the line as it was. */
  fixLine(line: string, type: string): string;
  /** Whether it reads `%%` lines too (a `%%{init}%%` directive's key). */
  readsComments?: boolean;
  /** Whether it leaves the text of an `accDescr { … }` block alone. */
  skipsDescription?: boolean;
  /** Whether it leaves the text of a state's `note … end note` alone. */
  skipsStateNote?: boolean;
}

/**
 * Each rule-backed fix, with the very recognizer its rule reports with
 * (`readBlockLine`, `sequenceLinkSlip`, `STATE_NOTE_TIGHT_COLON_RE`,
 * `stateSemicolon`, `GANTT_EXCLUDES_RE`, `caseSlips`), so a fix never touches
 * a line its rule does not report.
 */
const RULE_FIXES: readonly RuleFix[] = [
  {
    rule: 'block-stray-node',
    appliesTo: (type) => type === 'block' || type === 'block-beta',
    fixLine: fixBlockPipeLabels,
    skipsDescription: true,
  },
  {
    rule: 'sequence-link-label-cut',
    appliesTo: (type) => type === 'sequenceDiagram',
    fixLine: fixSequenceLink,
  },
  {
    rule: 'state-truncated-text',
    appliesTo: (type) => type === 'stateDiagram' || type === 'stateDiagram-v2',
    fixLine: fixStateNoteColon,
  },
  {
    rule: 'state-semicolon',
    appliesTo: (type) => type === 'stateDiagram' || type === 'stateDiagram-v2',
    fixLine: fixStateSemicolon,
    skipsDescription: true,
    skipsStateNote: true,
  },
  {
    rule: 'gantt-ignored-exclude',
    appliesTo: (type) => type === 'gantt',
    fixLine: fixGanttExcludes,
  },
  {
    rule: 'keyword-case-ignored',
    appliesTo: () => true,
    fixLine: (line, type) => caseSlips(line, type).fixed,
    readsComments: true,
  },
];

/**
 * The semantic rules whose findings `--fix` corrects (where the rule would
 * report them; see {@link BlockFixOptions}).
 *
 * @public
 */
export const FIXABLE_RULE_IDS: readonly RuleId[] = RULE_FIXES.map(
  (f) => f.rule,
);

/**
 * Options for {@link fixBlockBody}, and the rule-backed part of
 * {@link FixOptions}: which rules' fixes apply. Leave them out and the fixes
 * follow the default rule set, with the directives in the body honored.
 *
 * @public
 */
export interface BlockFixOptions {
  /**
   * Resolved per-rule severities, as the linter has them (`resolveRules`).
   * A rule-backed fix applies only where its rule is not `off` here.
   * Defaults to the default rule set.
   */
  rules?: ResolvedRules;
  /**
   * Apply a rule-backed fix only for a rule at `error`, for a host that
   * reports warnings only when asked (remark's and textlint's `strict:
   * false`). Default false.
   */
  errorsOnly?: boolean;
  /**
   * The document's file-scope directives (`parseFileDirectives`), which
   * suppress a rule, and so its fix, as they do its finding.
   */
  fileDirectives?: readonly Directive[];
  /**
   * Apply the syntax fixes (arrows, missing colons), which need no rule.
   * Default true; false leaves only the rule-backed fixes, for a host that
   * attaches each to its own rule's finding.
   */
  syntax?: boolean;
}

/** {@link BlockFixOptions} with every default filled in. */
interface FixContext {
  rules: ResolvedRules;
  errorsOnly: boolean;
  fileDirectives: readonly Directive[];
  syntax: boolean;
}

function fixContext(opts: BlockFixOptions | undefined): FixContext {
  return {
    rules: opts?.rules ?? RULE_DEFAULTS,
    errorsOnly: opts?.errorsOnly ?? false,
    fileDirectives: opts?.fileDirectives ?? [],
    syntax: opts?.syntax ?? true,
  };
}

/** Whether `rule` reports at all for a caller with these options. */
function ruleReports(ctx: FixContext, rule: RuleId): boolean {
  const severity = ctx.rules[rule];
  return severity !== 'off' && (!ctx.errorsOnly || severity === 'error');
}

/** Whether a directive suppresses `rule` on a 1-indexed host body line. */
type IsSuppressed = (rule: RuleId, line: number) => boolean;

/**
 * Apply each rule-backed fix whose rule reports, on the lines it would
 * report: every line but a leading frontmatter block (and `%%` lines, for a
 * fix that does not read them), where no directive suppresses the rule.
 * `type` is the type as the rules key on it (`ruleDiagramType`).
 */
function applyRuleFixes(
  lines: readonly string[],
  type: string,
  ctx: FixContext,
  suppressed: IsSuppressed,
): string[] {
  const fixes = RULE_FIXES.filter(
    (f) => f.appliesTo(type) && ruleReports(ctx, f.rule),
  );
  if (fixes.length === 0) return [...lines];
  const body = [...lines];
  const frontmatter = locateFrontmatter([...lines]);
  const bodyStart = frontmatter ? frontmatter.end + 1 : 0;
  const acc: AccDescrState = { open: false };
  const note: StateNoteState = { open: false };
  const readsNotes = fixes.some((f) => f.skipsStateNote);
  return lines.map((line, i) => {
    if (i < bodyStart) return line;
    const description = scanAccDescr(acc, body, i, false) !== null;
    const comment = line.trimStart().startsWith('%%');
    const inNote =
      readsNotes && !description && !comment && scanStateNote(note, line);
    let out = line;
    for (const fix of fixes) {
      if (comment && !fix.readsComments) continue;
      if (description && fix.skipsDescription) continue;
      if (inNote && fix.skipsStateNote) continue;
      const next = fix.fixLine(out, type);
      if (next !== out && !suppressed(fix.rule, i + 1)) out = next;
    }
    return out;
  });
}

function fixBody(body: string, type: string, ctx: FixContext): string {
  const lines = body.split('\n');
  // Built only when a fix would change a line, over the whole body as the
  // linter builds it, so a directive inside an embedded diagram counts too.
  let index: SuppressionIndex | undefined;
  const suppressed: IsSuppressed = (rule, line) => {
    index ??= buildSuppressionIndex(lines, ctx.fileDirectives);
    return index.isSuppressed(rule, line);
  };
  return fixLines(lines, type, ctx, 0, suppressed).join('\n');
}

/**
 * The fixes for one diagram's lines, of type `type` as written. A
 * flowchart or state diagram may embed whole diagrams (see
 * `semantic/embedded.ts`), read as the semantic pass reads them: the host's
 * fixes never touch a block's lines, and each inner diagram gets its own
 * type's fixes, at the host's lines and indentation. A folded block, or one
 * nested deeper than mermaid allows, is left as it is, as its rules never
 * read it.
 */
function fixLines(
  lines: readonly string[],
  type: string,
  ctx: FixContext,
  depth: number,
  suppressed: IsSuppressed,
): string[] {
  // The rules key on one spelling per type (`venn` is `venn-beta`), so the
  // fixes that share their recognizers do too.
  const ruleType = ruleDiagramType(type);
  const embeds = EMBED_HOSTS.has(ruleType)
    ? findEmbeddedDiagrams([...lines], EMBED_AFTER_SEMICOLON.has(ruleType))
    : [];
  // The host's own lines, each block's (opener to close) blanked.
  const own = [...lines];
  for (const e of embeds) {
    for (let n = e.opener - 1; n < e.close; n++) own[n] = '';
  }
  let body = own.join('\n');
  if (ctx.syntax && (type === 'flowchart' || type === 'graph')) {
    body = normalizeFlowchartArrows(body);
  }
  if (ctx.syntax && type === 'sequenceDiagram') {
    body = fixSequenceColons(body);
  }
  const fixed = applyRuleFixes(body.split('\n'), ruleType, ctx, suppressed);
  if (embeds.length === 0) return fixed;

  const out = [...lines];
  const inBlock = new Set<number>();
  for (const e of embeds) {
    for (let n = e.opener - 1; n < e.close; n++) inBlock.add(n);
  }
  for (let n = 0; n < out.length; n++) if (!inBlock.has(n)) out[n] = fixed[n];
  if (depth >= MAX_EMBED_DEPTH) return out;

  // As the host reads its lines: each block replaced by its node.
  const hostView = [...own];
  for (const e of embeds) hostView[e.opener - 1] = e.hostLine;
  const folded = foldedIds(hostView);
  for (const e of embeds) {
    if (folded.has(e.nodeId)) continue;
    const inner = e.body.split('\n');
    const innerFixed = fixLines(
      inner,
      detectBlockType(e.body),
      ctx,
      depth + 1,
      (rule, line) => suppressed(rule, line + e.opener),
    );
    innerFixed.forEach((line, k) => {
      if (line === inner[k]) return;
      // The inner body is the block's lines with their common indentation
      // removed: put it back. A changed line was not blank, so it is the
      // host's line with that indentation cut off.
      const written = lines[e.opener + k];
      out[e.opener + k] =
        written.slice(0, written.length - inner[k].length) + line;
    });
  }
  return out;
}

function fixMarkdown(
  src: string,
  fences: readonly FenceMarker[],
  ctx: FixContext,
): string {
  const openRe = makeFenceOpenRe(fences);
  const lines = src.split('\n');
  const result: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const m = openRe?.exec(lines[i]);
    if (!m) {
      // A fence of any other kind is copied through whole: a mermaid fence
      // quoted inside it is content, not a diagram to fix.
      const next = Math.max(skipFencedBlock(lines, i), i + 1);
      result.push(...lines.slice(i, next));
      i = next;
      continue;
    }

    const indent = m[1];
    const marker = m[2];
    const opener = lines[i];
    result.push(opener);
    i++;

    const bodyLines: string[] = [];
    const closeRe = makeFenceCloseRe(indent, marker);
    let closed = false;

    while (i < lines.length) {
      if (closeRe.test(lines[i])) {
        closed = true;
        break;
      }
      bodyLines.push(lines[i]);
      i++;
    }

    const body = bodyLines.join('\n');
    const type = detectBlockType(body);
    const fixedBody = fixBody(body, type, ctx);
    const fixedLines = fixedBody.split('\n');

    if (closed) {
      result.push(...fixedLines);
      result.push(lines[i]); // the closing ```
      i++;
    } else {
      // Unclosed fence — insert closing before any trailing ''
      // (trailing '' represents the newline at end of source)
      const trailingEmpty =
        fixedLines.length > 0 && fixedLines[fixedLines.length - 1] === ''
          ? fixedLines.pop()
          : undefined;
      result.push(...fixedLines);
      result.push(`${indent}${marker}`);
      if (trailingEmpty !== undefined) {
        result.push(trailingEmpty);
      }
    }
  }

  return result.join('\n');
}

function fixMmd(src: string, ctx: FixContext): string {
  const type = detectBlockType(src);
  return fixBody(src, type, ctx);
}

/**
 * Apply the mechanical in-diagram fixes to a single Mermaid diagram body and
 * return the corrected body. This is the per-block primitive behind {@link
 * fixText}, exposed for host integrations (markdownlint, …) that already hold a
 * diagram body extracted from their own AST and need to feed a corrected body
 * back into the host's autofix machinery.
 *
 * It applies only body-local rewrites, re-running until the output
 * stabilizes (max 10 passes). The syntax fixes — normalizing flowchart arrows
 * (`->` to `-->`) and inserting missing sequence-message colons — always
 * apply (unless `opts.syntax` is false). The rule-backed fixes — a blank
 * after a state note's `:`, a `;` in a state diagram's text written `#59;`,
 * a gantt `excludes` word mermaid ignores that can mean one day only, a word
 * mermaid reads in one case only, a sequence `link`'s missing `@`
 * ({@link FIXABLE_RULE_IDS}) — apply only where their
 * rule would report the line: the rule is not `off` in `opts.rules` (the
 * default rule set when omitted), and no directive
 * suppresses it there. `%%` comments and a leading YAML frontmatter block are
 * left byte-identical (a `%%{init}%%` directive's key aside). Unlike {@link
 * fixText} it does no fence-level work (closing unclosed fences is a
 * document-structure concern, not a diagram-body one), so it never changes
 * the number of lines: the returned body has exactly as many lines as the
 * input, which lets callers map each changed line back to a host edit
 * one-to-one.
 *
 * @param body - Raw diagram source (no surrounding fences).
 * @param opts - Which rule-backed fixes apply (see {@link BlockFixOptions}).
 * @returns The fixed body, unchanged if nothing matched.
 * @public
 */
export function fixBlockBody(body: string, opts?: BlockFixOptions): string {
  const ctx = fixContext(opts);
  const MAX_PASSES = 10;
  let current = body;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = fixMmd(current, ctx);
    if (next === current) break;
    current = next;
  }
  return current;
}

function applyOnce(
  src: string,
  isMmd: boolean,
  fences: readonly FenceMarker[],
  ctx: FixContext,
): string {
  return isMmd ? fixMmd(src, ctx) : fixMarkdown(src, fences, ctx);
}

/**
 * Options for {@link fixText}: where the diagrams are, and which rule-backed
 * fixes apply (see {@link BlockFixOptions}; a Markdown document's file-scope
 * directives are read from it).
 *
 * @public
 */
export interface FixOptions
  extends Pick<BlockFixOptions, 'rules' | 'errorsOnly'> {
  /** Source path; a `.mmd` extension fixes the whole file as one diagram. */
  path?: string;
  /**
   * Which code-fence markers to recognize, matching `extractMermaidBlocks`.
   * Defaults to both `'backtick'` and `'tilde'` (CommonMark).
   */
  fences?: readonly FenceMarker[];
}

/**
 * Auto-fix common Mermaid mistakes in a document, returning the corrected text.
 * Applies safe rewrites inside Mermaid blocks only — normalizing flowchart
 * arrows (`->` to `-->`), inserting missing sequence-message colons, and closing
 * unclosed fences, always; and each rule-backed fix of {@link fixBlockBody}
 * where its rule would report, per `opts.rules` and the document's
 * suppression directives — re-running until the output stabilizes (max 10
 * passes). `%%` comments and a leading YAML frontmatter block are left
 * byte-identical.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence and rule options (see {@link FixOptions}).
 * @returns The fixed text, unchanged if nothing matched.
 * @public
 */
export function fixText(src: string, opts?: FixOptions): string {
  const isMmd = opts?.path !== undefined && isDiagramFile(opts.path);
  const fences = opts?.fences ?? ALL_FENCE_MARKERS;
  const ctx = fixContext({
    ...opts,
    // As `extractMermaidBlocks` reads them: a `.mmd` file has none.
    fileDirectives: isMmd
      ? []
      : parseFileDirectives(src.replace(/\r\n/g, '\n')),
  });
  const MAX_PASSES = 10;
  let current = src;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = applyOnce(current, isMmd, fences, ctx);
    if (next === current) break;
    current = next;
  }
  return current;
}
