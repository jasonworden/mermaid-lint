import { caseSlips } from '../../fix.js';
import { describeMisplacedFrontmatter } from '../../header.js';
import { host } from '../../host.js';
import {
  type AccDescrState,
  DIRECTION_RE,
  isFlowchartOrGraph,
  isGantt,
  mayDeclareNodes,
  nodeDeclarations,
  scanAccDescr,
} from '../helpers.js';
import { stripHeaderColon } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * Mermaid only honors frontmatter that opens the body, so anything before it —
 * a `%%` comment or even a blank line — disables the block.
 *
 * Whether the parser notices depends on the grammar. Through mermaid 11 none
 * did: `mermaid.parse` preprocessed twice and recovered, so only the render
 * failed. mermaid 12 parses once, and every jison grammar now rejects the
 * stray `---`; the Langium ones (pie, gitGraph, packet, architecture, radar,
 * eventmodeling, wardley) still accept it and still fail to render. So this
 * rule remains the only report for those, and `validateBlock` drops its
 * finding where the parser has already reported the same defect.
 *
 * `appliesTo` is a type check rather than a scan. Since #132 taught
 * `locateHeader` to skip a leading, terminated frontmatter block, a well-formed
 * frontmatter diagram types as its real keyword; `'---'` is left meaning
 * "frontmatter present but misplaced or unterminated" and nothing else.
 *
 * `headerLine === 1` is the unterminated case — nothing precedes the `---`, and
 * the parser already rejects it with "Diagrams beginning with --- are not
 * valid", so staying silent here avoids double-reporting the same body.
 *
 * Note that a `%% mermaid-lint-disable-next-line` above the frontmatter would
 * suppress this finding while itself being the content that breaks the render.
 * The escape hatch that actually works is a file-scope
 * `<!-- mermaid-lint-disable-file -->` directive, which lives outside the body.
 *
 * mermaid 13 reads frontmatter that only comments or blank lines precede, and
 * draws the diagram with its title and config, so there the rule is a
 * portability check and off by default (`offByDefaultOn` in `rules.ts`). The
 * semantic pass has already blanked the block and retyped the diagram below
 * it on 13, so the rule reads the `---` line from `misplacedFrontmatterLine`
 * there, and says what goes wrong on an older mermaid instead. An unterminated
 * block is not blanked, and 13 rejects it itself.
 *
 * @see https://github.com/jasonworden/mermaid-lint/issues/123
 */
export const frontmatterMustBeFirst: Rule = {
  id: 'frontmatter-must-be-first',
  // On mermaid 13 the block has the type below the frontmatter, so the check
  // is `misplacedFrontmatterLine` in `evaluate`.
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, major, misplacedFrontmatterLine }) => {
    if (major >= 13) {
      if (misplacedFrontmatterLine === undefined) return [];
      return [
        {
          message:
            'frontmatter is not the first thing in the diagram; mermaid 13 reads it, but mermaid 12 and older do not. Move the `---` block to the top if the diagram must render on an older mermaid.',
          line: misplacedFrontmatterLine,
        },
      ];
    }
    if (block.type !== '---') return [];
    // Nothing precedes the `---`: unterminated frontmatter, already a syntax
    // error. Reporting it here would say the same thing twice.
    if (headerLine === 1) return [];

    const { cause, remedy } = describeMisplacedFrontmatter(lines, headerLine);

    return [
      {
        message: `YAML frontmatter must open the diagram, but ${cause}. Mermaid only strips frontmatter at the very start of a body, so the diagram fails to render — ${remedy}.`,
        line: headerLine,
      },
    ];
  },
};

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
const STATE_OPEN_RE = /^\s*state\s+.*\{\s*(?:%%.*)?\r?$/;
const BLOCK_CLOSE_RE = /^\s*\}/;
/** A state note whose text runs on to `end note`. */
const STATE_NOTE_OPEN_RE = /^\s*note\s+(?:left|right)\s+of\s+[^:]+$/;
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
    .replace(/%%.*$/, '')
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
const CLASS_RELATION_RE = /^\s*\S.*(?:-{2}|\.{2}).*\S\s*$/;
/** A class member line, `Name : member`. */
const CLASS_MEMBER_LINE_RE = /^\s*([A-Za-z_][\w-]*)\s*:/;

