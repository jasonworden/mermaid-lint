import { readFileSync, writeFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  type FormatReport,
  formatTextWithReport,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { DIFF_STYLE, unifiedDiff } from './diff.js';
import { prepareRun } from './setup.js';

export function printFmtHelp(
  out: NodeJS.WritableStream = process.stdout,
): void {
  out.write(`Usage: mermaid-lint fmt [--check] [--diff] [--indent <n|tab>] [--quiet] [--all] [--changed | --since <ref>] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [paths...] [-]

Lay out Mermaid diagrams: indent statements under the header and blocks by
nesting, trim trailing whitespace in the types whose lexers never read it
(C4, block-beta, pie, gitGraph, packet, architecture, radar, info, cynefin,
usecase, wardley and zenuml; every other type keeps it), and collapse runs of
blank lines (xychart keeps them). Only whitespace changes, so a formatted
diagram renders as the original did. Indents flowchart, graph, flowchart-elk,
swimlane, sequenceDiagram,
stateDiagram, classDiagram, block-beta, erDiagram, C4, requirementDiagram,
gantt, journey, timeline, pie, gitGraph, quadrantChart, xychart, packet,
architecture, radar, info, cynefin, wardley, usecase, agentflow and zenuml.
Only collapses blank lines in sankey. Types whose indentation is structure
(mindmap, kanban, treeView, ishikawa, treemap, venn), eventmodeling, railroad,
json and yaml, frontmatter and multi-line text are left as they are. A diagram fmt cannot lay out safely (unbalanced blocks,
an open string, a block-beta block or end sharing a line, a fenced block
lacking the fence's indentation or mixing CRLF and LF, a lone CR, U+2028 or
the like outside a string, a result past mermaid's 50,000-character
maxTextSize, an unclosed fence) is
left as it is, with a "note: <file>:<line>: left unformatted: <reason>" on
stderr. Files are found as mermaid-lint finds them, and the config file's
"files", "ignore", "extensions" and "fences" apply.

  paths              Files or glob patterns to format. Overrides default discovery.
  -                  Read from stdin, as a lint run does (a bare diagram, or
                     Markdown), and write the result to stdout. Cannot be
                     combined with paths.
  --check            Write nothing; list the files that would change, and exit
                     1 if there are any.
  --diff             With --check (which it implies), print a unified diff of
                     each file that would change, instead of its name.
  --indent <n|tab>   One indentation level: 1 to 8 spaces, or tab. Overrides the
                     config file's "fmt": { "indent": ... } (default: 4).
  --quiet            Do not print a note for each diagram left unformatted. The
                     summary line on stderr is still printed.
  --all, --no-gitignore, --include, --exclude, --ext, --changed, --since
                     Choose files as for a lint run; see mermaid-lint --help.

Exit codes (a diagram left unformatted is not a failure):
  0  nothing to do, or every file written (or, with --check, already formatted)
  1  --check (or --diff) found files that would change, or a file could not be read or
     written
  2  usage error, stdin combined with paths, or no files found
`);
}

/** What a fmt run did, for the summary line. */
interface FmtTally {
  /** Files read, stdin included, and files that could not be read. */
  files: number;
  /** Mermaid blocks found in the files that were read. */
  diagrams: number;
  /** Blocks changed in the files written (or, with --check, that would be). */
  formatted: number;
  /** Files written (or, with --check, that would be). */
  changedFiles: number;
  /** Blocks left unformatted, noted or not. */
  skipped: number;
  /** Files that could not be read or written. */
  failed: number;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * The line a fmt run ends with on stderr, built like the lint run's `checked
 * N diagrams in M files — all valid`.
 */
function fmtSummary(t: FmtTally, check: boolean, stdin: boolean): string {
  const extras: string[] = [];
  if (t.skipped > 0) {
    extras.push(
      chalk.yellow(`${count(t.skipped, 'diagram')} left unformatted`),
    );
  }
  if (t.failed > 0) extras.push(chalk.red(`${count(t.failed, 'file')} failed`));
  let head: string;
  let hint = '';
  if (t.diagrams === 0) {
    head = `found no Mermaid diagrams in ${count(t.files, 'file')}`;
  } else if (t.changedFiles > 0 && check) {
    head = chalk.red(
      `${stdin ? '<stdin>' : count(t.changedFiles, 'file')} would be reformatted`,
    );
    if (!stdin) hint = '; run mermaid-lint fmt';
  } else if (t.changedFiles > 0) {
    head = `${chalk.green(`formatted ${t.formatted} of ${count(t.diagrams, 'diagram')}`)} in ${count(t.changedFiles, 'file')}`;
  } else {
    const result =
      extras.length > 0
        ? `${t.diagrams - t.skipped} formatted`
        : chalk.green('all formatted');
    head = `${count(t.diagrams, 'diagram')} in ${count(t.files, 'file')} — ${result}`;
  }
  return `${[head, ...extras].join(', ')}${hint}`;
}

export async function runFmt(argv: string[]): Promise<number> {
  const args = parseArgs(argv, 'fmt');
  if (args.help) {
    printFmtHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printFmtHelp(process.stderr);
    return 2;
  }

  const prepared = await prepareRun(args, { validates: false });
  if (typeof prepared === 'number') return prepared;
  const { files, fences, stdinEntry } = prepared;
  if (stdinEntry && files.length > 0) {
    // stdout carries one document; formatting paths too would either mix
    // them into it or rewrite files the caller expected left alone.
    process.stderr.write('error: - cannot be combined with paths for fmt\n');
    return 2;
  }
  // Nothing changed is a clean run, as in the lint run, but say so.
  if (prepared.changedSince !== undefined && files.length === 0) {
    process.stderr.write('no changed files to format\n');
    return 0;
  }

  // --indent, then the config file's fmt.indent, then formatText's default.
  const opts = { fences, indent: args.indent ?? prepared.fmtIndent };
  const tally: FmtTally = {
    files: 0,
    diagrams: 0,
    formatted: 0,
    changedFiles: 0,
    skipped: 0,
    failed: 0,
  };
  /** Format one document, note what it left alone, and count what it found. */
  const format = (name: string, content: string, path: string) => {
    const report = formatTextWithReport(content, { ...opts, path });
    tally.diagrams += report.diagrams;
    tally.skipped += report.skipped.length;
    if (!args.quiet) {
      for (const { line, reason } of report.skipped) {
        process.stderr.write(
          `${chalk.cyan('note:')} ${name}:${line}: left unformatted: ${FORMAT_SKIP_REASONS[reason]}\n`,
        );
      }
    }
    return report;
  };
  /** Count a document that was (or, with --check, would be) rewritten. */
  const changed = (report: FormatReport) => {
    tally.changedFiles++;
    tally.formatted += report.formatted;
  };

  if (stdinEntry) {
    tally.files++;
    // A bare diagram is formatted as one, as the lint run reads it.
    const report = format('<stdin>', stdinEntry.content, stdinEntry.lintPath);
    if (report.text !== stdinEntry.content) changed(report);
    if (args.diff) {
      process.stdout.write(
        unifiedDiff('<stdin>', stdinEntry.content, report.text, DIFF_STYLE),
      );
    } else if (!args.check) {
      process.stdout.write(report.text);
    }
  }

  for (const file of files) {
    tally.files++;
    let content: string;
    try {
      content = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`warning: cannot read ${file}: ${msg}\n`);
      tally.failed++;
      continue;
    }
    const report = format(file, content, file);
    if (report.text === content) continue;
    if (args.check) {
      changed(report);
      process.stdout.write(
        args.diff
          ? unifiedDiff(file, content, report.text, DIFF_STYLE)
          : `${file}\n`,
      );
      continue;
    }
    try {
      writeFileSync(file, report.text, 'utf8');
      changed(report);
      process.stderr.write(`${chalk.green('formatted:')} ${file}\n`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`error: cannot write ${file}: ${msg}\n`);
      tally.failed++;
    }
  }

  process.stderr.write(
    `${fmtSummary(tally, args.check, stdinEntry !== undefined)}\n`,
  );
  if (args.check && tally.changedFiles > 0) return 1;
  return tally.failed > 0 ? 1 : 0;
}
