import { caseSlips } from '../../fix.js';
import { host } from '../../host.js';
import { ID_CHARS, ID_START_CHARS } from '../../id-chars.js';
import {
  ACC_ANY_CASE,
  type AccDescrState,
  BLANK_ACC_RE,
  blankTextLine,
  clipName,
  DIRECTION_RE,
  isFlowchartOrGraph,
  isGantt,
  mayDeclareNodes,
  nodeDeclarations,
  scanAccDescr,
  stripHeaderColon,
  TRAILING_COMMENT_RE,
} from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

export const preferFlowchart: Rule = {
  id: 'prefer-flowchart',
  appliesTo: (block) => block.type === 'graph',
  evaluate: ({ headerLine }) => [
    {
      message:
        'use `flowchart` instead of `graph`: `graph` is legacy Mermaid syntax. `flowchart` is the current keyword and enables per-subgraph `direction` control.',
      line: headerLine,
    },
  ],
};

export const requireDirection: Rule = {
  id: 'require-direction',
  appliesTo: isFlowchartOrGraph,
  evaluate: ({ block, headerLine, headerText }) => {
    if (DIRECTION_RE.test(headerText)) return [];
    return [
      {
        message: `\`${block.type}\` has no direction and defaults to \`TD\`. Prefer an explicit direction, e.g. \`${block.type} TD\`, to make layout intent clear.`,
        line: headerLine,
      },
    ];
  },
};

/**
 * Keys on the keyword as written, not the type the rules resolve: mermaid 13
 * documents the plain spellings (`treemap`, `venn`, ...) as each type's
 * keyword and keeps `-beta` only as an alias for earlier versions, so a
 * plain spelling is not flagged, while its `-beta` alias still is.
 */
export const noExperimental: Rule = {
  id: 'no-experimental',
  appliesTo: (block) => stripHeaderColon(block.type).endsWith('-beta'),
  evaluate: ({ headerText, headerLine }) => {
    const keyword = headerText.split(/\s+/)[0] ?? '';
    if (!stripHeaderColon(keyword).endsWith('-beta')) return [];
    return [
      {
        message: `\`${keyword}\` is an experimental Mermaid diagram type. Its syntax is unstable and may break on a Mermaid upgrade; prefer a stable diagram type where possible.`,
        line: headerLine,
      },
    ];
  },
};

/**
 * A `click <id> [href] "target"` statement. The tooltip string and trailing
 * `_blank`/`_self`/etc. that may follow the target are irrelevant here, so
 * the match stops at the first quoted string; the `call callback(...)` and
 * bare-callback forms never have a quoted string in this position, so they
 * never match.
 */
const CLICK_HREF_RE = /^\s*click\s+\S+\s+(?:href\s+)?"([^"]*)"/;

/**
 * An RFC 3986 scheme prefix (`http:`, `mailto:`, `javascript:`, ...).
 * Incidentally also matches a Windows drive letter (`C:`) — deliberately
 * treated the same way: not a checkable relative path.
 */
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Flags a `click` target that looks like a local relative file path but does
 * not resolve to a real file next to the diagram's containing file. Tier 1
 * of #185: local file targets only — no anchor-fragment validation (#186)
 * and no remote-URL checks (network in a linter means CI flakiness).
 *
 * `appliesTo` is deliberately narrowed to `flowchart`/`graph`/`gantt` — the
 * two diagram families this repo's own code already had to special-case for
 * `click` (`edges.ts`'s `SKIP_KEYWORDS` and the gantt task-line regex both
 * carve it out specifically for these). This is a Tier-1 scope choice, not a
 * claim that `click` is unsupported elsewhere: mermaid also accepts
 * `click X href "..."` in `classDiagram` and `stateDiagram-v2`. Covering
 * those is a known follow-up, not part of this rule.
 *
 * Only runs when `block.path` exists on disk — see the guard below for why.
 *
 * `CLICK_HREF_RE` requires `click` to open the line, so a `;`-separated
 * statement sharing a line with something else (`A-->B; click A "..."`) is
 * never seen. That's the same one-statement-per-line assumption every rule
 * in this codebase makes (`edges.ts`'s `SKIP_KEYWORDS`, every other file in
 * `semantic/rules/`) — a shared, pre-existing limitation of the line-based
 * scanner, not something specific to this rule.
 */
export const clickTargetNotFound: Rule = {
  id: 'click-target-not-found',
  appliesTo: (block) => isFlowchartOrGraph(block) || isGantt(block),
  evaluate: ({ block, lines }) => {
    // A host with no filesystem (the browser) has nothing to check against.
    const files = host().files;
    if (!files) return [];
    const findings: RuleFinding[] = [];
    // Resolved lazily: most diagrams have no checkable click target, and
    // every line in a block shares the same containing directory, so this
    // is at most one stat and one `dirname` call per block, not per line.
    let containingDir: string | null = null;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      const match = CLICK_HREF_RE.exec(raw);
      if (match === null) continue;

      const target = match[1].trim();
      if (target === '') continue;
      if (URI_SCHEME_RE.test(target)) continue; // remote URL / mailto: / etc.
      if (target.startsWith('/')) continue; // ambiguous absolute/site-root path

      const filePart = target.split('#')[0];
      if (filePart === '') continue; // pure same-page anchor

      if (containingDir === null) {
        // `<stdin>` (CLI stdin mode) and other virtual paths have no real
        // containing directory to resolve a relative target against, so
        // every target would otherwise read as broken.
        if (!files.exists(block.path)) return [];
        containingDir = files.dirname(block.path);
      }

      // Tier 1 doesn't distinguish file from directory: a same-named
      // directory counts as "exists" here, same as a file would.
      const resolved = files.resolve(containingDir, filePart);
      if (files.exists(resolved)) continue;

      findings.push({
        message: `click target \`${target}\` does not exist relative to this file`,
        line: i + 1,
      });
    }
    return findings;
  },
};

/** The diagram families whose lexer reads `direction XX` anywhere in a line. */
type DirectionFamily = 'flow' | 'class' | 'state' | 'er';

function directionFamily(type: string): DirectionFamily | null {
  if (
    type === 'flowchart' ||
    type === 'graph' ||
    type === 'swimlane-beta' ||
    type === 'agentflow' ||
    type === 'agentflow-beta'
  ) {
    return 'flow';
  }
  if (type === 'classDiagram' || type === 'classDiagram-v2') return 'class';
  if (type === 'stateDiagram' || type === 'stateDiagram-v2') return 'state';
  if (type === 'erDiagram') return 'er';
  return null;
}

/**
 * The direction names each family's lexer tries, in its rule order: where a
 * line holds two, the first in this order is the one mermaid applies.
 * Flowchart's grammar also has `TD`; the others do not.
 */
const LEXED_DIRECTIONS: Record<DirectionFamily, readonly string[]> = {
  flow: ['TB', 'BT', 'RL', 'LR', 'TD'],
  class: ['TB', 'BT', 'RL', 'LR'],
  state: ['TB', 'BT', 'RL', 'LR'],
  er: ['TB', 'BT', 'RL', 'LR'],
};

/**
 * The families whose lexer is case-insensitive (`%options case-insensitive`
 * in mermaid 12's state and ER grammars, kept by 13.0.0), so `Direction lr`
 * is read there too. The flowchart and class lexers match the rule as
 * written.
 */
const CASE_INSENSITIVE_DIRECTION: ReadonlySet<DirectionFamily> = new Set([
  'state',
  'er',
]);

/**
 * The direction mermaid's `.*direction\s+XX[^\n]*` rule reads in `text`, or
 * `null`. Bounded on neither side, as the rule is: `mydirection LRX` matches
 * too. Case-sensitive where the family's lexer is.
 */
function lexedDirection(
  text: string,
  family: DirectionFamily,
): { dir: string; at: number } | null {
  const flags = CASE_INSENSITIVE_DIRECTION.has(family) ? 'i' : '';
  for (const dir of LEXED_DIRECTIONS[family]) {
    const m = new RegExp(`direction[ \\t]+${dir}`, flags).exec(text);
    if (m !== null) return { dir, at: m.index };
  }
  return null;
}

/** A line that is a direction statement and nothing else. */
const BARE_DIRECTION_RE =
  /^\s*direction[ \t]+(?:TB|BT|RL|LR|TD)[ \t]*(?:;[ \t]*)?(?:%%.*)?\r?$/;
const BARE_DIRECTION_ANY_CASE_RE = new RegExp(BARE_DIRECTION_RE.source, 'i');