/**
 * mermaid takes a `%%` comment only on a line of its own. After a
 * statement whose text runs to the end of the line, it is text: mermaid
 * draws it as part of a sequence message, a participant alias, a class
 * member or relation label, a state label or note, a mindmap or kanban
 * node, a journey or timeline line, a gantt title or section, and so on
 * (`TRAILING_COMMENT_READERS`). After a class relation with no label it
 * joins the next line too: `Animal <|-- Duck %% c` above `Cat : +int age`
 * draws a class "DuckCat". mermaid 12 and 13 do the same.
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
 * A word mermaid 12 and 13 read in one case only, written in another:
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
const ID_WORD_RE = /\w[\w-]*/g;
const PLAIN_ID_RE = /^\w[\w-]*$/;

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
      if (/^[ox]\w/.test(id)) yield id.slice(1);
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
    const refs: { line: number; form: TargetForm; ids: string[] }[] = [];
    const words = new Set<string>();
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
            ids: m[1].split(',').map((id) => id.trim()),
          };
          break;
        }
      }
      if (ref !== undefined) refs.push(ref);
      else for (const w of idWords(raw)) words.add(w);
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
      // Not `extractEdges`: it is slow on a long line of dashes, and the
      // test against mermaid's model finds every id in `idWords` already.
      for (const raw of lines) {
        if (!mayDeclareNodes(raw)) continue;
        for (const { id } of nodeDeclarations(raw)) words.add(id);
      }
    }
    // A target mermaid creates is there for every other statement.
    const withCreated = new Set(words);
    for (const r of refs) {
      if (r.form.creates) for (const id of r.ids) withCreated.add(id);
    }
    const findings: RuleFinding[] = [];
    for (const { line, form, ids } of refs) {
      const known = form.creates ? words : withCreated;
      for (const id of ids) {
        if (!PLAIN_ID_RE.test(id) || known.has(id)) continue;
        if (form.keyword === 'class' && id === 'default') continue;
        findings.push({
          message: `\`${form.keyword}\` names no ${family.noun} "${id}"${form.effect(family.noun, id)}. Check the spelling, or declare it.`,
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
]);

const ACC_TITLE_RE = /^\s*accTitle[ \t]*:([^\r]*)/;
const ACC_DESCR_RE = /^\s*accDescr(?=[ \t]*[:{]|[ \t]*\r?$)([^\r]*)/;
const TITLE_RE = /^\s*title(?=[ \t]|\r?$)([^\r]*)/;
/**
 * The title forms other than `title Text`, by type, as mermaid 12 and 13 read
 * them: a sequence diagram's `title: Text` draws "Text", and a quadrant
 * chart's `title: Text` or `title:Text` draws the colon too. Elsewhere a
 * `title:` is something else (a journey task, a timeline period) or rejected.
 */
const TITLE_FORMS: Record<string, RegExp> = {
  sequenceDiagram: /^\s*title(?=[ \t:]|\r?$):?([^\r]*)/,
  quadrantChart: /^\s*title(?=[ \t:]|\r?$)([^\r]*)/,
};
const DIRECTION_STATEMENT_RE =
  /^\s*direction[ \t]+(TB|TD|BT|RL|LR)[ \t]*(?:;[ \t]*)?\r?$/;
const COLUMNS_RE = /^\s*columns[ \t]+([^\s;]+)/;
const BLOCK_OPEN_RE = /^\s*block(?::|[ \t]*\r?$)/;
const AXIS_RE = /^\s*([xy]-axis)(?![\w-])([^\r]*)/;
const AXIS_FORMAT_RE = /^\s*axisFormat(?![\w-])([^\r]*)/i;
const INIT_DIRECTIVE_RE = /^\s*%%\{\s*(?:init|initialize)\s*:/;
const END_RE = /^\s*end[ \t]*(?:;[ \t]*)?\r?$/;

/**
 * An `accDescr`'s text, to compare two: what follows the keyword, and for a
 * `{` block every line up to its `}`.
 */
function accDescrText(lines: string[], i: number, rest: string): string {
  let text = rest.trim();
  const block =
    text.includes('{') ||
    (text === '' && (lines[i + 1] ?? '').trim().startsWith('{'));
  if (!block) return text;
  for (let n = i + 1; n < lines.length && !text.includes('}'); n++) {
    text += `\n${lines[n].trim()}`;
  }
  return text;
}

/**
 * The keys that appear twice in one object of a JSON text, in order, with
 * where the second one starts. A scan of strings and braces, not a parser:
 * it stops at the first thing it cannot read.
 */
function duplicateJsonKeys(text: string): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  const objects: (Set<string> | null)[] = [];
  let pending: { key: string; at: number } | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      let s = '';
      for (i++; i < text.length && text[i] !== '"'; i++) {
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
 * A statement written twice where mermaid 12 and 13 keep only the last one,
 * silently: `accTitle`, `accDescr` and a drawn `title`; a second `direction`
 * in one subgraph or agentflow flow, or at the top of a class or ER
 * diagram; a second `columns` in one block; a second xychart or quadrant
 * `x-axis`/`y-axis`; a second gantt `axisFormat`; and a key written twice in
 * one object of an `%%{init: ...}%%` directive (JSON keeps the last). The
 * same text twice loses nothing and is left alone. A gantt `dateFormat` has
 * a rule of its own, `gantt-date-format-replaced`: it re-reads every task.
 */
export const settingReplaced: Rule = {
  id: 'setting-replaced',
  appliesTo: () => true,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const acc = ACC_TYPES.has(base);
    const title = TITLE_TYPES.has(base) || base.startsWith('C4');
    const flow =
      base === 'flowchart' || base === 'graph' || base === 'swimlane';
    const agentflow = base === 'agentflow';
    const topDirection =
      base === 'classDiagram' ||
      base === 'classDiagram-v2' ||
      base === 'erDiagram';
    const axes = base === 'xychart' || base === 'quadrantChart';
    const findings: RuleFinding[] = [];
    // Per scope: the setting's first line and value. Scope 0 is the diagram.
    const scopes: Map<string, { line: number; value: string }>[] = [new Map()];
    const accState: AccDescrState = { open: false };
    let braces = 0;
    let inString = false;

    const seen = (key: string, value: string, line: number, lost: string) => {
      const scope = scopes[scopes.length - 1];
      const before = scope.get(key);
      scope.set(key, { line, value });
      if (before === undefined || before.value === value) return;
      findings.push({
        message: `\`${key}\` is set again (before on line ${fileLine(before.line)}): mermaid keeps only the last one, so ${lost}. Keep one.`,
        line,
      });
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
        const at = ACC_TITLE_RE.exec(raw);
        if (at !== null) {
          seen(
            'accTitle',
            at[1].trim(),
            line,
            'the earlier one is never read out',
          );
          continue;
        }
        const ad = ACC_DESCR_RE.exec(raw);
        if (ad !== null) {
          seen(
            'accDescr',
            accDescrText(lines, i, ad[1]),
            line,
            'the earlier one is never read out',
          );
        }
      }
      if (scanAccDescr(accState, lines, i, false) !== null) continue;
      if (flow || agentflow) {
        const quotes = countQuotes(raw);
        if (inString) {
          if (quotes % 2 === 1) inString = false;
          continue;
        }
        if (quotes % 2 === 1) inString = true;
      }
      if (title) {
        const t = (TITLE_FORMS[base] ?? TITLE_RE).exec(raw);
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
          const d = DIRECTION_STATEMENT_RE.exec(raw);
          const where = flow ? 'subgraph' : 'flow';
          if (d !== null) {
            seen(
              'direction',
              d[1],
              line,
              `the earlier one is ignored for this ${where}`,
            );
          }
        }
      } else if (topDirection) {
        const d = braces === 0 ? DIRECTION_STATEMENT_RE.exec(raw) : null;
        if (d !== null) {
          seen('direction', d[1], line, 'the earlier one is ignored');
        }
        // An ER relationship's cardinality (`||--o{`) is not a block.
        const relationship = base === 'erDiagram' && /--|\.\./.test(raw);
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
        if (a !== null) {
          seen(a[1], a[2].trim(), line, 'the earlier axis is not drawn');
        }
      } else if (base === 'gantt') {
        const f = AXIS_FORMAT_RE.exec(raw);
        if (f !== null) {
          seen(
            'axisFormat',
            f[1].trim(),
            line,
            'the earlier format is not used',
          );
        }
      }
    }
    return findings;
  },
};
