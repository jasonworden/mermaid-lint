import { type Diagnostic, SYNTAX_RULE_ID } from '@mermaid-lint/core';
import chalk from 'chalk';
import type { CachedFile } from './cache.js';

/** What the text reporter has printed and counted so far in a run. */
export interface FindingCounts {
  /** Mermaid blocks seen. */
  blocks: number;
  /** Parse errors, unreadable files, and `error`-severity findings. */
  failures: number;
  /** `warning`-severity findings, printed or not. */
  warnings: number;
}

export const createFindingCounts = (): FindingCounts => ({
  blocks: 0,
  failures: 0,
  warnings: 0,
});

/**
 * Print one file's findings as the lint run's text mode does, and add them to
 * `counts`: each block's parse error or findings in order, then the
 * document's. A warning is counted always, and printed only when
 * `showWarnings` is set. They go to stdout unless `out` says otherwise: a
 * command whose stdout carries a document or a diff sends them to stderr.
 */
export function printFindings(
  filePath: string,
  { blocks, document }: Pick<CachedFile, 'blocks' | 'document'>,
  showWarnings: boolean,
  counts: FindingCounts,
  out: NodeJS.WritableStream = process.stdout,
): void {
  // Each related location, one indented line under its finding: a note, so
  // printed with it and never counted.
  const printRelated = (d: Diagnostic) => {
    for (const r of d.related ?? []) {
      out.write(
        `    ${chalk.bold(filePath)}:${r.line}:${r.column}: ${chalk.cyan('note:')} ${r.message}\n`,
      );
    }
  };
  // A non-syntax finding: an "error"-severity one fails the run like a parse
  // error; a warning only counts (and prints unless --quiet).
  const reportFinding = (d: Diagnostic) => {
    if (d.severity === 'error') {
      counts.failures++;
      out.write(
        `${chalk.bold(filePath)}:${d.line}:${d.column}: ${chalk.red('error:')} ${d.ruleId}: ${d.message}\n`,
      );
      printRelated(d);
    } else {
      counts.warnings++;
      if (showWarnings) {
        out.write(
          `${chalk.bold(filePath)}:${d.line}:${d.column}: ${chalk.yellow('warning:')} ${d.ruleId}: ${d.message}\n`,
        );
        printRelated(d);
      }
    }
  };
  for (const block of blocks) {
    counts.blocks++;
    for (const d of block.diagnostics) {
      if (d.ruleId === SYNTAX_RULE_ID) {
        counts.failures++;
        const msg = d.message.replace(/\s*\n\s*/g, ' | ');
        const fixableSuffix = d.fixable ? ' (fixable with --fix)' : '';
        out.write(
          `${chalk.bold(filePath)}:${d.line}:${d.column}: ${chalk.red('parse error:')} ${msg}${fixableSuffix}\n`,
        );
        if (d.suggestion !== undefined) {
          out.write(`  did you mean: ${d.suggestion}\n`);
        }
      } else {
        reportFinding(d);
      }
    }
  }
  for (const d of document) reportFinding(d);
}

/** Print an unreadable file as the lint run's text mode does. */
export function printUnreadable(file: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  process.stdout.write(
    `${chalk.bold(file)}:0:0: ${chalk.red('parse error:')} cannot read file: ${msg}\n`,
  );
}