/** What opens and closes a container that a stray direction lays out. */
const SUBGRAPH_OPEN_RE = /^\s*subgraph\b/;
const FLOW_OPEN_RE = /^\s*flow\b/;
const FLOW_END_RE = /^\s*end[ \t]*(?:;[ \t]*)?(?:%%.*)?\r?$/;
const STATE_OPEN_RE = /^\s*state\s+(?!\s).*\{\s*(?:%%(?<!\{\s*%%.*?%%).*)?\r?$/;
const BLOCK_CLOSE_RE = /^\s*\}/;
/** A state note whose text runs on to `end note`. */
const STATE_NOTE_OPEN_RE = /^\s*note\s+(?:left|right)\s+of\s[^:]+$/;
const STATE_NOTE_END_RE = /^\s*end\s+note\b/;

/**
 * mermaid's flowchart, agentflow, class, state and ER lexers have a rule
 * `.*direction\s+XX[^\n]*` (XX a direction name) that is tried at the start
 * of every token. At the start of a line it takes the whole line as one
 * direction statement, wherever on the line `direction XX` stands: in a
 * quoted label, an edge label, a note or a trailing `%%` comment. Nothing
 * else on the line is drawn, and the statement sets the direction of the
 * enclosing subgraph, flow or composite state, or in a class, state or ER
 * diagram of the whole diagram. mermaid 12 does it, and mermaid 13 keeps it
 * for these types (it no longer does in C4 and requirement diagrams, which
 * this rule leaves alone). The state and ER lexers are case-insensitive, so
 * there `Direction lr` is read too; the flowchart and class lexers read the
 * rule as written.
 *
 * A line that starts in another lexer state is not read this way: a `%%`
 * comment line, the inside of an `accDescr { ... }` block, the second line
 * of a flowchart label that spans lines, the inside of a class or namespace
 * body, and a state note that runs to `end note`. ER entity blocks are left
 * out too: there mermaid rejects the line itself.
 */
export const directionTextDropsLine: Rule = {
  id: 'direction-text-drops-line',
  appliesTo: (block) => directionFamily(block.type) !== null,
  evaluate: ({ block, lines, headerLine }) => {
    const family = directionFamily(block.type);
    if (family === null) return [];
    const findings: RuleFinding[] = [];
    const acc: AccDescrState = { open: false };
    // Containers a stray direction lays out, innermost last.
    const containers: string[] = [];
    let inString = false;
    let braceDepth = 0;
    let inNote = false;

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (i + 1 <= headerLine) continue;
      if (raw.trimStart().startsWith('%%')) continue;
      if (scanAccDescr(acc, lines, i, false) !== null) continue;

      if (family === 'flow' && inString) {
        if (countQuotes(raw) % 2 === 1) inString = false;
        continue;
      }
      if (family === 'class' && braceDepth > 0) {
        braceDepth = Math.max(0, braceDepth + braceDelta(raw));
        continue;
      }
      if (family === 'er' && braceDepth > 0) {
        braceDepth = Math.max(0, braceDepth + erBraceDelta(raw));
        continue;
      }
      if (family === 'state' && inNote) {
        if (STATE_NOTE_END_RE.test(raw)) inNote = false;
        continue;
      }

      const lexed = lexedDirection(raw, family);
      if (lexed !== null) {
        const bare = (
          CASE_INSENSITIVE_DIRECTION.has(family)
            ? BARE_DIRECTION_ANY_CASE_RE
            : BARE_DIRECTION_RE
        ).test(raw);
        if (!bare) {
          findings.push({
            message: directionMessage(raw, lexed, family, containers),
            line: i + 1,
          });
        }
        // The line is one direction token to mermaid: nothing on it opens
        // or closes anything.
        continue;
      }

      if (family === 'flow') {
        if (countQuotes(raw) % 2 === 1) inString = true;
        if (SUBGRAPH_OPEN_RE.test(raw)) containers.push('subgraph');
        else if (block.type.startsWith('agentflow') && FLOW_OPEN_RE.test(raw)) {
          containers.push('flow');
        } else if (FLOW_END_RE.test(raw)) containers.pop();
      } else if (family === 'state') {
        if (STATE_NOTE_OPEN_RE.test(raw)) inNote = true;
        else if (STATE_OPEN_RE.test(raw)) containers.push('composite state');
        else if (BLOCK_CLOSE_RE.test(raw)) containers.pop();
      } else if (family === 'er') {
        braceDepth = Math.max(0, erBraceDelta(raw));
      } else {
        braceDepth = Math.max(0, braceDelta(raw));
      }
    }
    return findings;
  },
};

function countQuotes(line: string): number {
  let n = 0;
  for (const ch of line) if (ch === '"') n++;
  return n;
}

/** `{` minus `}` outside double quotes. */
function braceDelta(line: string): number {
  let delta = 0;
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '{') delta++;
    else if (!quoted && ch === '}') delta--;
  }
  return delta;
}

/**
 * An ER line's entity-block braces: `+1` for a line ending in `{` (an entity
 * opening its attributes), `-1` for one starting with `}`. A `{` or `}`
 * anywhere else is a crow's foot (`||--o{`, `}|..|{`), not a block.
 */
function erBraceDelta(line: string): number {
  const code = line
    .replace(/"[^"]*"/g, '""')
    .replace(TRAILING_COMMENT_RE, '')
    .trim();
  if (code.startsWith('}')) return -1;
  return code.endsWith('{') ? 1 : 0;
}

function directionMessage(
  raw: string,
  lexed: { dir: string; at: number },
  family: DirectionFamily,
  containers: string[],
): string {
  const inner = containers.at(-1);
  const where =
    inner !== undefined
      ? `the enclosing ${inner}`
      : family === 'flow'
        ? undefined
        : 'the diagram';
  const layout =
    where === undefined ? '' : `, and lays out ${where} ${lexed.dir}`;
  if (/^\s*direction[ \t]/i.test(raw)) {
    return `mermaid reads this whole line as \`direction ${lexed.dir}\` and drops the rest of it${layout}. Put what follows the direction on a line of its own.`;
  }
  const quoted = raw.slice(
    lexed.at,
    lexed.at +
      raw.slice(lexed.at).search(new RegExp(`[ \t]${lexed.dir}`, 'i')) +
      lexed.dir.length +
      1,
  );
  const comment = raw.indexOf('%%');
  const remedy =
    comment !== -1 && comment < lexed.at
      ? 'Put the comment on a line of its own.'
      : `Reword it so "direction" is not followed by a space and a direction, e.g. "direction: ${lexed.dir}".`;
  return `mermaid reads "${quoted}" in this line as a direction statement and drops the whole line, so nothing on it is drawn${layout}. ${remedy}`;
}

/**
 * Where a type reads a trailing `%%` comment as text, and so draws it.
 * Each entry was probed on mermaid 12.4.1 and 13.0.0, which agree: the
 * statement's text runs to the end of the line, so the comment is drawn as
 * part of it. A statement left out here either treats the comment as one
 * (a state transition without a label, a gantt task, a kanban card with a
 * label) or rejects it (most of flowchart, ER).
 */
type CommentReader = (pre: string, at: TrailingCommentAt) => boolean;

interface TrailingCommentAt {
  /** Inside a `{ ... }` body: a class body or a requirement block. */
  inBody: boolean;
}

/** A statement whose text follows a `:`: a message, a label, a member. */
const HAS_COLON = (pre: string) => pre.includes(':');
const STYLE_LINE_RE = /^\s*(?:classDef|style|class|cssClass|linkStyle)\b/;
const SEQUENCE_TEXT_RE =
  /^\s*(?:(?:participant|actor)\s+\S|(?:title|box|loop|alt|else|opt|par|and|critical|option|break)\b)/;
/** A mindmap or kanban node written as bare text, with no shape. */
const BARE_NODE = (pre: string) =>
  !/[[\](){}]/.test(pre) && !pre.trimStart().startsWith('::');

const TRAILING_COMMENT_READERS: Record<string, CommentReader> = {
  sequenceDiagram: (pre) => SEQUENCE_TEXT_RE.test(pre) || HAS_COLON(pre),
  classDiagram: (pre, at) =>
    at.inBody || (HAS_COLON(pre) && !STYLE_LINE_RE.test(pre)),
  stateDiagram: (pre) => HAS_COLON(pre) && !STYLE_LINE_RE.test(pre),
  mindmap: BARE_NODE,
  kanban: BARE_NODE,
  journey: () => true,
  timeline: () => true,
  'ishikawa-beta': () => true,
  'block-beta': (pre) => !STYLE_LINE_RE.test(pre),
  // Not `axisFormat`: a `%%` there is d3's literal percent (`%d%%` draws
  // "01%"), so a comment cannot be told from the format.
  gantt: (pre) => /^\s*(?:title|section)\b/.test(pre),
  quadrantChart: (pre) => /^\s*title\b/.test(pre),
  C4Context: (pre) => /^\s*title\b/.test(pre),
  requirementDiagram: (pre, at) => at.inBody && /^\s*\w+\s*:/.test(pre),
  zenuml: HAS_COLON,
};
TRAILING_COMMENT_READERS['classDiagram-v2'] =
  TRAILING_COMMENT_READERS.classDiagram;
TRAILING_COMMENT_READERS['stateDiagram-v2'] =
  TRAILING_COMMENT_READERS.stateDiagram;
TRAILING_COMMENT_READERS.block = TRAILING_COMMENT_READERS['block-beta'];
TRAILING_COMMENT_READERS.ishikawa = TRAILING_COMMENT_READERS['ishikawa-beta'];

/**
 * The offset of a `%%` written as a comment is, after a blank and not in
 * double quotes, or -1. One run straight on from text (`50%% done`, a URL's
 * `%%20`) is taken for text the author meant: mermaid draws it either way.
 */
function trailingCommentAt(line: string): number {
  let quoted = false;
  for (let i = 1; i < line.length - 1; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (
      !quoted &&
      ch === '%' &&
      line[i + 1] === '%' &&
      /\s/.test(line[i - 1])
    ) {
      return i;
    }
  }
  return -1;
}

/** A class relation with no label: two classes joined by `--` or `..`. */
const CLASS_RELATION_RE = /^\s*\S(?:(?!-{2}|\.{2}).)*(?:-{2}|\.{2}).*\S\s*$/;
/** A class member line, `Name : member`. */
const CLASS_MEMBER_LINE_RE = new RegExp(
  String.raw`^\s*([${ID_START_CHARS}][${ID_CHARS}-]*)\s*:`,
);

/**
 * mermaid takes a `%%` comment only on a line of its own. After a
 * statement whose text runs to the end of the line, it is text: mermaid
 * draws it as part of a sequence message, a participant alias, a class
 * member or relation label, a state label or note, a mindmap or kanban
 * node, a journey or timeline line, a gantt title or section, and so on
 * (`TRAILING_COMMENT_READERS`). After a class relation with no label it
 * joins the next line too: `Animal <|-- Duck %% c` above `Cat : +int age`
 * draws a class "DuckCat". mermaid does the same.
 *
 * Only a `%%` after a blank is taken for a comment: one run straight on
 * from text (`50%% done`, a URL's `%%20`) is text the author meant, though
 * mermaid draws both the same. A gantt `axisFormat` is left alone (`%%` is
 * d3's literal percent there).
 *
 * There is no fix: moving the comment to a line of its own adds a line.
 */
