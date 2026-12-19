import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  type MermaidSource,
  getEngineVersions,
  loadMermaid,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { type DoctorFormat, parseArgs } from './args.js';
import { lintContent } from './lint-file.js';
import { prepareRun } from './setup.js';
import {
  type LargestDiagram,
  type Tally,
  addFile,
  addUnreadable,
  createTally,
} from './stats.js';

/**
 * A fun fact in parts: plain strings are our own wording, `{ value }` is
 * repo-derived text (a path, type or rule id). Text and JSON join the parts;
 * Markdown puts each value in a code span so it stays inert.
 */
export type Fact = Array<string | { value: string }>;

export const factText = (f: Fact): string =>
  f.map((p) => (typeof p === 'string' ? p : p.value)).join('');

/** The JSON form writes each fact as {@link factText}. */
export interface DoctorReport {
  version: string;
  /** The `mermaid` behind the verdicts, and the version it was tested with. */
  mermaid: {
    version: string;
    source: 'bundled' | 'project';
    /** Where a project's `mermaid` was loaded from. */
    from?: string;
    tested: string;
    /**
     * With no `mermaid` setting, the `mermaid` the project installs when it
     * is not the bundled version, and whether mermaid-lint can lint with it.
     */
    installed?: { version: string; supported: boolean };
  };
  files: { scanned: number; withDiagrams: number; unreadable: number };
  diagrams: number;
  types: Record<string, number>;
  largest: LargestDiagram | null;
  errors: { total: number; byRule: Record<string, number> };
  warnings: { total: number; byRule: Record<string, number> };
  /** `stale` is `null` when `suppression-unused` is off: unknown, not zero. */
  suppressions: { total: number; stale: number | null };
  facts: Fact[];
}

