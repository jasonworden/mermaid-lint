import { type Block, bodyLineToFileLine } from '../extract.js';
import { locateFrontmatter, locateHeader } from '../header.js';
import {
  type EmittedSeverity,
  RULE_DEFAULTS,
  type ResolvedRules,
  type RuleId,
  severityOn,
} from '../rules.js';
import { type SuppressionIndex, buildSuppressionIndex } from '../suppress.js';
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
  /** Stable rule id, e.g. `'duplicate-ids'`. */
  rule: RuleId;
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
   * 1-indexed column within the diagram body, when known. Only a
   * `mermaid-warnings` finding has one: mermaid gives each warning a position.
   */
  col?: number;
  /** Resolved severity for this finding (`'warn'` or `'error'`). */
  severity: EmittedSeverity;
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
 * supplied (or freshly built) {@link SuppressionIndex}.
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
  const rawLines = block.body.split('\n');
  const suppression =
    index ?? buildSuppressionIndex(rawLines, block.fileDirectives);
  const read: ReturnType<typeof blankMisplacedFrontmatter> =
    major >= 13
      ? blankMisplacedFrontmatter(block, blankFrontmatter(rawLines))
      : { block, lines: blankFrontmatter(rawLines) };
  const { lines } = read;
  const header = locateHeader(lines);
  const ctx: RuleContext = {
    block: read.block,
    lines,
    headerLine: header.line,
    headerText: header.text,
    fileLine: (bodyLine) => bodyLineToFileLine(block, bodyLine),
    major,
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
    if (!rule.appliesTo(read.block)) continue;
    for (const f of rule.evaluate(ctx)) {
      if (suppression.isSuppressed(rule.id, f.line)) continue;
      out.push({ rule: rule.id, severity, message: f.message, line: f.line });
    }
  }

  return out;
}