export const trailingCommentDrawn: Rule = {
  id: 'trailing-comment-drawn',
  appliesTo: (block) => Object.hasOwn(TRAILING_COMMENT_READERS, block.type),
  evaluate: ({ block, lines, headerLine }) => {
    if (!Object.hasOwn(TRAILING_COMMENT_READERS, block.type)) return [];
    const reads = TRAILING_COMMENT_READERS[block.type];
    const isClass = block.type.startsWith('classDiagram');
    const findings: RuleFinding[] = [];
    const acc: AccDescrState = { open: false };
    let depth = 0;
    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i].replace(/\r$/, '');
      if (raw.trimStart().startsWith('%%')) continue;
      if (scanAccDescr(acc, lines, i, false) !== null) continue;
      const inBody = depth > 0;
      const at = trailingCommentAt(raw);
      if (at > 0 && raw[at + 2] !== '{') {
        const pre = raw.slice(0, at);
        const comment = raw.slice(at).trim();
        if (pre.trim() !== '') {
          if (reads(pre, { inBody })) {
            findings.push({
              message: `mermaid draws \`${comment}\` as part of this line's text: \`%%\` starts a comment only on a line of its own. If it is a comment, move it to the line above.`,
              line: i + 1,
            });
          } else if (
            isClass &&
            !inBody &&
            CLASS_RELATION_RE.test(pre) &&
            !pre.includes(':')
          ) {
            let next = i + 1;
            while (next < lines.length && lines[next].trim() === '') next++;
            const member = CLASS_MEMBER_LINE_RE.exec(lines[next] ?? '');
            if (member !== null && next === i + 1) {
              const target = pre.trimEnd().split(/\s+/).pop() ?? '';
              findings.push({
                message: `mermaid reads \`${comment}\` and the next line into this relation, and draws a class "${target}${member[1]}" in place of ${target}: \`%%\` starts a comment only on a line of its own. If it is a comment, move it to the line above.`,
                line: i + 1,
              });
            }
          }
        }
      }
      const code = at === -1 ? raw : raw.slice(0, at);
      depth = Math.max(0, depth + braceDelta(code));
    }
    return findings;
  },
};

/**
 * A word mermaid reads in one case only, written in another:
 * `%%{INIT: ...}%%` (the whole directive is ignored), `xychart Horizontal`
 * (drawn vertical), a C4 `$BgColor=` argument and a venn `style A Fill:`
 * key (neither sets anything). Neither major says a word about it. `--fix`
 * rewrites the case (`caseSlips` in `fix.ts`, which this rule shares).
 */
export const keywordCaseIgnored: Rule = {
  id: 'keyword-case-ignored',
  appliesTo: () => true,
  evaluate: ({ block, lines }) => {
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      for (const slip of caseSlips(lines[i], block.type).slips) {
        findings.push({
          message: `mermaid reads \`${slip.to}\` in this case only: it ignores \`${slip.from}\`${slip.effect}. Write \`${slip.to}\`.`,
          line: i + 1,
        });
      }
    }
    return findings;
  },
};

/** One statement that names a target by id. */
interface TargetForm {
  /** Captures [1]=the id, or a `,`-separated list of them. */
  re: RegExp;
  /** The keyword, as a message quotes it. */
  keyword: string;
  /** What mermaid does with a target that names nothing. */
  effect: (noun: string, id: string) => string;
  /** mermaid creates the target, so it counts as declared for other forms. */
  creates?: true;
}

const APPLIED = () => ', so it is applied to nothing';
const ATTACHED = () => ', so it is attached to nothing';
const CREATED = (noun: string, id: string) =>
  `: mermaid creates one, so the diagram gains a ${noun} "${id}"`;

/** The family a diagram type's target statements belong to, and their noun. */
function targetFamily(
  type: string,
): { noun: string; forms: TargetForm[] } | null {
  const base = stripHeaderColon(type).replace(/-beta$/, '');
  if (base === 'flowchart' || base === 'graph' || base === 'swimlane') {
    // `style` is left out: mermaid 13 warns (`STYLE_UNKNOWN_NODE`).
    return {
      noun: 'node',
      forms: [
        {
          re: /^\s*class[ \t]+(\S+)[ \t]+\S/,
          keyword: 'class',
          effect: APPLIED,
        },
        { re: /^\s*click[ \t]+(\S+)/, keyword: 'click', effect: ATTACHED },
      ],
    };
  }
  if (base === 'agentflow') {
    return {
      noun: 'node',
      forms: [
        {
          re: /^\s*style[ \t]+(\S+)/,
          keyword: 'style',
          effect: CREATED,
          creates: true,
        },
        {
          re: /^\s*class[ \t]+(\S+)[ \t]+\S/,
          keyword: 'class',
          effect: APPLIED,
        },
      ],
    };
  }
  if (base === 'stateDiagram' || base === 'stateDiagram-v2') {
    return {
      noun: 'state',
      forms: [
        {
          re: /^\s*note[ \t]+(?:left|right)[ \t]+of[ \t]+(\S+?)[ \t]*(?::|\r?$)/i,
          keyword: 'note',
          effect: (noun, id) =>
            `: mermaid creates one, so the diagram gains a ${noun} "${id}" with the note beside it`,
          creates: true,
        },
        { re: /^\s*style[ \t]+(\S+)/i, keyword: 'style', effect: APPLIED },
        {
          re: /^\s*class[ \t]+(\S+)[ \t]+\S/i,
          keyword: 'class',
          effect: APPLIED,
        },
      ],
    };
  }
  if (base === 'classDiagram' || base === 'classDiagram-v2') {
    return {
      noun: 'class',
      forms: [
        {
          re: /^\s*cssClass[ \t]+"([^"]*)"/,
          keyword: 'cssClass',
          effect: APPLIED,
        },
        { re: /^\s*click[ \t]+(\S+)/, keyword: 'click', effect: ATTACHED },
        { re: /^\s*link[ \t]+(\S+)/, keyword: 'link', effect: ATTACHED },
        {
          re: /^\s*callback[ \t]+(\S+)/,
          keyword: 'callback',
          effect: ATTACHED,
        },
        {
          re: /^\s*note[ \t]+for[ \t]+(\S+)/,
          keyword: 'note for',
          effect: () => ', so the note is drawn attached to nothing',
        },
        { re: /^\s*style[ \t]+(\S+)/, keyword: 'style', effect: APPLIED },
      ],
    };
  }
  if (base === 'erDiagram') {
    return {
      noun: 'entity',
      forms: [
        { re: /^\s*style[ \t]+(\S+)/i, keyword: 'style', effect: APPLIED },
        {
          re: /^\s*class[ \t]+(\S+)[ \t]+\S/i,
          keyword: 'class',
          effect: APPLIED,
        },
      ],
    };
  }
  if (base === 'block') {
    // `style` is left out: mermaid 13 warns (`BLOCK_STYLE_UNKNOWN`).
    return {
      noun: 'block',
      forms: [
        {
          re: /^\s*class[ \t]+(\S+)[ \t]+\S/,
          keyword: 'class',
          effect: APPLIED,
        },
      ],
    };
  }
  return null;
}

/**
 * A word that could be an id, wherever it stands on a line: the id pattern
 * the flowchart scanners use (`ID_RE` in `edges.ts`, `nodeDeclarations`).
 */
const ID_WORD_RE = new RegExp(`[${ID_CHARS}][${ID_CHARS}-]*`, 'g');
const PLAIN_ID_RE = new RegExp(`^[${ID_CHARS}][${ID_CHARS}-]*$`);
/**
 * A block or state `class` whose list has a blank before a comma
 * (`class A ,B hot`); [1]=the list as far as mermaid reads it.
 */
const CUT_CLASS_LIST_RE =
  /^\s*class[ \t]+([^\s,]+(?:,[ \t]*[^\s,]+)*)[ \t]+,[ \t]*([^\s,]*)/;
const CUT_CLASS_LIST_ANY_CASE_RE = new RegExp(CUT_CLASS_LIST_RE.source, 'i');
/** The id mermaid gives a link (`L_A_B_0`), which `class` may name. */
const LINK_ID_RE = /^L_.*_\d+$/;
/** An arrow head's `o` or `x` written against the id after it (`--oB`). */
const ARROW_HEAD_ID_RE = new RegExp(`^[ox][${ID_CHARS}]`);

/**
 * Every word on `line` that could be an id, read so that a run never hides
 * one. `\w[\w-]*` takes an arrow written against an id into the run
 * (`A-->B` gives `A--`, `A--text-->B` gives `A--text--`, `A--oB` gives
 * `A--oB`), so each run's pieces between dash runs come too, without a
 * trailing `-` (`A-.->B`'s `A-`), and without the `o` or `x` of an arrow
 * head (`--o`, `--x`). Only ever more words: a word stands for a declared
 * id, so an extra one can hide a typo but never invent a report.
 */
function* idWords(line: string): Generator<string> {
  for (const run of line.match(ID_WORD_RE) ?? []) {
    yield run;
    if (!run.includes('-')) continue;
    for (const piece of run.split(/-{2,}/)) {
      const id = piece.replace(/-+$/, '');
      if (id === '') continue;
      yield id;
      if (ARROW_HEAD_ID_RE.test(id)) yield id.slice(1);
    }
  }
}

/** The lexer family a target family's bodies are read in. */
function bodyFamily(type: string): 'flow' | 'class' | 'er' | 'state' | null {
  const base = stripHeaderColon(type).replace(/-beta$/, '');
  if (
    base === 'flowchart' ||
    base === 'graph' ||
    base === 'swimlane' ||
    base === 'agentflow'
  ) {
    return 'flow';
  }
  if (base === 'classDiagram' || base === 'classDiagram-v2') return 'class';
  if (base === 'erDiagram') return 'er';
  if (base === 'stateDiagram' || base === 'stateDiagram-v2') return 'state';
  return null;
}

/** An ER entity given an alias (`p[Person]`); [1]=its id, [2]=the alias. */
const ER_ALIAS_RE = new RegExp(
  String.raw`^(\s*(?:"[^"]*"|[${ID_CHARS}-]+)\s*)\[([^\]]*)\]`,
);

/** A quadrant point with a class (`P:::hot: [x, y]`); [1]=the class. */
const QUADRANT_POINT_CLASS_RE = /^[^:\r]*:::([\w-]+)[ \t]*:/;
/** A quadrant `classDef`; [1]=its name. */
const QUADRANT_CLASSDEF_RE = /^\s*classDef[ \t]+([\w-]+)/i;

