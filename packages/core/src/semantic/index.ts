import { ruleDiagramType } from '../explain/diagram-types.js';
import { type Block, bodyLineToFileLine } from '../extract.js';
import { locateFrontmatter, locateHeader } from '../header.js';
import {
  type EmittedSeverity,
  type MermaidWarningId,
  RULE_DEFAULTS,
  type ResolvedRules,
  type RuleId,
  severityOn,
} from '../rules.js';
import { type SuppressionIndex, buildSuppressionIndex } from '../suppress.js';
import { detectDiagramType } from '../type-detect.js';
import {
  EMBED_AFTER_SEMICOLON,
  EMBED_HOSTS,
  MAX_EMBED_DEPTH,
  findEmbeddedDiagrams,
  foldedIds,
} from './embedded.js';
import { RULES } from './registry.js';
import type { RuleContext } from './types.js';

// Re-exported for the rule tests, which drive these parsers directly
// rather than through `checkSemantics`.
export { parseEventModeling } from './rules/eventmodeling.js';
export { parseWardley } from './rules/wardley.js';

/**
 * A semantic finding raised by {@link checkSemantics} — a diagram that parses
 * but violates a higher-level rule. Distinct from a syntax error. Carries the
 * rule's resolved {@link EmittedSeverity}.
 *
 * @public
 */
export interface SemanticWarning {
  /**
   * Stable rule id, e.g. `'duplicate-ids'`, or for a warning mermaid 13
   * returned, `mermaid/` and its code (e.g. `'mermaid/STYLE_UNKNOWN_NODE'`).
   */
  rule: RuleId | MermaidWarningId;
  /**
   * Human-readable description of the finding. Any line number quoted in here
   * is a **file** line, unlike `line` below — message text is read beside a
   * `file:line` position, while `line` feeds suppression and the adapter's own
   * mapping. Map `line` with {@link bodyLineToFileLine} to compare the two.
   */
  message: string;
  /** 1-indexed line within the diagram body, when known. */
  line?: number;
  /**
   * 1-indexed column within the diagram body, when known. Only a mermaid
   * warning (`mermaid/<CODE>`) has one: mermaid gives each warning a position.
   */
  col?: number;
  /** Resolved severity for this finding (`'warn'` or `'error'`). */
  severity: EmittedSeverity;
  /**
   * Other places that explain the finding, such as where a repeated name was
   * first declared. Only a mermaid warning (`mermaid/<CODE>`) has any; absent
   * when there are none.
   */
  related?: SemanticRelated[];
}

/**
 * A place a {@link SemanticWarning} points to besides its own: mermaid 13's
 * context for a warning (where a repeated name was first declared, the axis
 * line a short curve is measured against).
 *
 * @public
 */
export interface SemanticRelated {
  /** 1-indexed line within the diagram body. */
  line: number;
  /** 1-indexed column within the diagram body. */
  col: number;
  /** One sentence, on one line. */
  message: string;
}

/**
 * Replace a leading frontmatter block with blank lines, keeping the line count
 * so every body line number a rule reports is unchanged.
 *
 * mermaid strips frontmatter before parsing, so no rule should ever read it as
 * diagram content — yet most rules scan the whole body line by line, and YAML
 * looks enough like diagram syntax to trip them: `config:` is a timeline
 * period with an empty event (#217), `A[]` an empty flowchart node, `x - y -> z`
 * a requirement relationship. Blanking it here covers every rule at once.
 * Blank lines are already skipped everywhere, and {@link locateHeader} still
 * finds the same header line.
 *
 * Only a block {@link locateFrontmatter} accepts is blanked. A misplaced or
 * unterminated one is not frontmatter to mermaid either, and
 * `frontmatter-must-be-first` needs to see it.
 */
function blankFrontmatter(lines: string[]): string[] {
  const frontmatter = locateFrontmatter(lines);
  if (frontmatter === null) return lines;
  return lines.map((line, i) => (i <= frontmatter.end ? '' : line));
}

