import { readFileSync, writeFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  type FenceMarker,
  fixText,
  formatTextWithReport,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { DIFF_STYLE, unifiedDiff } from './diff.js';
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
  out.write(`Usage: mermaid-lint fix [--check] [--diff] [--indent <n|tab>] [--strict] [--quiet] [--no-semantic] [--all] [--changed | --since <ref>] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [paths...] [-]

Fix what can be fixed, and write it: first the mechanical fixes --fix makes
(flowchart "->" arrows, missing sequence colons, unclosed fences), then the
layout fmt makes. It clears everything mermaid-lint check fails on except the
errors only a person can fix, which it then reports, at their lines in the
written file. Files are found as mermaid-lint finds them, and the config file
applies as it does to the lint run and to fmt.

  paths              Files or glob patterns to fix. Overrides default discovery.
  -                  Fix stdin, as a lint run reads it (a bare diagram, or
                     Markdown), and write the result to stdout; what is left to
                     report goes to stderr. Cannot be combined with paths.
  --check            Write nothing; list the files fix would change, and exit 1
                     if there are any.
  --diff             With --check (which it implies), print a unified diff of
                     each file fix would change, instead of its name. What is
                     left to report goes to stderr, so stdout is only the diff.
  --indent <n|tab>   One indentation level: 1 to 8 spaces, or tab. Overrides the
                     config file's "fmt": { "indent": ... } (default: 4).
  --strict           Warnings left over fail the run too.
  --quiet            Print only failures and the summary: no warnings (unless
                     --strict), no progress, no left-unformatted notes.
  --no-semantic      Disable all semantic rule checks.
  --all, --no-gitignore, --include, --exclude, --ext, --changed, --since
                     Choose files as for a lint run; see mermaid-lint --help.

Exit codes:
  0  every file fixed and formatted (or, with --check, nothing to change), and
     nothing left to report
  1  findings remain that only a person can fix (or warnings, with --strict),
     or, with --check or --diff, a file fix would change
  2  usage error, stdin combined with paths, a file that cannot be read or
     written, no files found, or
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
  const { files, rules, strict, fences, stdinEntry } = prepared;
  if (stdinEntry && files.length > 0) {
    // stdout carries one document; fixing paths too would either mix them
    // into it or rewrite files the caller expected left alone.
    process.stderr.write('error: - cannot be combined with paths for fix\n');
    return 2;
  }
  // Nothing changed is a clean run, as in the lint run, but say so.
  if (prepared.changedSince !== undefined && files.length === 0) {
    process.stderr.write('no changed files to fix\n');
    return 0;
  }

  const quiet = args.quiet;
  const dryRun = args.check;
  const showWarnings = !quiet || strict;
  // When stdout carries a document (stdin) or a diff, findings go to stderr
  // so stdout can be piped as it is.
  const findingsOut =
    stdinEntry !== undefined || args.diff ? process.stderr : process.stdout;
  const counts = createFindingCounts();
  // --indent, then the config file's fmt.indent, then formatText's default.
  const indent = args.indent ?? prepared.fmtIndent;
  let changed = 0;
  let unformatted = 0;
  let ioErrors = 0;

  /**
   * Fix and lay out one document, then report what is left at its lines in
   * the result. `name` is how it is reported; `path` decides how it is read
   * (`<stdin>.mmd` for a bare diagram on stdin), as in the lint run. Returns
   * the result, or undefined when it could not be written.
   */
  const fixDocument = async (
    name: string,
    path: string,
    text: string,
    write: ((result: string) => void) | undefined,
  ) => {
    const report = fixAndFormat(text, { path, fences, indent });
    unformatted += report.skipped.length;
    if (!quiet) {
      for (const { line, reason } of report.skipped) {
        process.stderr.write(
          `${chalk.cyan('note:')} ${name}:${line}: left unformatted: ${FORMAT_SKIP_REASONS[reason]}\n`,
        );
      }
    }
    if (report.text !== text) {
      if (args.diff) {
        process.stdout.write(unifiedDiff(name, text, report.text, DIFF_STYLE));
      } else if (dryRun) {
        // As fmt --check: a file by name; stdin only in the summary.
        if (write) process.stdout.write(`${name}\n`);
      } else if (write) {
        try {
          write(report.text);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          process.stderr.write(`error: cannot write ${name}: ${msg}\n`);
          ioErrors++;
          return undefined;
        }
        if (!quiet) process.stderr.write(`${chalk.green('fixed:')} ${name}\n`);
      }
      changed++;
    }
    // What is left, at its lines in the text as written (or as it would be).
    printFindings(
      name,
      await lintContent(path, report.text, rules, fences),
      showWarnings,
      counts,
      findingsOut,
    );
    return report.text;
  };

  if (stdinEntry) {
    const result = await fixDocument(
      '<stdin>',
      stdinEntry.lintPath,
      stdinEntry.content,
      undefined,
    );
    // Unchanged or not, the whole document goes back out, as fmt - does.
    if (!dryRun && result !== undefined) process.stdout.write(result);
  }

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      ioErrors++;
      printUnreadable(file, err);
      continue;
    }
    await fixDocument(file, file, text, (result) =>
      writeFileSync(file, result, 'utf8'),
    );
  }

  const { blocks, failures, warnings } = counts;
  const strictFailure = strict && warnings > 0;
  const documents = files.length + (stdinEntry ? 1 : 0);
  // What changed (or would): a count of files, or stdin by name.
  const what = !stdinEntry
    ? count(changed, 'file')
    : changed > 0
      ? '<stdin>'
      : 'nothing';
  const parts = !dryRun
    ? [`${changed > 0 ? chalk.green('fixed') : 'fixed'} ${what}`]
    : changed > 0
      ? [chalk.red(`${what} would be fixed`)]
      : [chalk.green('nothing to fix')];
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
  const hint =
    dryRun && changed > 0 && !stdinEntry ? '; run mermaid-lint fix' : '';
  process.stderr.write(
    `${count(blocks, 'diagram')} in ${count(documents, 'file')} — ${parts.join(', ')}${hint}\n`,
  );
  if (ioErrors > 0) return 2;
  if (dryRun && changed > 0) return 1;
  return failures > 0 || strictFailure ? 1 : 0;
}