/**
 * A statement that names a target the diagram does not have, where mermaid
 * 13 does not warn about it: in a state diagram, a note (mermaid creates the
 * state), `style` and `class`; in agentflow, `style` (mermaid creates the
 * node) and `class`; in a flowchart, `class` and `click`; in a class
 * diagram, `cssClass`, `click`, `link`, `callback`, `note for` and `style`;
 * in an ER diagram, `style` and `class`; in a block diagram, `class`; and a
 * quadrant point's `:::class` with no `classDef`.
 *
 * An id counts as declared when it is a word anywhere else in the diagram
 * (outside comments and these statements; see {@link idWords}): in a label
 * too, so the rule may miss a typo but never reports a target that exists.
 * In a flowchart, the ids the node scanner reads (`nodeDeclarations`) count
 * too. A line mermaid reads as text, not as a
 * statement, is only words: a flowchart label's second line, a class or
 * namespace body, an ER entity's attributes, a state note that runs to `end
 * note` and an `accDescr { ... }` block, as `direction-text-drops-line`
 * reads them. `class default ...` names mermaid's reserved class, never a
 * node.
 *
 * Two names look declared and are not: an ER entity's alias (`style Person`
 * for `p[Person]`; mermaid knows the entity as `p` only), and an id after a
 * space in a `cssClass` list (`"A, B"`; mermaid looks for " B"). And a
 * block or state `class` list ends at a blank before a comma
 * (`class A ,B hot`), so mermaid looks for a class named `,B hot`.
 */
export const undefinedTarget: Rule = {
  id: 'undefined-target',
  appliesTo: (block) =>
    targetFamily(block.type) !== null ||
    stripHeaderColon(block.type) === 'quadrantChart',
  evaluate: ({ block, lines }) => {
    if (stripHeaderColon(block.type) === 'quadrantChart') {
      return quadrantUndefinedClasses(lines);
    }
    const family = targetFamily(block.type);
    if (family === null) return [];
    const bodies = bodyFamily(block.type);
    // `ids` as mermaid reads them, their spaces included.
    const refs: { line: number; form: TargetForm; ids: string[] }[] = [];
    const words = new Set<string>();
    const aliases = new Map<string, string>(); // ER alias -> entity id
    const acc: AccDescrState = { open: false };
    let inString = false;
    let braceDepth = 0;
    let inNote = false;
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      // Text mermaid reads in another lexer state: words, never a statement.
      const asText =
        scanAccDescr(acc, lines, i, false) !== null ||
        (bodies === 'flow' && inString) ||
        ((bodies === 'class' || bodies === 'er') && braceDepth > 0) ||
        (bodies === 'state' && inNote);
      let ref: (typeof refs)[number] | undefined;
      if (!asText) {
        for (const form of family.forms) {
          const m = form.re.exec(raw);
          if (m === null) continue;
          ref = {
            line: i + 1,
            form,
            ids: m[1].split(','),
          };
          break;
        }
      }
      if (ref !== undefined) refs.push(ref);
      else {
        let text = raw;
        const alias = bodies === 'er' && !asText ? ER_ALIAS_RE.exec(raw) : null;
        if (alias !== null) {
          const unquote = (t: string) => t.trim().replace(/^"|"$/g, '');
          aliases.set(unquote(alias[2]), unquote(alias[1]));
          text = alias[1] + raw.slice(alias[0].length);
        }
        for (const w of idWords(text)) words.add(w);
      }
      // Where the next line starts, as `direction-text-drops-line` tracks it.
      if (bodies === 'flow') {
        if (countQuotes(raw) % 2 === 1) inString = !inString;
      } else if (bodies === 'class') {
        braceDepth = Math.max(0, braceDepth + braceDelta(raw));
      } else if (bodies === 'er') {
        braceDepth = Math.max(0, braceDepth + erBraceDelta(raw));
      } else if (bodies === 'state') {
        if (inNote) inNote = !STATE_NOTE_END_RE.test(raw);
        else inNote = STATE_NOTE_OPEN_RE.test(raw);
      }
    }
    if (bodies === 'flow') {
      // Not `extractEdges`: the test against mermaid's model finds every id
      // in `idWords` already.
      for (const raw of lines) {
        if (!mayDeclareNodes(raw)) continue;
        for (const { id } of nodeDeclarations(raw)) words.add(id);
      }
    }
    // A target mermaid creates is there for every other statement.
    const withCreated = new Set(words);
    for (const r of refs) {
      if (r.form.creates) for (const id of r.ids) withCreated.add(id.trim());
    }
    const findings: RuleFinding[] = [];
    const cutRe =
      family.noun === 'block'
        ? CUT_CLASS_LIST_RE
        : family.noun === 'state'
          ? CUT_CLASS_LIST_ANY_CASE_RE
          : null;
    for (const { line, form, ids } of refs) {
      const cut =
        form.keyword === 'class' ? cutRe?.exec(lines[line - 1]) : null;
      if (cut) {
        const list = `${cut[1].replace(/\s+/g, '')},${cut[2]}`;
        findings.push({
          message: `\`class\` ends its list at the space before a comma, so mermaid takes the rest of the line for the class name and styles none of these ${family.noun}s. Write the list without that space: \`${clipName(list)}\`.`,
          line,
        });
      }
      const known = form.creates ? words : withCreated;
      for (const written of new Set(ids)) {
        const id = written.trim();
        if (!PLAIN_ID_RE.test(id)) continue;
        const spaced = form.keyword === 'cssClass' && written !== id;
        if (known.has(id) && !spaced) continue;
        if (form.keyword === 'class' && id === 'default') continue;
        if (bodies === 'flow' && LINK_ID_RE.test(id)) continue;
        const alias = aliases.get(id);
        const fix = known.has(id)
          ? 'mermaid reads the space as part of the id: write the list without spaces.'
          : alias !== undefined
            ? `"${id}" is the alias of \`${clipName(alias)}\`: name the entity by its id.`
            : 'Check the spelling, or declare it.';
        const name = known.has(id) ? written : id;
        findings.push({
          message: `\`${form.keyword}\` names no ${family.noun} "${name}"${form.effect(family.noun, id)}. ${fix[0].toUpperCase()}${fix.slice(1)}`,
          line,
        });
      }
    }
    return findings;
  },
};

function quadrantUndefinedClasses(lines: string[]): RuleFinding[] {
  const defined = new Set<string>();
  for (const raw of lines) {
    const m = QUADRANT_CLASSDEF_RE.exec(raw);
    if (m !== null) defined.add(m[1]);
  }
  const findings: RuleFinding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    const cls = QUADRANT_POINT_CLASS_RE.exec(raw)?.[1];
    if (cls === undefined || defined.has(cls)) continue;
    findings.push({
      message: `\`:::${cls}\` names no \`classDef ${cls}\`, so the point keeps its default style. Check the spelling, or define the class.`,
      line: i + 1,
    });
  }
  return findings;
}

/** Types whose `accTitle` and `accDescr` mermaid reads, last one winning. */
const ACC_TYPES = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'swimlane',
  'agentflow',
  'stateDiagram',
  'stateDiagram-v2',
  'classDiagram',
  'classDiagram-v2',
  'erDiagram',
  'sequenceDiagram',
  'gantt',
  'pie',
  'journey',
  'timeline',
  'quadrantChart',
  'xychart',
  'gitGraph',
  'requirementDiagram',
  'kanban',
  'packet',
  'radar',
  'architecture',
  'treemap',
  'wardley',
  'treeView',
  'cynefin',
  'usecase',
  'railroad',
  'railroad-ebnf',
  'railroad-abnf',
  'railroad-peg',
  'zenuml',
]);

/**
 * The {@link ACC_TYPES} (bar C4, which belongs here too) whose lexer never
 * reads an empty text. There an empty `accDescr {}` is passed over, so it
 * replaces nothing, and an `accTitle:` or `accDescr:` with nothing after it
 * takes the next line as its text. In the other types either one is empty,
 * and clears the text before it.
 */
const ACC_NEVER_EMPTY = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'swimlane',
  'agentflow',
  'stateDiagram',
  'stateDiagram-v2',
  'classDiagram',
  'classDiagram-v2',
  'erDiagram',
  'sequenceDiagram',
  'gantt',
  'journey',
  'timeline',
  'quadrantChart',
  'xychart',
  'requirementDiagram',
]);

/** Types with a `title` statement that mermaid draws, last one winning. */
const TITLE_TYPES = new Set([
  'sequenceDiagram',
  'gantt',
  'pie',
  'journey',
  'timeline',
  'quadrantChart',
  'xychart',
  'gitGraph',
  'packet',
  'radar',
  'treemap',
  'venn',
  'wardley',
  'cynefin',
  'zenuml',
]);

