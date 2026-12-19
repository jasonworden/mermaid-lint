import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  makeFenceCloseRe,
  makeFenceOpenRe,
  skipFencedBlock,
} from './fences.js';
import { locateFrontmatter } from './header.js';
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
// the target `\w+` fail with quadratic backtracking on arrows followed by long
// space runs (js/polynomial-redos).
//
// `explain/rules.ts` reuses this as the confirm gate for its
// `sequence-missing-colon` rule, and rebuilds its suggestion from the same
// captures. One regex means the explanation and the autofix can never disagree
// about which lines are "a sequence message missing its colon" — a second copy
// would let `--fix` decline a line the message promised was fixable.
//
// @internal — not part of the published API; exported only for that reuse.
export const SEQ_MISSING_COLON_RE =
  /^(\s*)([\w][\w ]*)((?:-->>|-->|->>|->|-x|--x)\s*(?:[+-]\s*)?)(\w+)\s+([^:\s].*)$/;

function fixSequenceColons(body: string): string {
  return rewriteDiagramLines(body, (line) => {
    const m = SEQ_MISSING_COLON_RE.exec(line);
    if (!m) return line;
    // m[1]=indent, m[2]=from, m[3]=arrow, m[4]=to, m[5]=message
    return `${m[1]}${m[2]}${m[3]}${m[4]}: ${m[5]}`;
  });
}

/**
 * A note's text run straight on from `note left of A:`. mermaid reads the
 * character after the `:` as part of the note's header and drops it, so the
 * note `note left of A:hi` reads "i"; a blank after the `:` keeps it. An id
 * in quotes is left alone (mermaid 12 rejects it). Captures [1]=everything
 * through the `:`, [2]=the text, [3]=a CRLF line's `\r`.
 *
 * @internal — shared with the `state-truncated-text` rule, so the rule's
 * report and this fix agree on which lines they mean.
 */
