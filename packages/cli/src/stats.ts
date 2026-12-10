import {
  type Diagnostic,
  type Directive,
  type DocumentLintResult,
  isRuleId,
  parseBodyDirectives,
  parseFileDirectives,
} from '@mermaid-lint/core';

export interface LargestDiagram {
  path: string;
  line: number;
  type: string;
  lines: number;
}

export interface Tally {
  filesScanned: number;
  filesWithDiagrams: number;
  filesUnreadable: number;
  diagrams: number;
  types: Record<string, number>;
  diagramsByFile: Record<string, number>;
  /** The first file each diagram type was seen in. */
  firstPathByType: Record<string, string>;
  /** First-seen wins ties. */
  largest: LargestDiagram | null;
  /** Parse errors arrive with ruleId 'mermaid' (SYNTAX_RULE_ID); severity 'error'. */
  errorsByRule: Record<string, number>;
  /** Severity 'warn'. */
  warningsByRule: Record<string, number>;
  /** Directives other than 'range-end', which closes a range rather than suppressing. */
  suppressions: number;
  /**
   * Per known rule id. `all` directives and unknown ids (a typo, reported as
   * `suppression-unknown-rule`) are counted only in `suppressions`.
   */
  suppressionsByRule: Record<string, number>;
  /** `suppression-unused` findings, block and document scope. */
  stale: number;
}

const STALE_RULE_ID = 'suppression-unused';
const ROLLUP_RULES = 3;

export function createTally(): Tally {
  return {
    filesScanned: 0,
    filesWithDiagrams: 0,
    filesUnreadable: 0,
    diagrams: 0,
    types: {},
    diagramsByFile: {},
    firstPathByType: {},
    largest: null,
    errorsByRule: {},
    warningsByRule: {},
    suppressions: 0,
    suppressionsByRule: {},
    stale: 0,
  };
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function countDirective(t: Tally, d: Directive): void {
  if (d.kind === 'range-end') return;
  t.suppressions++;
  if (d.rules === 'all') return;
  for (const rule of d.rules) {
    if (isRuleId(rule)) bump(t.suppressionsByRule, rule);
  }
}

export function addFile(
  t: Tally,
  path: string,
  result: DocumentLintResult,
  fileDirectives?: readonly Directive[],
): void {
  t.filesScanned++;
  const { blocks, document } = result;
  if (blocks.length > 0) t.filesWithDiagrams++;

  const countFinding = (ruleId: string, severity: Diagnostic['severity']) => {
    bump(severity === 'error' ? t.errorsByRule : t.warningsByRule, ruleId);
    if (ruleId === STALE_RULE_ID) t.stale++;
  };

  for (const { block, diagnostics } of blocks) {
    t.diagrams++;
    bump(t.types, block.type);
    bump(t.diagramsByFile, path);
    t.firstPathByType[block.type] ??= path;
    const lines = block.body.split('\n').length;
    if (t.largest === null || lines > t.largest.lines) {
      t.largest = { path, line: block.line, type: block.type, lines };
    }
    for (const d of parseBodyDirectives(block.body.split('\n'))) {
      countDirective(t, d);
    }
    for (const d of diagnostics) {
      countFinding(d.ruleId, d.severity);
    }
  }
  for (const d of document) countFinding(d.ruleId, d.severity);

  // File-scope directives are attached identically to every block, so count
  // them once per file.
  const fileScope =
    blocks.length > 0 ? blocks[0].block.fileDirectives : fileDirectives;
  for (const d of fileScope ?? []) countDirective(t, d);
}

/**
 * File-scope directives of a diagram-less Markdown file, which no block carries:
 * the `fileDirectives` argument of {@link addFile}. Only parsed when the text
 * could contain one, to keep the common path free.
 */
export function fileDirectivesOf(
  path: string,
  text: string,
  blocks: readonly unknown[],
): Directive[] | undefined {
  return blocks.length === 0 && !path.endsWith('.mmd') && text.includes('<!--')
    ? parseFileDirectives(text)
    : undefined;
}

export function addUnreadable(t: Tally): void {
  t.filesUnreadable++;
}

export function topRules(
  t: Tally,
  n: number,
): Array<[rule: string, count: number]> {
  const merged: Record<string, number> = {};
  for (const src of [t.errorsByRule, t.warningsByRule]) {
    for (const [rule, count] of Object.entries(src)) {
      merged[rule] = (merged[rule] ?? 0) + count;
    }
  }
  return Object.entries(merged)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, n);
}

/** `null` when fewer than two distinct rules fired: nothing to rank. */
export function formatRollup(t: Tally): string | null {
  const all = topRules(t, Number.POSITIVE_INFINITY);
  if (all.length < 2) return null;
  const shown = all
    .slice(0, ROLLUP_RULES)
    .map(([rule, count]) => `${rule} ×${count}`)
    .join(', ');
  return `  most common: ${shown}${all.length > ROLLUP_RULES ? ', …' : ''}`;
}

export function shouldShowDoctorHint(o: {
  isTTY: boolean;
  quiet: boolean;
  ci: string | undefined;
  diagrams: number;
  fix: boolean;
}): boolean {
  return o.isTTY && !o.quiet && !o.ci && o.diagrams > 0 && !o.fix;
}