const ACC_TITLE_RE = /^\s*accTitle[ \t]*:([^\r]*)/;
const ACC_DESCR_RE = /^\s*accDescr(?=[ \t]*[:{]|[ \t]*\r?$)([^\r]*)/;
const ACC_TITLE_ANY_CASE_RE = new RegExp(ACC_TITLE_RE.source, 'i');
const ACC_DESCR_ANY_CASE_RE = new RegExp(ACC_DESCR_RE.source, 'i');
const TITLE_RE = /^\s*title(?=[ \t]|\r?$)([^\r]*)/;
const TITLE_ANY_CASE_RE = new RegExp(TITLE_RE.source, 'i');
/** The {@link TITLE_TYPES} whose lexer reads `TITLE` as `title` too. */
const TITLE_ANY_CASE = new Set([
  'gantt',
  'journey',
  'timeline',
  'xychart',
  'venn',
]);
/**
 * The title forms other than `title Text`, by type, as mermaid reads
 * them: a sequence diagram's `title: Text` draws "Text", and a quadrant
 * chart's `title: Text` or `title:Text` draws the colon too. Elsewhere a
 * `title:` is something else (a journey task, a timeline period) or rejected.
 */
const TITLE_FORMS: Record<string, RegExp> = {
  sequenceDiagram: /^\s*title(?=[ \t:]|\r?$):?([^\r]*)/i,
  quadrantChart: /^\s*title(?=[ \t:]|\r?$)([^\r]*)/i,
};
const DIRECTION_STATEMENT_RE =
  /^\s*direction[ \t]+(TB|TD|BT|RL|LR)[ \t]*(?:;[ \t]*)?\r?$/;
const COLUMNS_RE = /^\s*columns[ \t]+([^\s;]+)/;
const BLOCK_OPEN_RE = /^\s*block(?::|[ \t]*\r?$)/;
const AXIS_RE = /^\s*([xy]-axis)(?![\w-])([^\r]*)/;
/** A gantt setting that a later one replaces; [1]=its keyword, [2]=its value. */
const GANTT_SETTING_RE =
  /^\s*(axisFormat|tickInterval|todayMarker|weekday|weekend)(?![\w-])([^\r]*)/i;
/** Each gantt setting as mermaid documents it, and what a repeat loses. */
const GANTT_SETTINGS: Record<string, [name: string, lost: string]> = {
  axisformat: ['axisFormat', 'the earlier format is not used'],
  tickinterval: ['tickInterval', 'the earlier interval is not used'],
  todaymarker: ['todayMarker', 'the earlier marker style is not used'],
  weekday: ['weekday', 'the earlier day is not used'],
  weekend: ['weekend', 'the earlier day is not used'],
};
/** A line of radar options, one or several: `ticks 5` or `min 0, max 10`. */
const RADAR_OPTIONS_RE =
  /^\s*(?:ticks|min|max|graticule|showLegend)[ \t]+[^\s,]+[ \t]*(?:,|\r?$)/;
const RADAR_OPTION_RE = /^(ticks|min|max|graticule|showLegend)[ \t]+([^\s,]+)$/;
/** A wardley setting that is read once; [1]=its keyword, [2]=its value. */
const WARDLEY_SETTING_RE = /^\s*(size|evolution|annotations)[ \t]+([^\r]*)/;
/** A wardley component or anchor; [1]=its name, in quotes or not. */
const WARDLEY_NODE_RE =
  /^\s*(?:component|anchor)[ \t]([^["\r]*|[ \t]*"[^"]*"[ \t]*)\[/;
const WARDLEY_PIPELINE_OPEN_RE = /^\s*pipeline\b[^{\r]*\{/;

/**
 * The names an `evolve` can move. mermaid warns about the rest, a pipeline's
 * components among them (`WARDLEY_UNKNOWN_TARGET`,
 * `WARDLEY_EVOLVE_PIPELINE_COMPONENT`).
 */
function wardleyNodes(lines: string[]): Set<string> {
  const names = new Set<string>();
  let inPipeline = false;
  for (const raw of lines) {
    if (inPipeline) {
      if (BLOCK_CLOSE_RE.test(raw)) inPipeline = false;
      continue;
    }
    inPipeline = WARDLEY_PIPELINE_OPEN_RE.test(raw);
    const m = WARDLEY_NODE_RE.exec(raw);
    if (m !== null) names.add(unquoted(m[1]));
  }
  return names;
}

/** An `evolve <name> <target>` line, its target as a number's text. */
function wardleyEvolve(raw: string): { name: string; target: string } | null {
  if (!/^\s*evolve[ \t]/.test(raw)) return null;
  const text = raw.replace(TRAILING_COMMENT_RE, '').trim();
  const cut = Math.max(text.lastIndexOf(' '), text.lastIndexOf('\t'));
  const target = Number(text.slice(cut + 1));
  if (Number.isNaN(target)) return null;
  return {
    name: unquoted(text.slice('evolve'.length, cut)),
    target: String(target),
  };
}
const INIT_DIRECTIVE_RE = /^\s*%%\{\s*(?:init|initialize)\s*:/;
/** A state diagram's concurrency divider: each region has its own settings. */
const STATE_REGION_RE = /^\s*--[ \t]*\r?$/;
const END_RE = /^\s*end[ \t]*(?:;[ \t]*)?\r?$/;

/**
 * An `accDescr`'s text, to compare two: what follows the `:`, or what stands
 * between the braces of a block, bar its `%%` lines.
 */
function accDescrText(lines: string[], i: number, rest: string): string {
  const first = rest.trim();
  if (first.startsWith(':')) return first.slice(1).trim();
  // The `{` stands on this line or the next. Anything else is no block, and
  // is not scanned for a `}`: a body of bare `accDescr` lines would be read
  // to its end once per line.
  let n = i + 1;
  let text = first;
  if (!text.includes('{')) {
    text = (lines[n++] ?? '').trim();
    if (!text.startsWith('{')) return '';
  }
  const open = text.indexOf('{') + 1;
  const parts = [text.slice(open)];
  while (n < lines.length && !parts[parts.length - 1].includes('}')) {
    const line = lines[n++].trim();
    if (!line.startsWith('%%')) parts.push(line);
  }
  const close = parts[parts.length - 1].indexOf('}');
  if (close !== -1) parts.push((parts.pop() ?? '').slice(0, close));
  return parts.join('\n').trim();
}

/** An axis statement's two parts, which mermaid keeps apart. */
interface AxisParts {
  first: string;
  second: string;
}

/**
 * A quadrant axis: `Low --> High` sets both ends, `Low` the first alone. An
 * arrow may be longer than `-->`.
 */
function quadrantAxisParts(rest: string): AxisParts {
  const arrow = rest.indexOf('-->');
  if (arrow === -1) return { first: rest.trim(), second: '' };
  return {
    first: rest.slice(0, arrow).trim(),
    second: rest.slice(rest.indexOf('>', arrow) + 1).trim(),
  };
}

/**
 * An xychart axis: its title, and its data, a band (`[a, b]`) or a range
 * (`0 --> 10`). Either may stand alone.
 */
function xyAxisParts(rest: string): AxisParts {
  let quoted = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '"') quoted = !quoted;
    if (quoted) continue;
    let at = -1;
    if (rest[i] === '[') at = i;
    else if (rest.startsWith('-->', i)) {
      // Back to the start of the number before the arrow.
      const head = rest.slice(0, i).trimEnd();
      at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\t')) + 1;
    }
    if (at === -1) continue;
    return { first: rest.slice(0, at).trim(), second: rest.slice(at).trim() };
  }
  return { first: rest.trim(), second: '' };
}

/**
 * Whether `now` drops anything `before` set. An xychart axis with data
 * replaces the whole axis, and one with a title alone only the title. Each
 * end of a quadrant axis is replaced on its own.
 */
function axisLoses(xychart: boolean, before: AxisParts, now: AxisParts) {
  const differs = (part: keyof AxisParts) =>
    before[part] !== '' && before[part] !== now[part];
  if (xychart && now.second !== '')
    return differs('first') || differs('second');
  return differs('first') || (now.second !== '' && differs('second'));
}

/**
 * The keys that appear twice in one object of a JSON text, in order, with
 * where the second one starts. A scan of strings and braces, not a parser:
 * it stops at the first thing it cannot read. mermaid reads a directive's
 * single quotes as double ones, so a string opens and closes with either.
 */
function duplicateJsonKeys(text: string): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  const objects: (Set<string> | null)[] = [];
  let pending: { key: string; at: number } | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const start = i;
      let s = '';
      for (i++; i < text.length && text[i] !== c; i++) {
        if (text[i] === '\\') i++;
        s += text[i] ?? '';
      }
      pending = { key: s, at: start };
      continue;
    }
    if (c === ':' && pending !== null) {
      const keys = objects.at(-1);
      if (keys) {
        if (keys.has(pending.key)) out.push(pending);
        keys.add(pending.key);
      }
    } else if (c === '{') objects.push(new Set());
    else if (c === '[') objects.push(null);
    else if (c === '}' || c === ']') objects.pop();
    if (!/\s/.test(c)) pending = null;
  }
  return out;
}

/**
 * A statement written twice where mermaid keeps only one, silently:
 * `accTitle`, `accDescr` and a drawn `title`; a second `direction` in one
 * subgraph, agentflow flow or composite state, or at the top of a class, ER,
 * state, requirement or usecase diagram; a second `columns` in one block; a
 * second xychart or quadrant `x-axis`/`y-axis`; a second gantt `axisFormat`,
 * `tickInterval`, `todayMarker`, `weekday` or `weekend`; a second radar
 * option; a second wardley `size`, `evolution` or `annotations`, or a second
 * `evolve` for one component; and a key
 * written twice in one object of an `%%{init: ...}%%` directive (JSON keeps
 * the last). mermaid keeps the last of each, bar a wardley `annotations`,
 * where it keeps the first. The same text twice loses nothing and is left
 * alone. A gantt `dateFormat` has a rule of its own,
 * `gantt-date-format-replaced`: it re-reads every task. A gantt `excludes`
 * or `includes` adds to the ones before it, so neither is checked.
 */
export const settingReplaced: Rule = {
  id: 'setting-replaced',
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const c4 = base.startsWith('C4');
    const acc = c4 || ACC_TYPES.has(base);
    const neverEmpty = c4 || ACC_NEVER_EMPTY.has(base);
    const anyCase = ACC_ANY_CASE.has(base);
    const accTitleRe = anyCase ? ACC_TITLE_ANY_CASE_RE : ACC_TITLE_RE;
    const accDescrRe = anyCase ? ACC_DESCR_ANY_CASE_RE : ACC_DESCR_RE;
    const title = c4 || TITLE_TYPES.has(base);
    const titleRe =
      TITLE_FORMS[base] ??
      (TITLE_ANY_CASE.has(base) ? TITLE_ANY_CASE_RE : TITLE_RE);
    const evolvable = base === 'wardley' ? wardleyNodes(lines) : null;
    const flow =
      base === 'flowchart' ||
      base === 'flowchart-elk' ||
      base === 'graph' ||
      base === 'swimlane';
    const agentflow = base === 'agentflow';
    const state = base === 'stateDiagram' || base === 'stateDiagram-v2';
    const er = base === 'erDiagram';
    const topDirection =
      er ||
      base === 'classDiagram' ||
      base === 'classDiagram-v2' ||
      base === 'requirementDiagram' ||
      base === 'usecase';
    const axes = base === 'xychart' || base === 'quadrantChart';
    const findings: RuleFinding[] = [];
    // Per scope: the setting's first line and value. Scope 0 is the diagram.
    type Scope = Map<string, { line: number; value: string }>;
    const scopes: Scope[] = [new Map()];
    const accState: AccDescrState = { open: false };
    const axisBefore = new Map<string, { line: number; parts: AxisParts }>();
    let braces = 0;
    let inString = false;
    let inNote = false;

    const seen = (
      key: string,
      value: string,
      line: number,
      lost: string,
      scope: Scope = scopes[scopes.length - 1],
    ) => {
      const before = scope.get(key);
      scope.set(key, { line, value });
      if (before === undefined || before.value === value) return;
      findings.push({
        message: `\`${clipName(key)}\` is set again (before on line ${fileLine(before.line)}): mermaid keeps only the last one, so ${lost}. Keep one.`,
        line,
      });
    };
    /** A `direction` line, in the scope it stands in. */
    const direction = (raw: string, line: number, lost: string) => {
      const d = DIRECTION_STATEMENT_RE.exec(raw);
      if (d !== null) seen('direction', d[1], line, lost);
    };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = i + 1;
      if (INIT_DIRECTIVE_RE.test(raw)) {
        const json = raw.slice(raw.indexOf(':') + 1);
        for (const { key } of duplicateJsonKeys(json)) {
          findings.push({
            message: `the key \`${key}\` is written twice in this directive: mermaid keeps only the last one, so the first is ignored. Keep one.`,
            line,
          });
        }
        continue;
      }
      if (line <= headerLine || raw.trimStart().startsWith('%%')) continue;
      if (acc && !accState.open) {
        // One per diagram, wherever they stand: not the subgraph's own.
        const lost = 'the earlier one is never read out';
        const at = accTitleRe.exec(raw);
        if (at !== null) {
          const text = at[1].trim();
          if (text !== '' || !neverEmpty) {
            seen('accTitle', text, line, lost, scopes[0]);
          }
          continue;
        }
        const ad = accDescrRe.exec(raw);
        if (ad !== null) {
          const text = accDescrText(lines, i, ad[1]);
          if (text !== '' || !neverEmpty) {
            seen('accDescr', text, line, lost, scopes[0]);
          }
        }
      }
      if (scanAccDescr(accState, lines, i, false, anyCase) !== null) continue;
      if (flow || agentflow) {
        const quotes = countQuotes(raw);
        if (inString) {
          if (quotes % 2 === 1) inString = false;
          continue;
        }
        if (quotes % 2 === 1) inString = true;
      }
      if (title) {
        const t = titleRe.exec(raw);
        if (t !== null) {
          seen('title', t[1].trim(), line, 'the earlier title is not drawn');
          continue;
        }
      }
      if (flow || agentflow) {
        if (
          (flow && SUBGRAPH_OPEN_RE.test(raw)) ||
          (agentflow && FLOW_OPEN_RE.test(raw))
        ) {
          scopes.push(new Map());
        } else if (END_RE.test(raw)) {
          if (scopes.length > 1) scopes.pop();
        } else if (scopes.length > 1) {
          const where = flow ? 'subgraph' : 'flow';
          direction(raw, line, `the earlier one is ignored for this ${where}`);
        }
      } else if (state) {
        if (inNote) {
          inNote = !STATE_NOTE_END_RE.test(raw);
        } else if (STATE_NOTE_OPEN_RE.test(raw)) {
          inNote = true;
        } else if (STATE_OPEN_RE.test(raw)) {
          scopes.push(new Map());
        } else if (BLOCK_CLOSE_RE.test(raw)) {
          if (scopes.length > 1) scopes.pop();
        } else if (STATE_REGION_RE.test(raw)) {
          scopes[scopes.length - 1].delete('direction');
        } else {
          direction(raw, line, 'the earlier one is ignored');
        }
      } else if (topDirection) {
        if (er && SUBGRAPH_OPEN_RE.test(raw)) scopes.push(new Map());
        else if (er && END_RE.test(raw)) {
          if (scopes.length > 1) scopes.pop();
        } else if (braces === 0) {
          direction(raw, line, 'the earlier one is ignored');
        }
        // An ER relationship's cardinality (`||--o{`) is not a block.
        const relationship = er && /--|\.\./.test(raw);
        if (!relationship) braces = Math.max(0, braces + braceDelta(raw));
      } else if (base === 'block') {
        if (BLOCK_OPEN_RE.test(raw)) scopes.push(new Map());
        else if (END_RE.test(raw)) {
          if (scopes.length > 1) scopes.pop();
        } else {
          const c = COLUMNS_RE.exec(raw);
          if (c !== null) {
            seen(
              'columns',
              c[1],
              line,
              'the earlier one is ignored for this block',
            );
          }
        }
      } else if (axes) {
        const a = AXIS_RE.exec(raw);
        if (a === null) continue;
        const xychart = base === 'xychart';
        const parts = (xychart ? xyAxisParts : quadrantAxisParts)(a[2]);
        const before = axisBefore.get(a[1]);
        if (before === undefined) {
          axisBefore.set(a[1], { line, parts });
          continue;
        }
        if (axisLoses(xychart, before.parts, parts)) {
          findings.push({
            message: `\`${a[1]}\` is set again (before on line ${fileLine(before.line)}): mermaid keeps only the last one, so ${parts.second === '' ? 'the earlier text' : 'the earlier axis'} is not drawn. Keep one.`,
            line,
          });
        }
        // What the earlier one set and this one leaves alone still stands.
        axisBefore.set(a[1], {
          line,
          parts:
            parts.second === ''
              ? { ...parts, second: before.parts.second }
              : parts,
        });
      } else if (base === 'gantt') {
        const g = GANTT_SETTING_RE.exec(raw);
        const setting = GANTT_SETTINGS[g?.[1].toLowerCase() ?? ''];
        if (g !== null && setting !== undefined) {
          seen(setting[0], g[2].trim(), line, setting[1]);
        }
      } else if (base === 'radar') {
        if (!RADAR_OPTIONS_RE.test(raw)) continue;
        for (const option of raw.split(',')) {
          const o = RADAR_OPTION_RE.exec(option.trim());
          if (o !== null) seen(o[1], o[2], line, 'the earlier one is not used');
        }
      } else if (base === 'wardley') {
        const evolve = wardleyEvolve(raw);
        if (evolve !== null) {
          const { name, target } = evolve;
          if (evolvable?.has(name)) {
            const lost = 'the earlier target is not drawn';
            seen(`evolve ${name}`, target, line, lost);
          }
          continue;
        }
        const w = WARDLEY_SETTING_RE.exec(raw);
        if (w === null) continue;
        const value = w[2].replace(/\s+/g, '');
        if (w[1] !== 'annotations') {
          seen(
            w[1],
            value,
            line,
            w[1] === 'size'
              ? 'the earlier size is not used'
              : 'the earlier stages are not drawn',
          );
          continue;
        }
        const first = scopes[0].get('annotations');
        if (first === undefined) scopes[0].set('annotations', { line, value });
        else if (first.value !== value) {
          findings.push({
            message: `\`annotations\` is set again (before on line ${fileLine(first.line)}): mermaid keeps only the first one, so this one is ignored. Keep one.`,
            line,
          });
        }
      }
    }
    return findings;
  },
};

/**
 * The lines that start a statement, below the header. Left out, as
 * `direction-text-drops-line` leaves them out: a comment, an `accDescr`
 * block, and a line mermaid reads in another lexer state (a flowchart
 * label's second line, a class or namespace body, an ER entity's
 * attributes, a state note that runs to `end note`).
 */
function* statementLines(
  type: string,
  lines: string[],
  headerLine: number,
): Generator<{ raw: string; line: number }> {
  const base = stripHeaderColon(type).replace(/-beta$/, '');
  const bodies = base === 'flowchart-elk' ? 'flow' : bodyFamily(type);
  const anyCase = ACC_ANY_CASE.has(base);
  const acc: AccDescrState = { open: false };
  let inString = false;
  let braceDepth = 0;
  let inNote = false;
  for (let i = headerLine; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    if (scanAccDescr(acc, lines, i, false, anyCase) !== null) continue;
    if (!inString && braceDepth === 0 && !inNote) yield { raw, line: i + 1 };
    if (bodies === 'flow') {
      if (countQuotes(raw) % 2 === 1) inString = !inString;
    } else if (bodies === 'class') {
      braceDepth = Math.max(0, braceDepth + braceDelta(raw));
    } else if (bodies === 'er') {
      braceDepth = Math.max(0, braceDepth + erBraceDelta(raw));
    } else if (bodies === 'state') {
      if (inNote) inNote = !STATE_NOTE_END_RE.test(raw);
      else inNote = STATE_NOTE_OPEN_RE.test(raw);
    }
  }
}

const BLANK_ACC_ANY_CASE_RE = new RegExp(BLANK_ACC_RE.source, 'i');
/**
 * A `title` with nothing after it, not even a blank, in the types whose lexer
 * then reads the next line as its text. With a blank after it, the title is
 * empty.
 */
const BLANK_TITLE_RE: Record<string, RegExp> = {
  sequenceDiagram: /^\s*title:?\r?$/i,
  gantt: /^\s*title\r?$/i,
  journey: /^\s*title\r?$/i,
  timeline: /^\s*title\r?$/i,
};

/**
 * An `accTitle:` or `accDescr:` with no text, and in four types a bare
 * `title`. The lexer skips blanks, line breaks included, before it reads the
 * text, so the next statement becomes the text and is not drawn. Comments
 * between the two change nothing, and nor do blank lines, bar after a
 * `title`: it takes the line below it or none. An agentflow takes a comment
 * as the text, which loses nothing.
 */
export const blankTextTakesLine: Rule = {
  id: 'blank-text-takes-line',
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const acc = base.startsWith('C4') || ACC_NEVER_EMPTY.has(base);
    if (!acc) return [];
    const accRe = ACC_ANY_CASE.has(base) ? BLANK_ACC_ANY_CASE_RE : BLANK_ACC_RE;
    const titleRe = BLANK_TITLE_RE[base];
    const findings: RuleFinding[] = [];
    let taken = 0;
    for (const { raw, line } of statementLines(block.type, lines, headerLine)) {
      if (line <= taken) continue;
      const m = accRe.exec(raw);
      if (m === null && !titleRe?.test(raw)) continue;
      const at = blankTextLine(lines, line - 1, base === 'agentflow');
      if (at === undefined) continue;
      const next = at + 1;
      // A directive line reads as a blank one.
      const apart = next > line + 1 && /^\s*(?:%%\{|$)/.test(lines[next - 2]);
      if (m === null && apart) continue;
      taken = next;
      const keyword = m === null ? raw.trim() : `${m[1]}:`;
      findings.push({
        message: `\`${keyword}\` has no text, so mermaid takes the next statement, on line ${fileLine(next)}, as its text and does not draw it. Write the text after \`${keyword}\`, or delete the line.`,
        line,
      });
    }
    return findings;
  },
};

/** One option of an item, as written: `fill:#f00`, `id: "a"`, `$bgColor="red"`. */
interface Option {
  key: string;
  value: string;
}

/**
 * A `style`, `classDef` or `linkStyle` statement. Captures [1]=the keyword,
 * [2]=what it styles, comma-separated, [3]=the properties.
 */
const STYLE_STATEMENT_RE =
  /^\s*(style|classDef|linkStyle)[ \t]+([^\s,]+(?:[ \t]*,[ \t]*[^\s,]+)*)[ \t]+([^\r]*)/;
/** `linkStyle`'s curve, before the properties; [1]=its name. */
const INTERPOLATE_RE = /^interpolate[ \t]+([^\s,]+)[ \t]*/;

/**
 * The `name:value` pairs of a comma-separated list. A comma inside
 * parentheses or after a `\` belongs to its value (`rgb(1,2,3)`).
 */
function styleOptions(text: string): Option[] {
  const options: Option[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    if (i < text.length && (c !== ',' || depth > 0)) continue;
    const part = text.slice(start, i);
    start = i + 1;
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const key = part.slice(0, colon).trim();
    if (!/^[\w-]+$/.test(key)) continue;
    options.push({
      key,
      value: part
        .slice(colon + 1)
        .trim()
        .replace(/;$/, '')
        .trimEnd(),
    });
  }
  return options;
}

const unquoted = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, '$2');

