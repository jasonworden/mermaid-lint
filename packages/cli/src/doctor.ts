import { readFileSync } from 'node:fs';
import { lintDocument } from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { prepareRun } from './setup.js';
import {
  type LargestDiagram,
  type Tally,
  addFile,
  addUnreadable,
  createTally,
  fileDirectivesOf,
} from './stats.js';

export interface DoctorReport {
  version: string;
  files: { scanned: number; withDiagrams: number; unreadable: number };
  diagrams: number;
  types: Record<string, number>;
  largest: LargestDiagram | null;
  errors: { total: number; byRule: Record<string, number> };
  warnings: { total: number; byRule: Record<string, number> };
  /** `stale` is `null` when `suppression-unused` is off: unknown, not zero. */
  suppressions: { total: number; stale: number | null };
  facts: string[];
}

const MAX_FACTS = 4;
const BAR_WIDTH = 16;
const TOP_RULES = 3;
const LABEL_WIDTH = 'suppressions  '.length;

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Entries by count descending, then key ascending. */
function ranked(map: Record<string, number>): Array<[string, number]> {
  return Object.entries(map).sort((a, b) => b[1] - a[1] || byKey(a[0], b[0]));
}

const sum = (map: Record<string, number>) =>
  Object.values(map).reduce((a, b) => a + b, 0);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildReport(
  t: Tally,
  opts: { version: string; staleKnown: boolean },
): DoctorReport {
  return {
    version: opts.version,
    files: {
      scanned: t.filesScanned,
      withDiagrams: t.filesWithDiagrams,
      unreadable: t.filesUnreadable,
    },
    diagrams: t.diagrams,
    types: Object.fromEntries(ranked(t.types)),
    largest: t.largest,
    errors: {
      total: sum(t.errorsByRule),
      byRule: Object.fromEntries(ranked(t.errorsByRule)),
    },
    warnings: {
      total: sum(t.warningsByRule),
      byRule: Object.fromEntries(ranked(t.warningsByRule)),
    },
    suppressions: {
      total: t.suppressions,
      stale: opts.staleKnown ? t.stale : null,
    },
    facts: funFacts(t),
  };
}

export function funFacts(t: Tally): string[] {
  const facts: string[] = [];
  const typeCount = Object.keys(t.types).length;
  if (typeCount >= 2) facts.push(`${typeCount} diagram types in use`);

  const lonely = Object.keys(t.types)
    .filter((type) => t.types[type] === 1)
    .sort(byKey)[0];
  if (lonely !== undefined) {
    facts.push(`one lonely ${lonely} in ${t.firstPathByType[lonely]}`);
  }

  const [busiest] = ranked(t.diagramsByFile);
  if (busiest !== undefined && busiest[1] >= 2) {
    facts.push(`${busiest[0]} holds the most diagrams (${busiest[1]})`);
  }

  const [suppressed] = ranked(t.suppressionsByRule);
  if (suppressed !== undefined) {
    facts.push(
      `most-suppressed rule: ${suppressed[0]} (${plural(suppressed[1], 'directive')})`,
    );
  }
  return facts.slice(0, MAX_FACTS);
}

function typeLines(types: Record<string, number>): string[] {
  const entries = Object.entries(types);
  const max = Math.max(...entries.map(([, n]) => n));
  const keyWidth = Math.max(...entries.map(([k]) => k.length));
  return entries.map(([type, n]) => {
    const width = Math.max(1, Math.round((n / max) * BAR_WIDTH));
    const bar = '█'.repeat(width).padEnd(BAR_WIDTH);
    return `  ${type.padEnd(keyWidth)}  ${chalk.cyan(bar)} ${n}`;
  });
}