export const STATE_NOTE_TIGHT_COLON_RE =
  /^(\s*note\s+(?:left|right)\s+of\s+[^\s:"]+:)(\S.*?)(\r?)$/;

/**
 * A gantt `excludes` line. mermaid lower-cases its list, splits it on blanks
 * and commas, and stops at a `%%` comment. Captures [1]=the keyword and its
 * blanks, [2]=the list, [3]=the rest (a comment, a CRLF line's `\r`).
 *
 * @internal — shared with the `gantt-ignored-exclude` rule.
 */
export const GANTT_EXCLUDES_RE = /^(\s*excludes[ \t]+)(.*?)((?:%%.*)?\r?)$/i;

const WEEKDAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** The words of an `excludes` list that mermaid 12 and 13 act on. */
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
 * The words on a line that mermaid 12 and 13 read in one case only and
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
 * {@link caseSlips} over a body: every line but a leading frontmatter block,
 * `%%{...}%%` directives included (which {@link rewriteDiagramLines} skips).
 */
function fixCaseSlips(body: string, type: string): string {
  const lines = body.split('\n');
  const frontmatter = locateFrontmatter(lines);
  const bodyStart = frontmatter ? frontmatter.end + 1 : 0;
  return lines
    .map((line, i) => (i < bodyStart ? line : caseSlips(line, type).fixed))
    .join('\n');
}

/**
 * A sequence `link` line. The first character of the actor is not a blank,
 * so the blanks after the keyword have one reading. Captures [1]=everything
 * through the `:` and its blanks, [2]=the text, [3]=a CRLF line's `\r`.
 */
const SEQUENCE_LINK_RE = /^(\s*link[ \t]+[^:\s][^:\r]*:[ \t]*)([^\r]*)(\r?)$/i;

/** An address mermaid can open: a scheme (`https:`, `mailto:`) or a path. */
const ADDRESS_RE = /^(?:[a-z][a-z0-9+.-]*:|\/)/i;

/** A `link` whose label mermaid cuts, and the line written as meant. */
export interface LinkSlip {
  /** `no-at`: no `@` at all; `cut`: no blank before the `@`. */
  kind: 'no-at' | 'cut';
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
 * mermaid 12 and 13 split a sequence `link` at its first `@`: the label is
 * the text up to the character before it, so `Docs@url` draws "Doc", and
 * with no `@` the label is the text minus its last two characters and the
 * address the whole text. A fix is offered only where the address is plain:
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
  if (at === 0 || /\s/.test(text[at - 1])) return null;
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

/** A quadrant `classDef name` head, before its styles. */
const QUADRANT_CLASSDEF_HEAD_RE = /^\s*classDef[ \t]+[\w-]+[ \t]+/;
/** A quadrant point, `label: [x, y]`, through its `]`. */
const QUADRANT_POINT_HEAD_RE = /^[^\r[\]]*:[ \t]*\[[^\]\r]*\]/;
/** One style, `color: f00`, whose colour is hex digits with no `#`. */
const QUADRANT_BARE_HEX_RE =
  /^([ \t]*(color|stroke-color)[ \t]*:[ \t]*)([\dA-Fa-f]{6}|[\dA-Fa-f]{3})([ \t]*\r?)$/;

/**
 * The styles of a quadrant point or `classDef` line whose colour is hex with
 * no `#` (`color: f00`), as the style text, and the line with the `#` added.
 * mermaid 12 writes such a colour into the SVG as is (`fill="f00"`), which
 * no browser reads as a colour; mermaid 13 adds the `#` itself.
 *
 * @internal — shared with the `quadrant-color-without-hash` rule, so the
 * rule's report and this fix agree on which styles they mean.
 */
export function quadrantBareHexColors(line: string): {
  styles: string[];
  fixed: string;
} {
  const head =
    QUADRANT_CLASSDEF_HEAD_RE.exec(line) ?? QUADRANT_POINT_HEAD_RE.exec(line);
  if (head === null || line.trimStart().startsWith('%%')) {
    return { styles: [], fixed: line };
  }
  const styles: string[] = [];
  const parts = line.slice(head[0].length).split(',');
  const fixedParts = parts.map((part) => {
    const m = QUADRANT_BARE_HEX_RE.exec(part);
    if (m === null) return part;
    styles.push(`${m[2]}: ${m[3]}`);
    return `${m[1]}#${m[3]}${m[4]}`;
  });
  return { styles, fixed: head[0] + fixedParts.join(',') };
}

function fixQuadrantColor(line: string): string {
  return quadrantBareHexColors(line).fixed;
}

/** Line fixes for the diagnostics semantic rules raise, by diagram keyword. */
const RULE_LINE_FIXES: Record<string, ((line: string) => string)[]> = {
  quadrantChart: [fixQuadrantColor],
  sequenceDiagram: [fixSequenceLink],
  stateDiagram: [fixStateNoteColon],
  'stateDiagram-v2': [fixStateNoteColon],
  gantt: [fixGanttExcludes],
};

function fixStateNoteColon(line: string): string {
  return line.replace(STATE_NOTE_TIGHT_COLON_RE, '$1 $2$3');
}

function fixBody(body: string, type: string): string {
  let out = body;
  if (type === 'flowchart' || type === 'graph') {
    out = normalizeFlowchartArrows(out);
  }
  if (type === 'sequenceDiagram') {
    out = fixSequenceColons(out);
  }
  const fixes = Object.hasOwn(RULE_LINE_FIXES, type)
    ? RULE_LINE_FIXES[type]
    : [];
  for (const fix of fixes) out = rewriteDiagramLines(out, fix);
  return fixCaseSlips(out, type);
}

function fixMarkdown(src: string, fences: readonly FenceMarker[]): string {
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
    const fixedBody = fixBody(body, type);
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

function fixMmd(src: string): string {
  const type = detectBlockType(src);
  return fixBody(src, type);
}

/**
 * Apply the mechanical in-diagram fixes to a single Mermaid diagram body and
 * return the corrected body. This is the per-block primitive behind {@link
 * fixText}, exposed for host integrations (markdownlint, …) that already hold a
 * diagram body extracted from their own AST and need to feed a corrected body
 * back into the host's autofix machinery.
 *
 * It applies only the body-local rewrites — normalizing flowchart arrows (`->`
 * to `-->`), inserting missing sequence-message colons, and the one-token
 * corrections some semantic rules name (a blank after a state note's `:`, a
 * gantt `excludes` word mermaid ignores that can mean one day only, a word
 * mermaid reads in one case only, a sequence `link`'s missing `@`) —
 * re-running until the output stabilizes (max 10 passes). `%%` comments and a leading YAML
 * frontmatter block are left byte-identical. Unlike {@link fixText} it does no
 * fence-level work (closing unclosed fences is a document-structure concern, not
 * a diagram-body one), so it never changes the number of lines: the returned
 * body has exactly as many lines as the input, which lets callers map each
 * changed line back to a host edit one-to-one.
 *
 * @param body - Raw diagram source (no surrounding fences).
 * @returns The fixed body, unchanged if nothing matched.
 * @public
 */
export function fixBlockBody(body: string): string {
  const MAX_PASSES = 10;
  let current = body;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = fixMmd(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

function applyOnce(
  src: string,
  isMmd: boolean,
  fences: readonly FenceMarker[],
): string {
  return isMmd ? fixMmd(src) : fixMarkdown(src, fences);
}

/**
 * Options for {@link fixText}.
 *
 * @public
 */
export interface FixOptions {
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
 * unclosed fences — re-running until the output stabilizes (max 10 passes).
 * `%%` comments and a leading YAML frontmatter block are left byte-identical.
 *
 * @param src - Original document contents.
 * @param opts - Path and fence options (see {@link FixOptions}).
 * @returns The fixed text, unchanged if nothing matched.
 * @public
 */
export function fixText(src: string, opts?: FixOptions): string {
  const isMmd = opts?.path?.endsWith('.mmd') ?? false;
  const fences = opts?.fences ?? ALL_FENCE_MARKERS;
  const MAX_PASSES = 10;
  let current = src;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = applyOnce(current, isMmd, fences);
    if (next === current) break;
    current = next;
  }
  return current;
}