const GIT_COMMIT_RE = /^\s*(?:commit|merge|cherry-pick)(?=\s)/;
/** A quoted string, a comment, or an option; [1]=its key, [2]=its value. */
const GIT_OPTION_RE =
  /"[^"]*"|'[^']*'|%%.*|(?<![\w-])(id|msg|type)[ \t]*:[ \t]*("[^"]*"|'[^']*'|[^\s"']+)/g;
/** A quadrant point's own styles; [1]=what follows its coordinates. */
const QUADRANT_POINT_STYLE_RE = /^[^[\]]*:[ \t]*\[[^\]]*\]([^\r]*)/;
const TREEVIEW_DECORATION_RE = /"[^"]*"|##.*|(:::)([\w-]+)|(icon)\(([^()]*)\)/g;
/** A usecase element's metadata on one line; [1]=what the braces hold. */
const USECASE_META_RE = /@\{([^{}]*)\}/;
/** A quoted string, or a C4 argument by name; [1]=its name, [2]=its value. */
const C4_NAMED_ARG_RE = /(\$\w+)\s*=\s*("[^"]*"|[^\s",)]+)|"[^"]*"/g;

/** The options on one line of a type, in order. */
function lineOptions(base: string, raw: string): Option[] {
  const pairs = (re: RegExp, text: string): Option[] =>
    [...text.matchAll(re)]
      .map((m) => m.slice(1).filter((g) => g !== undefined))
      .filter((g) => g.length === 2)
      .map(([key, value]) => ({ key, value: unquoted(value) }));
  if (base.startsWith('C4')) return pairs(C4_NAMED_ARG_RE, raw);
  if (base === 'gitGraph') {
    return GIT_COMMIT_RE.test(raw)
      ? pairs(GIT_OPTION_RE, raw).map((o) => ({ ...o, key: `${o.key}:` }))
      : [];
  }
  if (base === 'treeView') {
    return pairs(TREEVIEW_DECORATION_RE, raw).map((o) =>
      o.key === 'icon' ? { ...o, key: 'icon(...)' } : o,
    );
  }
  const statement = STYLE_STATEMENT_RE.exec(raw);
  if (statement !== null) {
    if (!STYLED_TYPES.has(base)) return [];
    return styleOptions(statement[3].replace(INTERPOLATE_RE, ''));
  }
  if (base === 'quadrantChart') {
    return styleOptions(QUADRANT_POINT_STYLE_RE.exec(raw)?.[1] ?? '');
  }
  if (base === 'usecase') {
    return styleOptions(
      USECASE_META_RE.exec(raw)?.[1].replace(/["']/g, '') ?? '',
    );
  }
  return [];
}

/** Types whose `style`, `classDef` or `linkStyle` properties mermaid draws. */
const STYLED_TYPES = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'swimlane',
  'agentflow',
  'classDiagram',
  'classDiagram-v2',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'requirementDiagram',
  'block',
  'treemap',
  'quadrantChart',
  'usecase',
  'venn',
]);