/**
 * Blank a frontmatter block that only `%%` comments or blank lines precede,
 * as mermaid 13 reads it, and return the lines and the block with the type
 * named by the header below it.
 *
 * mermaid 12 strips frontmatter only at the very start of a body, so there a
 * `---` after a comment is the header, the block's type is `---`, and
 * `frontmatter-must-be-first` reports it. mermaid 13 reads the frontmatter
 * there too and draws the diagram, so without this every rule for the
 * diagram's own type would skip it. The comments above stay: a suppression
 * directive among them still applies. The `---` line is returned too, for
 * `frontmatter-must-be-first`, which on 13 is a portability check.
 */
function blankMisplacedFrontmatter(
  block: Block,
  lines: string[],
): { block: Block; lines: string[]; misplacedFrontmatterLine?: number } {
  const header = locateHeader(lines);
  if (header.text !== '---') return { block, lines };
  const open = header.line - 1;
  const close = lines.findIndex((l, i) => i > open && l.trim() === '---');
  if (close === -1) return { block, lines };
  const blanked = lines.map((line, i) => (i >= open && i <= close ? '' : line));
  const type = locateHeader(blanked).text.split(/\s+/)[0] || 'unknown';
  return {
    block: { ...block, type },
    lines: blanked,
    misplacedFrontmatterLine: header.line,
  };
}

/**
 * Run every semantic rule over a parsed {@link Block} and return all findings.
 * Each rule decides its own applicability (by diagram type), reads its severity
 * from `rules` (skipping when `off`), and honors suppression directives via the
 * supplied (or freshly built) {@link SuppressionIndex}. On mermaid 13, each
 * diagram a flowchart or state diagram embeds is checked as a diagram of its
 * own type, and its findings are given the host's lines.
 *
 * @param block - The block to inspect.
 * @param rules - Resolved per-rule severities. Defaults to {@link RULE_DEFAULTS}.
 * @param index - Suppression index to consult. Callers that already built one
 *   (`blockToDiagnostics`) pass it in so directives are parsed once; direct
 *   callers get one built here.
 * @param major - The major version of the mermaid that validates the block
 *   (13, bundled, by default). A rule that holds on one major only is skipped
 *   on the other, and one that is off by default on it runs only where
 *   `rules` turns it on.
 * @returns Any {@link SemanticWarning}s found (empty when none apply).
 * @public
 */
export function checkSemantics(
  block: Block,
  rules: ResolvedRules = RULE_DEFAULTS,
  index?: SuppressionIndex,
  major = 13,
): SemanticWarning[] {
  const suppression =
    index ??
    buildSuppressionIndex(block.body.split('\n'), block.fileDirectives);
  return inLineOrder(
    checkBlock(block, rules, major, 0, (id, line) =>
      suppression.isSuppressed(id, line),
    ),
  );
}

/**
 * A block's findings in line order, then column order (a finding with no
 * column counts as at the line's start, one with no line as at the block's
 * opener). Findings at the same position keep the order they came in, which
 * is the registry's for rule findings (`registry.ts`), so an embedded
 * diagram's findings sit among the host's at their lines.
 *
 * @internal
 */
export function inLineOrder<T extends { line?: number; col?: number }>(
  findings: readonly T[],
): T[] {
  // `sort` is stable, so ties keep their order.
  return [...findings].sort(
    (a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.col ?? 1) - (b.col ?? 1),
  );
}

type IsSuppressed = (ruleId: RuleId, line: number | undefined) => boolean;

/**
 * The semantic pass over one block. On mermaid 13 a flowchart or state
 * diagram may embed whole diagrams (see `embedded.ts`): the host's rules read
 * each block as the node it is drawn as, and each inner diagram is checked as
 * a diagram of its own type, its findings moved to the host's lines.
 */