const MAX_FACTS = 4;
const MAX_RULE_ROWS = 10;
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
  opts: {
    version: string;
    mermaid: DoctorReport['mermaid'];
    staleKnown: boolean;
  },
): DoctorReport {
  return {
    version: opts.version,
    mermaid: opts.mermaid,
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

export function funFacts(t: Tally): Fact[] {
  const facts: Fact[] = [];
  const typeCount = Object.keys(t.types).length;
  if (typeCount >= 2) facts.push([`${typeCount} diagram types in use`]);

  const lonely = Object.keys(t.types)
    .filter((type) => t.types[type] === 1)
    .sort(byKey)[0];
  if (lonely !== undefined) {
    facts.push([
      'one lonely ',
      { value: lonely },
      ' in ',
      { value: t.firstPathByType[lonely] },
    ]);
  }

  const [busiest] = ranked(t.diagramsByFile);
  if (busiest !== undefined && busiest[1] >= 2) {
    facts.push([
      { value: busiest[0] },
      ` holds the most diagrams (${busiest[1]})`,
    ]);
  }

  const [suppressed] = ranked(t.suppressionsByRule);
  if (suppressed !== undefined) {
    facts.push([
      'most-suppressed rule: ',
      { value: suppressed[0] },
      ` (${plural(suppressed[1], 'directive')})`,
    ]);
  }
  return facts.slice(0, MAX_FACTS);
}

function typeLines(types: Record<string, number>): string[] {
  const entries = ranked(types);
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
      chalk.dim(
        `mermaid ${r.mermaid.version} (${r.mermaid.source}, tested with ${r.mermaid.tested})`,
      ),
      ...(r.mermaid.installed
        ? [
            chalk.dim(
              `this project installs mermaid ${r.mermaid.installed.version}${r.mermaid.installed.supported ? '' : ', which mermaid-lint cannot lint with'}`,
            ),
          ]
        : []),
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
    sections.push([
      chalk.bold('fun facts'),
      ...r.facts.map((f) => `  • ${factText(f)}`),
    ]);
  }
  return `${sections.map((s) => s.join('\n')).join('\n\n')}\n`;
}

export function formatJson(r: DoctorReport): string {
  return `${JSON.stringify({ ...r, facts: r.facts.map(factText) }, null, 2)}\n`;
}

const NO_DIAGRAMS_LABEL = 'no diagrams';

/**
 * A pie chart of the diagram types, without a fence. A pie label is a
 * `"..."` with no escape for a quote, so `"` becomes mermaid's `#quot;`
 * entity. Zero diagrams gets one zero-valued slice so the chart still has a
 * legend entry that says so.
 */
export function formatMermaid(r: DoctorReport): string {
  const entries = ranked(r.types);
  const slices =
    entries.length > 0
      ? entries.map(([type, n]) => [type.replaceAll('"', '#quot;'), n] as const)
      : ([[NO_DIAGRAMS_LABEL, 0]] as const);
  return `${['pie showData', '    title Diagram types', ...slices.map(([label, n]) => `    "${label}" : ${n}`)].join('\n')}\n`;
}

export function formatBadge(r: DoctorReport): string {
  const count = plural(r.diagrams, 'diagram');
  let message = `${count} ✓`;
  let color = 'brightgreen';
  if (r.errors.total > 0) {
    message = `${count} · ${plural(r.errors.total, 'error')}`;
    color = 'red';
  } else if (r.warnings.total > 0) {
    message = `${count} · ${plural(r.warnings.total, 'warning')}`;
    color = 'yellow';
  }
  return `${JSON.stringify({ schemaVersion: 1, label: 'mermaid', message, color })}\n`;
}

/**
 * Makes repo-derived text (paths, type names, rule ids) inert in Markdown by
 * putting it in a code span, where nothing is a link, mention, entity or
 * emphasis. Control characters (newlines included) become spaces; the delimiter is
 * a backtick run longer than any inside the value, padded with a space when
 * the value starts or ends with a backtick or space (CommonMark strips one
 * from each side). In a GFM table cell a `|` must be `\|` even inside a code
 * span, or it splits the row; backslashes right before it are doubled too, as
 * parsers that read `\\` as an escaped backslash would otherwise split at the
 * pipe of `\\|` (the cost: such a backslash shows twice).
 */
export function codeSpan(
  value: string,
  opts: { table?: boolean } = {},
): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
  const flat = value.replace(/[\u0000-\u001f\u007f]/g, ' ');
  const longest = Math.max(
    0,
    ...(flat.match(/`+/g) ?? []).map((r) => r.length),
  );
  const ticks = '`'.repeat(longest + 1);
  const pad = flat === '' || /^[` ]|[` ]$/.test(flat) ? ' ' : '';
  const body = opts.table
    ? flat.replace(/(\\*)\|/g, (_, bs: string) => `${bs}${bs}\\|`)
    : flat;
  return `${ticks}${pad}${body}${pad}${ticks}`;
}

const cell = (value: string) => codeSpan(value, { table: true });

/** Rows hold finished cells: put repo-derived text through `cell` first. */
function table(
  header: string[],
  align: Array<'l' | 'r'>,
  rows: string[][],
): string[] {
  return [
    `| ${header.join(' | ')} |`,
    `| ${align.map((a) => (a === 'r' ? '---:' : '---')).join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ];
}

const factMarkdown = (f: Fact): string =>
  f.map((p) => (typeof p === 'string' ? p : codeSpan(p.value))).join('');

export function formatMarkdown(r: DoctorReport): string {
  const sections: string[][] = [
    ['## 🩺 Mermaid diagrams'],
    [
      `${plural(r.diagrams, 'diagram')} in ${plural(r.files.withDiagrams, 'file')} (${plural(r.files.scanned, 'file')} scanned)`,
    ],
    ['```mermaid', formatMermaid(r).trimEnd(), '```'],
  ];

  if (r.diagrams > 0) {
    sections.push(
      table(
        ['Type', 'Count'],
        ['l', 'r'],
        ranked(r.types).map(([type, n]) => [cell(type), String(n)]),
      ),
    );
  }

  const findings = [
    ...ranked(r.errors.byRule).map(([rule, n]) => [rule, 'error', n] as const),
    ...ranked(r.warnings.byRule).map(
      ([rule, n]) => [rule, 'warning', n] as const,
    ),
  ]
    .sort((a, b) => b[2] - a[2] || byKey(a[0], b[0]))
    .slice(0, MAX_RULE_ROWS);
  if (findings.length > 0) {
    sections.push(
      table(
        ['Rule', 'Severity', 'Count'],
        ['l', 'l', 'r'],
        findings.map(([rule, severity, n]) => [
          cell(rule),
          severity,
          String(n),
        ]),
      ),
    );
  }

  if (r.largest) {
    sections.push(
      table(
        ['Largest diagram'],
        ['l'],
        [
          [
            `${cell(r.largest.path)}:${r.largest.line} — ${cell(r.largest.type)}, ${plural(r.largest.lines, 'line')}`,
          ],
        ],
      ),
    );
  }

  if (r.suppressions.total > 0) {
    sections.push(
      table(
        ['Suppressions', 'Stale'],
        ['r', 'r'],
        [
          [
            String(r.suppressions.total),
            r.suppressions.stale === null ? '—' : String(r.suppressions.stale),
          ],
        ],
      ),
    );
  }

  if (r.facts.length > 0) {
    sections.push([
      '### Fun facts',
      '',
      ...r.facts.map((f) => `- ${factMarkdown(f)}`),
    ]);
  }
  return `${sections.map((s) => s.join('\n')).join('\n\n')}\n`;
}

function printDoctorHelp(out: NodeJS.WritableStream = process.stdout): void {
  out.write(`Usage: mermaid-lint doctor [--all] [--no-semantic] [--render] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [--format <format>] [paths...]

  A read-only report on the repo's Mermaid diagrams: counts by type, the
  largest diagram, errors and warnings by rule, suppressions, and fun facts.
  Discovery and config work as in the lint run. Always exits 0 once the
  report is produced, whatever it finds. --render counts what the render
  check finds, as mermaid-lint --render does.

  --format text      Human-readable report (default; the config "format" is ignored).
  --format json      Machine-readable report.
  --format mermaid   A pie chart of diagram types, ready to paste into a fence.
  --format badge     A shields.io endpoint JSON (schemaVersion 1).
  --format markdown  A Markdown report with a pie chart and tables.
  --fix, --strict, --quiet, - (stdin), --changed, --since, --cache and
  --cache-location are not supported.

Exit codes:
  0  report produced
  2  usage error, config error, or no files found
`);
}

/** Which `mermaid` this run used, from where, and what core was tested with. */
async function describeMermaid(
  source: MermaidSource,
): Promise<DoctorReport['mermaid']> {
  if (source.from === 'bundled') {
    const tested = getEngineVersions().mermaid;
    return { version: tested, source: 'bundled', tested };
  }
  const loaded = await loadMermaid(source);
  return {
    version: loaded.version,
    source: 'project',
    from: dirname(loaded.entry),
    // Per major: a project on mermaid 12 is held to the 12 the legacy
    // pipeline was tested with, not to the bundled 13.
    tested: loaded.testedVersion,
  };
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
  // parseArgs(argv, 'doctor') only ever accepts a doctor format.
  const format = (args.format ?? 'text') as DoctorFormat;

  const prepared = await prepareRun(args);
  if (typeof prepared === 'number') return prepared;
  const { files, rules, fences, mermaid, render, installedMermaid } = prepared;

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
    // The lint run's own per-file path, without a cache: doctor counts what
    // the lint run reports, and never reads or writes a --cache file.
    addFile(
      tally,
      file,
      await lintContent(file, text, rules, fences, { mermaid, render }),
    );
  }

  const report = buildReport(tally, {
    version,
    mermaid: {
      ...(await describeMermaid(mermaid)),
      ...(installedMermaid && { installed: installedMermaid }),
    },
    staleKnown: rules['suppression-unused'] !== 'off',
  });
  const formatters = {
    text: formatText,
    json: formatJson,
    mermaid: formatMermaid,
    badge: formatBadge,
    markdown: formatMarkdown,
  };
  process.stdout.write(formatters[format](report));
  return 0;
}