const REQUIREMENT_OPEN_RE = /^\s*\w+[ \t][^{}]*\{[ \t]*\r?$/;
const REQUIREMENT_FIELD_RE =
  /^\s*(id|text|risk|verifymethod|type|docref)[ \t]*:([^\r]*)/i;
/** A mindmap line that decorates the node above it: `:::hot`, `::icon(x)`. */
const MINDMAP_DECORATION_RE = /^\s*(:::|::icon(?=\())([^\r]*)/;

/**
 * An option written twice on one item with two values. mermaid keeps one and
 * says nothing: the last of a git commit's `id:`, `msg:` or `type:` (its
 * `tag:`s add up), of a property in a `style`, `classDef`, `linkStyle` or
 * quadrant point, of a C4 `$argument`, of a tree view or mindmap node's
 * class or icon and of a key in a usecase `@{ ... }`; the first of a
 * requirement's or element's fields.
 */
export const repeatedOption: Rule = {
  id: 'repeated-option',
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const findings: RuleFinding[] = [];
    // Of the requirement block or mindmap node the scan is in.
    const written = new Map<string, { line: number; value: string }>();
    for (const { raw, line } of statementLines(block.type, lines, headerLine)) {
      if (base === 'requirementDiagram') {
        const field = REQUIREMENT_FIELD_RE.exec(raw);
        if (field === null) {
          if (REQUIREMENT_OPEN_RE.test(raw)) written.clear();
        } else {
          const key = field[1].toLowerCase();
          const value = unquoted(field[2]);
          const first = written.get(key);
          if (first === undefined) written.set(key, { line, value });
          else if (first.value !== value) {
            findings.push({
              message: `\`${field[1]}\` is set again in this block (before on line ${fileLine(first.line)}): mermaid keeps only the first one, so this one is ignored. Keep one.`,
              line,
            });
          }
          continue;
        }
      } else if (base === 'mindmap') {
        const decoration = MINDMAP_DECORATION_RE.exec(raw);
        if (decoration === null) {
          if (raw.trim() !== '') written.clear();
          continue;
        }
        const value = decoration[2].trim();
        const before = written.get(decoration[1]);
        written.set(decoration[1], { line, value });
        if (before !== undefined && before.value !== value) {
          findings.push({
            message: `\`${decoration[1]}\` is written again for the same node (before on line ${fileLine(before.line)}): mermaid keeps only the last one, so the earlier one is ignored. Keep one${decoration[1] === ':::' ? ', with every class in it' : ''}.`,
            line,
          });
        }
        continue;
      }
      const seen = new Map<string, string>();
      const reported = new Set<string>();
      for (const { key, value } of lineOptions(base, raw)) {
        const before = seen.get(key);
        seen.set(key, value);
        if (before === undefined || before === value || reported.has(key)) {
          continue;
        }
        reported.add(key);
        findings.push({
          message: `\`${key}\` is written twice in this statement: mermaid keeps only the last one, so the first is ignored. Keep one.`,
          line,
        });
      }
    }
    return findings;
  },
};

/**
 * The statements whose second use for one target replaces the first whole,
 * by type. In every other type, and for the other statements, mermaid merges
 * the two.
 */
const REPLACED_STYLES: Record<string, string> = {
  flowchart: 'linkStyle',
  'flowchart-elk': 'linkStyle',
  graph: 'linkStyle',
  swimlane: 'linkStyle',
  agentflow: 'linkStyle',
  block: 'style',
  stateDiagram: 'style',
  'stateDiagram-v2': 'style',
  quadrantChart: 'classDef',
  usecase: 'classDef',
};

/** The most properties a message lists. */
const LISTED_MAX = 3;

/** `a`, `b` and `c`, each in code style, cut after a few. */
function codeList(names: string[]): string {
  const shown = names.slice(0, LISTED_MAX).map((n) => `\`${clipName(n)}\``);
  if (names.length > shown.length) return `${shown.join(', ')} and more`;
  const last = shown.pop() ?? '';
  return shown.length === 0 ? last : `${shown.join(', ')} and ${last}`;
}

/**
 * A `linkStyle` for a link that has one (a block or state `style`, a quadrant
 * or usecase `classDef`), where the later statement replaces the earlier one
 * whole: a property only the earlier one sets is not applied. A later one
 * that sets them all loses nothing and is left alone. A `linkStyle` with
 * `interpolate` and no property changes the curve and keeps the rest.
 */
export const styleReplaced: Rule = {
  id: 'style-replaced',
  appliesTo: (block) =>
    stripHeaderColon(block.type).replace(/-beta$/, '') in REPLACED_STYLES,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const keyword = REPLACED_STYLES[base];
    const findings: RuleFinding[] = [];
    interface Styled {
      line: number;
      names: Set<string>;
      curve: boolean;
    }
    const styled = new Map<string, Styled>();
    for (const { raw, line } of statementLines(block.type, lines, headerLine)) {
      const m = STYLE_STATEMENT_RE.exec(raw);
      if (m === null || m[1] !== keyword) continue;
      const curve = keyword === 'linkStyle' && INTERPOLATE_RE.test(m[3]);
      const names = new Set(
        styleOptions(curve ? m[3].replace(INTERPOLATE_RE, '') : m[3]).map(
          (o) => o.key,
        ),
      );
      const now: Styled = { line, names, curve };
      // A curve alone keeps the properties: one shared entry for each earlier
      // statement, since a copy for each link would cost links times names.
      const curved = new Map<Styled, Styled>();
      let reported = false;
      const compared = new Set<Styled>();
      for (const id of new Set(m[2].split(',').map((t) => t.trim()))) {
        const before = styled.get(id);
        if (curve && names.size === 0 && before !== undefined) {
          const kept = curved.get(before) ?? { ...before, curve };
          curved.set(before, kept);
          styled.set(id, kept);
          continue;
        }
        styled.set(id, now);
        // One finding per statement, and one look at each earlier statement:
        // a list of links would otherwise cost its length times theirs.
        if (before === undefined || reported || compared.has(before)) continue;
        compared.add(before);
        // Stops once it has more than a message lists: a long statement is
        // then not read again in full for each later one that restyles a link
        // of it.
        const lost: string[] = [];
        for (const name of before.names) {
          if (!names.has(name)) lost.push(name);
          if (lost.length > LISTED_MAX) break;
        }
        if (before.curve && !curve) lost.push('interpolate');
        if (lost.length === 0) continue;
        reported = true;
        findings.push({
          message: `\`${keyword} ${clipName(id)}\` is written again (before on line ${fileLine(before.line)}): mermaid keeps only the last statement, so ${codeList(lost)} from the earlier one ${lost.length === 1 ? 'is' : 'are'} not applied. Put every property in one statement.`,
          line,
        });
      }
    }
    return findings;
  },
};