function findingsLine(
  label: string,
  f: DoctorReport['errors'],
  color: (s: string) => string,
): string | null {
  if (f.total === 0) return null;
  const rules = Object.entries(f.byRule);
  const shown = rules
    .slice(0, TOP_RULES)
    .map(([rule, n]) => `${rule} ×${n}`)
    .join(', ');
  const more = rules.length > TOP_RULES ? ', …' : '';
  return `${label.padEnd(LABEL_WIDTH)}${color(String(f.total).padEnd(3))} ${shown}${more}`;
}

export function formatText(r: DoctorReport): string {
  const sections: string[][] = [
    [
      `🩺 ${chalk.bold(plural(r.diagrams, 'diagram'))} in ${plural(r.files.withDiagrams, 'file')} (${plural(r.files.scanned, 'file')} scanned)`,
    ],
  ];
  if (r.diagrams > 0) {
    sections.push([chalk.bold('types'), ...typeLines(r.types)]);
  }

  const details: Array<string | null> = [
    r.largest &&
      `${'largest'.padEnd(LABEL_WIDTH)}${r.largest.path}:${r.largest.line} — ${r.largest.type}, ${plural(r.largest.lines, 'line')}`,
    findingsLine('errors', r.errors, chalk.red),
    findingsLine('warnings', r.warnings, chalk.yellow),
    r.suppressions.total > 0
      ? `${'suppressions'.padEnd(LABEL_WIDTH)}${r.suppressions.total}${r.suppressions.stale === null ? '' : ` (${r.suppressions.stale} stale)`}`
      : null,
    r.files.unreadable > 0
      ? `${'unreadable'.padEnd(LABEL_WIDTH)}${r.files.unreadable}`
      : null,
  ];
  const shown = details.filter((l): l is string => !!l);
  if (shown.length > 0) sections.push(shown);

  if (r.facts.length > 0) {
    sections.push([chalk.bold('fun facts'), ...r.facts.map((f) => `  • ${f}`)]);
  }
  return `${sections.map((s) => s.join('\n')).join('\n\n')}\n`;
}

export function formatJson(r: DoctorReport): string {
  return `${JSON.stringify(r, null, 2)}\n`;
}

function printDoctorHelp(out: NodeJS.WritableStream = process.stdout): void {
  out.write(`Usage: mermaid-lint doctor [--all] [--no-semantic] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [--format <format>] [paths...]

  A read-only report on the repo's Mermaid diagrams: counts by type, the
  largest diagram, errors and warnings by rule, suppressions, and fun facts.
  Discovery and config work as in the lint run. Always exits 0 once the
  report is produced, whatever it finds.

  --format text      Human-readable report (default; the config "format" is ignored).
  --format json      Machine-readable report.
  --fix, --strict, --quiet and - (stdin) are not supported.

Exit codes:
  0  report produced
  2  usage error, config error, or no files found
`);
}

export async function runDoctor(
  argv: string[],
  version: string,
): Promise<number> {
  const args = parseArgs(argv, 'doctor');
  if (args.help) {
    printDoctorHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printDoctorHelp(process.stderr);
    return 2;
  }
  const format = args.format ?? 'text';
  if (format !== 'text' && format !== 'json') {
    process.stderr.write(`--format ${format} is not implemented yet\n`);
    return 2;
  }

  const prepared = await prepareRun(args);
  if (typeof prepared === 'number') return prepared;
  const { files, rules, fences } = prepared;

  const progress = format === 'text' && !!process.stderr.isTTY;
  const tally = createTally();
  for (const file of files) {
    if (progress) process.stderr.write(chalk.dim(`scanning ${file}\n`));
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`warning: cannot read ${file}: ${msg}\n`);
      addUnreadable(tally);
      continue;
    }
    const result = await lintDocument(file, text, { fences }, rules);
    addFile(tally, file, result, fileDirectivesOf(file, text, result.blocks));
  }

  const report = buildReport(tally, {
    version,
    staleKnown: rules['suppression-unused'] !== 'off',
  });
  process.stdout.write(
    format === 'json' ? formatJson(report) : formatText(report),
  );
  return 0;
}
