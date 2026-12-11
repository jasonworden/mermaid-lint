import { readFileSync, writeFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  type FenceMarker,
  fixText,
  formatTextWithReport,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { lintContent } from './lint-file.js';
import { prepareRun } from './setup.js';
import {
  createFindingCounts,
  printFindings,
  printUnreadable,
} from './text-report.js';

export function printFixHelp(
  out: NodeJS.WritableStream = process.stdout,
): void {
  out.write(`Usage: mermaid-lint fix [--indent <n|tab>] [--strict] [--quiet] [--no-semantic] [--all] [--changed | --since <ref>] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [paths...]

Fix what can be fixed, and write it: first the mechanical fixes --fix makes
(flowchart "->" arrows, missing sequence colons, unclosed fences), then the
layout fmt makes. It clears everything mermaid-lint check fails on except the
errors only a person can fix, which it then reports, at their lines in the
written file. Files are found as mermaid-lint finds them, and the config file
applies as it does to the lint run and to fmt.

  paths              Files or glob patterns to fix. Overrides default discovery.
  --indent <n|tab>   One indentation level: 1 to 8 spaces, or tab. Overrides the
                     config file's "fmt": { "indent": ... } (default: 4).
  --strict           Warnings left over fail the run too.
  --quiet            Print only failures and the summary: no warnings (unless
                     --strict), no progress, no left-unformatted notes.
  --no-semantic      Disable all semantic rule checks.
  --all, --no-gitignore, --include, --exclude, --ext, --changed, --since
                     Choose files as for a lint run; see mermaid-lint --help.

Exit codes:
  0  every file fixed and formatted, and nothing left to report
  1  findings remain that only a person can fix (or warnings, with --strict)
  2  usage error, a file that cannot be read or written, no files found, or
     (--changed / --since) not a git repo, unknown ref, or no merge base
`);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * Apply `--fix`'s mechanical fixes, then `fmt`'s layout, to one document.
 *
 * In this order because `fixText` keeps line counts, as markdownlint, remark
 * and textlint need of it, while `fmt` is free to change them: formatting
 * last lays out the fixed text, and nothing has to map lines through a
 * layout change.
 */
export function fixAndFormat(
  text: string,
  options: {
    path: string;
    fences: readonly FenceMarker[];
    indent?: number | 'tab';
  },
) {
  const fixed = fixText(text, { path: options.path, fences: options.fences });
  return formatTextWithReport(fixed, options);
}

export async function runFix(argv: string[]): Promise<number> {
  const args = parseArgs(argv, 'fix');
  if (args.help) {
    printFixHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printFixHelp(process.stderr);
    return 2;
  }

  const prepared = await prepareRun(args);
  if (typeof prepared === 'number') return prepared;
  const { files, rules, strict, fences, mermaid } = prepared;
  // Nothing changed is a clean run, as in the lint run, but say so.
  if (prepared.changedSince !== undefined && files.length === 0) {
    process.stderr.write('no changed files to fix\n');
    return 0;
  }

  const quiet = args.quiet;
  const showWarnings = !quiet || strict;
  const counts = createFindingCounts();
  // --indent, then the config file's fmt.indent, then formatText's default.
  const indent = args.indent ?? prepared.fmtIndent;
  let written = 0;
  let unformatted = 0;
  let ioErrors = 0;

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      ioErrors++;
      printUnreadable(file, err);
      continue;
    }
    const report = fixAndFormat(text, { path: file, fences, indent });
    unformatted += report.skipped.length;
    if (!quiet) {
      for (const { line, reason } of report.skipped) {
        process.stderr.write(
          `${chalk.cyan('note:')} ${file}:${line}: left unformatted: ${FORMAT_SKIP_REASONS[reason]}\n`,
        );
      }
    }
    if (report.text !== text) {
      try {
        writeFileSync(file, report.text, 'utf8');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        process.stderr.write(`error: cannot write ${file}: ${msg}\n`);
        ioErrors++;
        continue;
      }
      written++;
      if (!quiet) process.stderr.write(`${chalk.green('fixed:')} ${file}\n`);
    }
    // What is left, at its lines in the text as written.
    printFindings(
      file,
      await lintContent(file, report.text, rules, fences, mermaid),
      showWarnings,
      counts,
    );
  }

  const { blocks, failures, warnings } = counts;
  const strictFailure = strict && warnings > 0;
  const parts = [
    `${written > 0 ? chalk.green('fixed') : 'fixed'} ${count(written, 'file')}`,
  ];
  if (failures + ioErrors > 0) {
    parts.push(chalk.red(`${count(failures + ioErrors, 'failure')} left`));
  }
  if (showWarnings && warnings > 0) {
    parts.push(chalk.yellow(`${count(warnings, 'warning')} left`));
  }
  if (unformatted > 0) {
    parts.push(
      chalk.yellow(`${count(unformatted, 'diagram')} left unformatted`),
    );
  }
  process.stderr.write(
    `${count(blocks, 'diagram')} in ${count(files.length, 'file')} — ${parts.join(', ')}\n`,
  );
  if (ioErrors > 0) return 2;
  return failures > 0 || strictFailure ? 1 : 0;
}