/** A subgraph or flow with an id; [1]=the id, [2]=its title, if any. */
const TITLED_CONTAINER_RE = new RegExp(
  String.raw`^\s*(?:subgraph|flow)[ \t]+([${ID_CHARS}][${ID_CHARS}-]*)[ \t]*(?:\[([^\]]*)\][ \t]*)?(?:;[ \t]*)?\r?$`,
);
/** A block diagram's styling lines, which hold no label. */
const BLOCK_STYLE_RE = /^\s*(?:classDef|class|style)\b/;
/** Any other text in quotes, or a block with a label; [1]=its id, [2]=the label. */
const BLOCK_LABEL_RE = new RegExp(
  String.raw`"[^"]*"|(?<![${ID_CHARS}])([${ID_CHARS}]+)(?:<\[|>|[[({]{1,3}[/\\]?)[ \t]*"([^"]*)"`,
  'g',
);
/** A class diagram's namespace; [1]=its name, [2]=its label, if any. */
const NAMESPACE_RE =
  /^\s*namespace[ \t]+(`[^`]*`|[^\s{[`]+)[ \t]*(?:\[[ \t]*"([^"]*)"[ \t]*\][ \t]*)?\{/;

/** A label given to `name`; `key` tells what it names from the rest. */
type Label = {
  key: string | number;
  name: string;
  label: string;
  line: number;
};

/** Every label a block diagram gives a block, in order. */
function* blockLabels(lines: string[], headerLine: number): Generator<Label> {
  let inString = false;
  for (let i = Math.max(headerLine - 1, 0); i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    // A label that runs over the line break is passed over.
    const runsOn = countQuotes(raw) % 2 === 1;
    const whole = !inString && !runsOn;
    if (runsOn) inString = !inString;
    if (!whole || BLOCK_STYLE_RE.test(raw)) continue;
    for (const m of raw.matchAll(BLOCK_LABEL_RE)) {
      // mermaid takes a label that is the id for none.
      if (m[1] === undefined || m[1] === m[2]) continue;
      yield { key: m[1], name: m[1], label: m[2], line: i + 1 };
    }
  }
}

/**
 * Every label a class diagram gives a namespace. `A.B` and a `B` inside `A`
 * are one namespace, so each gets a number, found by its parent's number and
 * its own name: the full name, spelled out at every depth, is quadratic.
 */
function* namespaceLabels(
  lines: string[],
  headerLine: number,
): Generator<Label> {
  const acc: AccDescrState = { open: false };
  const numbers = new Map<string, number>();
  const numberOf = (parent: number, name: string) => {
    let at = parent;
    for (const part of name.split('.')) {
      const key = `${at} ${part}`;
      const known = numbers.get(key) ?? numbers.size + 1;
      numbers.set(key, known);
      at = known;
    }
    return at;
  };
  // The namespace each open brace stands in; 0 is the diagram.
  const open = [0];
  for (let i = headerLine; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    if (scanAccDescr(acc, lines, i, false) !== null) continue;
    const m = NAMESPACE_RE.exec(raw);
    let inside = open[open.length - 1];
    if (m !== null) {
      const name = m[1].replace(/`/g, '');
      inside = numberOf(inside, name);
      if (m[2] !== undefined) {
        yield { key: inside, name, label: m[2], line: i + 1 };
      }
    }
    for (const c of raw.replace(/"[^"]*"/g, '')) {
      if (c === '{') open.push(inside);
      else if (c === '}' && open.length > 1) {
        open.pop();
        inside = open[open.length - 1];
      }
    }
  }
}

/** An event model's data block; [1]=its name. */
const EVENT_DATA_RE =
  /^\s*data[ \t]+([^\s{`]+)[ \t]*(?:`[^`]*`[ \t]*)?\{[ \t]*\r?$/;

/**
 * A name, title or data block given again to something that has one, where
 * mermaid keeps the first and says nothing: an ER entity's alias, a
 * subgraph's title (its id, when the first header gives no title) and an
 * event model's `data` block. An agentflow flow keeps the last title instead,
 * and so do a block and a class diagram's namespace with their labels.
 * The same text again loses nothing and is left alone.
 */
export const redeclarationIgnored: Rule = {
  id: 'redeclaration-ignored',
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const er = base === 'erDiagram';
    const agentflow = base === 'agentflow';
    const flow =
      agentflow ||
      base === 'flowchart' ||
      base === 'flowchart-elk' ||
      base === 'graph' ||
      base === 'swimlane';
    const findings: RuleFinding[] = [];
    const first = new Map<string, { line: number; value: string }>();
    const open: string[] = [];
    const again = (what: string, line: number, before: number, kept: string) =>
      findings.push({
        message: `${what} again (before on line ${fileLine(before)}): mermaid keeps only the ${kept}. Keep one.`,
        line,
      });
    if (base === 'eventmodeling') {
      for (let i = headerLine; i < lines.length; i++) {
        const m = EVENT_DATA_RE.exec(lines[i]);
        if (m === null) continue;
        const line = i + 1;
        const start = i + 1;
        while (i + 1 < lines.length && !/^\s*\}/.test(lines[i + 1])) i++;
        const value = lines.slice(start, i + 1).join('\n');
        // An empty one gives way to the next.
        if (value.trim() === '') continue;
        const before = first.get(m[1]);
        if (before === undefined) first.set(m[1], { line, value });
        else if (before.value !== value) {
          again(
            `the data block \`${m[1]}\` is written`,
            line,
            before.line,
            'first one, so this one is ignored',
          );
        }
      }
      return findings;
    }
    const labels =
      base === 'block'
        ? blockLabels(lines, headerLine)
        : base === 'classDiagram' || base === 'classDiagram-v2'
          ? namespaceLabels(lines, headerLine)
          : null;
    if (labels !== null) {
      const given = new Map<Label['key'], { line: number; value: string }>();
      for (const { key, name, label, line } of labels) {
        const before = given.get(key);
        given.set(key, { line, value: label });
        // A blank label is no text to lose.
        if (before === undefined || before.value.trim() === '') continue;
        if (before.value === label) continue;
        again(
          `the ${base === 'block' ? 'block' : 'namespace'} \`${clipName(name)}\` is given a label`,
          line,
          before.line,
          'last one, so the earlier label is not drawn',
        );
      }
      return findings;
    }
    if (!er && !flow) return [];
    for (const { raw, line } of statementLines(block.type, lines, headerLine)) {
      if (er) {
        const m = ER_ALIAS_RE.exec(raw);
        if (m === null) continue;
        const id = unquoted(m[1]);
        const value = unquoted(m[2]);
        const before = first.get(id);
        if (before === undefined) first.set(id, { line, value });
        else if (before.value !== value) {
          again(
            `the entity \`${id}\` is given an alias`,
            line,
            before.line,
            'first one, so this one is ignored',
          );
        }
        continue;
      }
      if (END_RE.test(raw)) {
        open.pop();
        continue;
      }
      if (!(agentflow ? FLOW_OPEN_RE : SUBGRAPH_OPEN_RE).test(raw)) continue;
      const m = TITLED_CONTAINER_RE.exec(raw);
      open.push(m?.[1] ?? '');
      if (m === null) continue;
      const id = m[1];
      const given = m[2] === undefined ? undefined : unquoted(m[2]);
      const before = first.get(id);
      if (before === undefined) {
        // An agentflow flow takes a later title, so none is lost before it.
        if (given !== undefined || !agentflow) {
          first.set(id, { line, value: given ?? id });
        }
        continue;
      }
      if (given === undefined || given === before.value) continue;
      // Inside itself: mermaid makes one container of the two.
      if (open.indexOf(id) !== open.length - 1) continue;
      again(
        `the ${agentflow ? 'flow' : 'subgraph'} \`${id}\` is given a title`,
        line,
        before.line,
        agentflow
          ? 'last one, so the earlier title is not drawn'
          : 'first one, so this title is not drawn',
      );
      if (agentflow) first.set(id, { line, value: given });
    }
    return findings;
  },
};
