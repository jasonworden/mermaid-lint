import { describeMisplacedFrontmatter } from '../../header.js';
import { host } from '../../host.js';
import { DIRECTION_RE, isFlowchartOrGraph, isGantt } from '../helpers.js';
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