function checkBlock(
  block: Block,
  rules: ResolvedRules,
  major: number,
  depth: number,
  isSuppressed: IsSuppressed,
): SemanticWarning[] {
  const embedded = depth > 0;
  const lines = block.body.split('\n');
  // A `swimlane` hosts embedded diagrams as `swimlane-beta` does.
  const hostType = ruleDiagramType(block.type, major);
  const embeds =
    major >= 13 && EMBED_HOSTS.has(hostType)
      ? findEmbeddedDiagrams(lines, EMBED_AFTER_SEMICOLON.has(hostType))
      : [];
  if (embeds.length === 0) {
    return runRules(block, rules, major, embedded, isSuppressed);
  }
  for (const e of embeds) {
    lines[e.opener - 1] = e.hostLine;
    for (let n = e.opener; n < e.close; n++) lines[n] = '';
  }
  const out = runRules(
    { ...block, body: lines.join('\n') },
    rules,
    major,
    embedded,
    isSuppressed,
  );
  // A folded block (`<id>@{ view: collapsed }`) is drawn as its node alone:
  // mermaid never parses its inner diagram, so neither does this pass.
  const folded = foldedIds(lines);
  // A block nested deeper than mermaid allows is an error of mermaid's
  // (`EMBED_DEPTH`); it is still read as its node, but not checked, which
  // also bounds the recursion.
  if (depth >= MAX_EMBED_DEPTH) return out;
  for (const e of embeds) {
    if (folded.has(e.nodeId)) continue;
    const at = (line: number | undefined) =>
      line === undefined ? e.opener : line + e.opener;
    const inner: Block = {
      path: block.path,
      line: block.line + e.opener,
      col: block.col,
      body: e.body,
      type: detectDiagramType(e.body),
      ...(block.fileDirectives ? { fileDirectives: block.fileDirectives } : {}),
    };
    for (const w of checkBlock(inner, rules, major, depth + 1, (id, line) =>
      isSuppressed(id, at(line)),
    )) {
      out.push({ ...w, line: at(w.line) });
    }
  }
  return out;
}

/** Every rule that runs on a block, with `embedded` set for an inner one. */
function runRules(
  block: Block,
  rules: ResolvedRules,
  major: number,
  embedded: boolean,
  isSuppressed: IsSuppressed,
): SemanticWarning[] {
  const rawLines = block.body.split('\n');
  const read: ReturnType<typeof blankMisplacedFrontmatter> =
    major >= 13
      ? blankMisplacedFrontmatter(block, blankFrontmatter(rawLines))
      : { block, lines: blankFrontmatter(rawLines) };
  const { lines } = read;
  const header = locateHeader(lines);
  // Rules key on one spelling per type (see `ruleDiagramType`): a `treemap`
  // gets the `treemap-beta` rules. This is the one place a block's type is
  // resolved for them, embedded diagrams included.
  const ruleBlock: Block = {
    ...read.block,
    type: ruleDiagramType(read.block.type, major),
  };
  const ctx: RuleContext = {
    block: ruleBlock,
    lines,
    headerLine: header.line,
    headerText: header.text,
    fileLine: (bodyLine) => bodyLineToFileLine(block, bodyLine),
    major,
    ...(embedded ? { embedded: true as const } : {}),
    ...(read.misplacedFrontmatterLine === undefined
      ? {}
      : { misplacedFrontmatterLine: read.misplacedFrontmatterLine }),
  };
  const out: SemanticWarning[] = [];

  for (const rule of RULES) {
    // `off` too where the rule does not run on this major, or is off by
    // default on it and `rules` leaves it at that (see `severityOn`).
    const severity = severityOn(rules, rule.id, major);
    if (severity === 'off') continue;
    // An embedded diagram is part of its host's drawing, which carries the
    // accessible title.
    if (embedded && rule.id === 'require-acc-title') continue;
    if (!rule.appliesTo(ruleBlock)) continue;
    for (const f of rule.evaluate(ctx)) {
      if (isSuppressed(rule.id, f.line)) continue;
      out.push({ rule: rule.id, severity, message: f.message, line: f.line });
    }
  }

  return out;
}
