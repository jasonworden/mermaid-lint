import { readFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  formatText,
  formatTextWithReport,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { openLintCache } from './cache.js';
import { DIFF_STYLE, unifiedDiff } from './diff.js';
import { type Engine, lintContent } from './lint-file.js';
import {
  type LayoutCheck,
  runJsonMode,
  runSarifMode,
  version,
} from './machine-report.js';
import { createProgress } from './progress.js';
import { prepareRun } from './setup.js';
import {
  createFindingCounts,
  printFindings,
  printUnreadable,
} from './text-report.js';

/** The command `check` names as the way to clear what it found. */
export const CHECK_FIX_HINT = 'mermaid-lint fix';

export function printCheckHelp(
  out: NodeJS.WritableStream = process.stdout,
): void {
  out.write(`Usage: mermaid-lint check [--diff] [--format text|json|sarif] [--cache] [--cache-location <path>] [--strict] [--quiet] [--no-semantic] [--render] [--all] [--changed | --since <ref>] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [paths...] [-]

Lint every diagram, then check its layout as mermaid-lint fmt --check does,
in one pass over one set of files: the check to run in CI and pre-commit.
Both checks always run, so one run reports everything. Files are found as
mermaid-lint finds them, and the config file applies as it does to each
command: "rules", "semantic", "strict" and "render" to the lint, "fmt.indent" to the
layout check, and "files", "ignore", "extensions" and "fences" to both.
check writes nothing.

For each file, its lint findings come first (as mermaid-lint prints them),
then "<file>: would reformat" if fmt would change it. A diagram fmt leaves
unformatted (a "%% mermaid-lint-fmt: off" line, unbalanced blocks) is noted
on stderr, as fmt notes it, and is not a failure.

  paths              Files or glob patterns to check. Overrides default discovery.
  -                  Check stdin, as a lint run reads it (a bare diagram, or
                     Markdown), reported as <stdin>. Cannot be combined with
                     paths.
  --diff             For each file that would be reformatted, print the unified
                     diff fmt would apply (as mermaid-lint fmt --diff prints
                     it) in place of "<file>: would reformat".
  --strict           Warnings fail the run too.
  --quiet            Print only failures and the summary: no warnings (unless
                     --strict), no progress, no left-unformatted notes.
  --no-semantic      Disable all semantic rule checks.
  --render           Lint with the render check, as mermaid-lint --render does.
  --all, --no-gitignore, --include, --exclude, --ext, --changed, --since
                     Choose files as for a lint run; see mermaid-lint --help.
  --format json      The lint run's JSON report on stdout, plus each file's
                     "formatted" and the summary's "reformat"; stderr is silent.
  --format sarif     The lint run's SARIF, plus a "mermaid-format" result for
                     each file fmt would reformat; stderr is silent.
  --cache            Skip linting files unchanged since the last --cache run (of
                     check or mermaid-lint), sharing the lint run's cache. The
                     layout check always runs.
  --cache-location <path>
                     Where --cache keeps its file (default: .mermaidlintcache).

Exit codes:
  0  every diagram valid and every file formatted
  1  a lint failure (as for mermaid-lint), or a file that would be reformatted
  2  usage error, stdin combined with paths, a file that cannot be read, no
     files found, or
     (--changed / --since) not a git repo, unknown ref, or no merge base
`);
}

/** The 1-based first line at which two texts differ. */
export function firstChangedLine(before: string, after: string): number {
  const a = before.split('\n');
  const b = after.split('\n');
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i + 1;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export async function runCheck(argv: string[]): Promise<number> {
  const args = parseArgs(argv, 'check');
  if (args.help) {
    printCheckHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printCheckHelp(process.stderr);
    return 2;
  }
  const prepared = await prepareRun(args);
  if (typeof prepared === 'number') return prepared;
  const { files, rules, strict, fences, mermaid, render, stdinEntry } =
    prepared;
  const engine: Engine = { mermaid, render };
  if (stdinEntry && files.length > 0) {
    // As for fmt: one document per run when it comes from stdin.
    process.stderr.write('error: - cannot be combined with paths for check\n');
    return 2;
  }
  const fmtOptions = { fences, indent: prepared.fmtIndent };
  // The lint run's cache, shared with it: only the lint is cached. The layout
  // check is cheap string work, so it runs every time and can never replay a
  // stale verdict (after an fmt.indent change, say). Stdin is never cached.
  const cache =
    args.cache && files.length > 0
      ? openLintCache({
          location: args.cacheLocation,
          cliVersion: version,
          mermaid,
          render,
          rules,
          fences,
        })
      : undefined;
  /** Write the cache; a failure costs the next run its speed, not its result. */
  const saveCache = (warn: boolean) => {
    try {
      cache?.save();
    } catch (err: unknown) {
      if (warn) {
        const msg = err instanceof Error ? err.message : String(err);
        process.stderr.write(
          `warning: cannot write cache ${args.cacheLocation}: ${msg}\n`,
        );
      }
    }
  };
  if (args.diff && (args.format === 'json' || args.format === 'sarif')) {
    process.stderr.write(
      `error: --diff cannot be combined with --format ${args.format}\n`,
    );
    return 2;
  }
  // The config's `format` belongs to the lint run; check reads only --format.
  if (args.format === 'json' || args.format === 'sarif') {
    // As the lint run's: stderr stays silent, and nothing changed is an
    // empty, still-parseable report.
    const layout: LayoutCheck = (path, text) => {
      const formatted = formatText(text, { ...fmtOptions, path });
      return formatted === text
        ? { formatted: true }
        : { formatted: false, line: firstChangedLine(text, formatted) };
    };
    const run = args.format === 'json' ? runJsonMode : runSarifMode;
    // An unreadable file exits 2, as in check's text mode.
    const code = await run(files, rules, strict, fences, engine, {
      stdinEntry,
      cache,
      layout,
      unreadableExitCode: 2,
    });
    // JSON and SARIF keep stderr silent, as in the lint run.
    saveCache(false);
    return code;
  }
  // Nothing changed is a clean run, as in the lint run, but say so.
  if (prepared.changedSince !== undefined && files.length === 0) {
    process.stderr.write('no changed files to check\n');
    return 0;
  }

  const quiet = args.quiet;
  // As in the lint run: under --strict a warning is a failure, so it shows.
  const showWarnings = !quiet || strict;
  const progress = createProgress(process.stderr, quiet);
  const counts = createFindingCounts();
  let reformat = 0;
  let unformatted = 0;
  let unreadable = 0;

  /**
   * Check one document: lint it, then lay it out. `name` is how it is
   * reported; `path` decides how it is read (`<stdin>.mmd` for a bare
   * diagram on stdin), as in the lint run.
   */
  const checkDocument = async (
    name: string,
    path: string,
    text: string,
    fileCache?: typeof cache,
  ) => {
    printFindings(
      name,
      await lintContent(path, text, rules, fences, engine, fileCache),
      showWarnings,
      counts,
    );
    const report = formatTextWithReport(text, { ...fmtOptions, path });
    unformatted += report.skipped.length;
    if (!quiet) {
      for (const { line, reason } of report.skipped) {
        process.stderr.write(
          `${chalk.cyan('note:')} ${name}:${line}: left unformatted: ${FORMAT_SKIP_REASONS[reason]}\n`,
        );
      }
    }
    if (report.text !== text) {
      reformat++;
      process.stdout.write(
        args.diff
          ? unifiedDiff(name, text, report.text, DIFF_STYLE)
          : `${chalk.bold(name)}: ${chalk.yellow('would reformat')}\n`,
      );
    }
  };

  if (stdinEntry) {
    await checkDocument('<stdin>', stdinEntry.lintPath, stdinEntry.content);
  }
  // One pass, one file at a time: read it once, lint it, then lay it out.
  for (const file of files) {
    progress(`checking ${file}`);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      unreadable++;
      printUnreadable(file, err);
      continue;
    }
    await checkDocument(file, file, text, cache);
  }
  saveCache(true);
  const documents = files.length + (stdinEntry ? 1 : 0);

  const { blocks, failures, warnings } = counts;
  const strictFailure = strict && warnings > 0;
  const parts: string[] = [];
  if (failures + unreadable > 0) {
    parts.push(chalk.red(count(failures + unreadable, 'failure')));
  }
  if (showWarnings && warnings > 0) {
    parts.push(chalk.yellow(count(warnings, 'warning')));
  }
  if (reformat > 0) {
    parts.push(chalk.red(`${count(reformat, 'file')} would be reformatted`));
  }
  if (unformatted > 0) {
    parts.push(
      chalk.yellow(`${count(unformatted, 'diagram')} left unformatted`),
    );
  }
  const failed = failures > 0 || strictFailure || reformat > 0;
  if (parts.length === 0 || (!failed && unreadable === 0)) {
    parts.unshift(chalk.green('all valid and formatted'));
  }
  process.stderr.write(
    `checked ${count(blocks, 'diagram')} in ${count(documents, 'file')} — ${parts.join(', ')}\n`,
  );
  // One command clears both: mechanical fixes, then the layout. Errors it
  // cannot fix are still reported by the run it ends with.
  if (failures > 0 || strictFailure || reformat > 0) {
    process.stderr.write(
      `run ${CHECK_FIX_HINT} to fix what can be fixed and reformat\n`,
    );
  }
  if (unreadable > 0) return 2;
  return failed ? 1 : 0;
}
