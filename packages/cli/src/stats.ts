import {
  type Diagnostic,
  type Directive,
  SYNTAX_RULE_ID,
  isMermaidWarningId,
  isRuleId,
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
   * Per known rule id: a semantic rule, a mermaid warning code
   * (`mermaid/<CODE>`) or the syntax rule `mermaid`. `all` directives and unknown ids (a typo, reported as `suppression-unknown-rule`)
   * are counted only in `suppressions`.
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

/** Suppression directives as the tally counts them. */
export interface SuppressionCounts {
  /** Directives other than 'range-end', which closes a range rather than suppressing. */
  total: number;
  /** Per known rule id; see {@link Tally.suppressionsByRule}. */
  byRule: Record<string, number>;
}

export function countDirectives(
  directives: readonly Directive[],
): SuppressionCounts {
  const counts: SuppressionCounts = { total: 0, byRule: {} };
  for (const d of directives) {
    if (d.kind === 'range-end') continue;
    counts.total++;
    if (d.rules === 'all') continue;
    for (const rule of d.rules) {
      if (isRuleId(rule) || isMermaidWarningId(rule) || rule === SYNTAX_RULE_ID)
        bump(counts.byRule, rule);
    }
  }
  return counts;
}

/**
 * What the tally reads of one linted file. Small enough to store in the
 * `--cache` entry, so a replayed file counts exactly as a freshly linted one.
 */
export interface TallyInput {
  blocks: ReadonlyArray<{
    /** 1-indexed line of the block's opening fence (or 1 for `.mmd`). */
    line: number;
    type: string;
    /** Body line count. */
    lines: number;
    /** Body-scope directives. */
    suppressions: SuppressionCounts;
    diagnostics: readonly Diagnostic[];
  }>;
  document: readonly Diagnostic[];
  /**
   * File-scope directives. They are attached identically to every block, so
   * they are counted once per file.
   */
  fileSuppressions: SuppressionCounts;
}

function addSuppressions(t: Tally, counts: SuppressionCounts): void {
  t.suppressions += counts.total;
  for (const [rule, n] of Object.entries(counts.byRule)) {
    t.suppressionsByRule[rule] = (t.suppressionsByRule[rule] ?? 0) + n;
  }
}

export function addFile(t: Tally, path: string, file: TallyInput): void {
  t.filesScanned++;
  const { blocks, document } = file;
  if (blocks.length > 0) t.filesWithDiagrams++;

  const countFinding = (ruleId: string, severity: Diagnostic['severity']) => {
    bump(severity === 'error' ? t.errorsByRule : t.warningsByRule, ruleId);
    if (ruleId === STALE_RULE_ID) t.stale++;
  };

  for (const block of blocks) {
    t.diagrams++;
    bump(t.types, block.type);
    bump(t.diagramsByFile, path);
    t.firstPathByType[block.type] ??= path;
    if (t.largest === null || block.lines > t.largest.lines) {
      t.largest = {
        path,
        line: block.line,
        type: block.type,
        lines: block.lines,
      };
    }
    addSuppressions(t, block.suppressions);
    for (const d of block.diagnostics) {
      countFinding(d.ruleId, d.severity);
    }
  }
  for (const d of document) countFinding(d.ruleId, d.severity);
  addSuppressions(t, file.fileSuppressions);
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
