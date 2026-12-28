#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  type Diagnostic,
  type EngineVersions,
  type FenceMarker,
  REMOVED_RULES,
  type RemovedRule,
  type ResolvedRules,
  SYNTAX_RULE_ID,
  explainRule,
  fixText,
  getEngineVersions,
  isMermaidWarningId,
  isRuleId,
  removedRuleMessage,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import { parseArgs } from './args.js';
import { type LintCache, openLintCache } from './cache.js';
import { runCheck } from './check.js';
import { runDoctor } from './doctor.js';
import { runFix } from './fix.js';
import { runFmt } from './fmt.js';
import { type Engine, lintContent } from './lint-file.js';
import { runJsonMode, runSarifMode, version } from './machine-report.js';
import { createProgress } from './progress.js';
import { type StdinEntry, prepareRun } from './setup.js';
import {
  addFile,
  addUnreadable,
  createTally,
  formatRollup,
  shouldShowDoctorHint,
} from './stats.js';
import {
  createFindingCounts,
  printFindings,
  printUnreadable,
} from './text-report.js';
import { runWatch } from './watch.js';

function printHelp(): void {
  process.stdout.write(`Usage: mermaid-lint [--all] [--changed | --since <ref>] [--quiet] [--strict] [--no-semantic] [--render] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [--format text|json|sarif] [--fix] [--cache] [--cache-location <path>] [--watch] [paths...] [-]
       mermaid-lint explain <rule-id>
       mermaid-lint doctor [options] [paths...]
       mermaid-lint fmt [--check] [--diff] [--indent <n|tab>] [paths...] [-]
       mermaid-lint check [--strict] [--quiet] [paths...]
       mermaid-lint fix [--indent <n|tab>] [paths...]

  paths              Files or glob patterns to validate. Overrides default discovery.
  -                  Read from stdin: a bare diagram (cat file.mmd | mermaid-lint -)
                     or Markdown. Bare when its first statement is a diagram type.
  explain <rule-id>  Print a rule's default severity, scope, rationale and examples.
  doctor             Report on the repo's diagrams: types, largest, findings by
                     rule, suppressions. See mermaid-lint doctor --help.
  fmt                Lay out diagrams (indentation, blank lines); --check for CI.
                     See mermaid-lint fmt --help.
  check              Lint, then fmt --check, in one pass: the one command for CI
                     and pre-commit. See mermaid-lint check --help.
  fix                --fix, then fmt, written in place: the one fix for what
                     check reports. See mermaid-lint fix --help.
  (no args)          Default: git-tracked *.md / *.mdx / *.markdown / *.mdoc / *.markdoc / *.mmd / *.mermaid files.
  --all              Scan every supported file on disk; skips node_modules/.
  --no-gitignore     Scan filesystem instead of git-tracked files; finds gitignored docs.
  --include <glob>   Add a glob pattern to validate (repeatable; merges with positional paths).
  --exclude <glob>   Exclude files matching glob (repeatable; stacks with config ignore).
  --changed          Lint only files with uncommitted changes (staged, unstaged,
                     or untracked and not gitignored). Same as --since HEAD.
  --since <ref>      Lint only files changed since <ref>: the diff from the merge
                     base of <ref> and HEAD to the working tree, plus untracked
                     files. Narrows paths, globs, --all and config "files" too;
                     deleted files are skipped. Exits 0 if nothing changed, 2
                     outside a git repo or for an unknown ref.
  --ext <list>       Extra extensions for discovery, e.g. --ext crv,foo (repeatable;
                     merges with config "extensions"). Files named directly are
                     always linted regardless of extension.
  --quiet            Suppress warnings and per-file progress; only failures + summary.
                     (Progress is only ever printed to a terminal.)
                     With --strict, warnings fail the run and are still shown.
  --strict           Exit 1 if any warnings are present (in addition to errors).
  --no-semantic      Disable all semantic rule checks (e.g. duplicate node IDs).
                     Per-rule severity is configurable via the "rules" config key
                     ("off" | "warn" | "error").
  --render           Also render each diagram mermaid 13 parses, as a renderer
                     would: a defect only a render finds (a gantt task with no
                     start) is an error, and render warnings with no position
                     are reported at the diagram's first line. Slower; also
                     the config's "render": true.
  --format text      Human-readable output (default).
  --format json      Machine-readable JSON to stdout; stderr is silent.
  --format sarif     SARIF 2.1.0 to stdout for code scanning; stderr is silent.
  --fix              Fix mechanical errors in-place (arrow normalization,
                     missing colons, unclosed fences). mermaid-lint fix also
                     formats.
  --cache            Skip files unchanged since the last --cache run and replay
                     their stored results. Ignored with --fix and for stdin.
  --cache-location <path>
                     Where --cache keeps its file (default: .mermaidlintcache
                     in the current directory). Add it to .gitignore.
  --watch            Lint once, then keep running and re-lint each file when it
                     is saved, reprinting the findings (text output only; not
                     with --fix, --cache or -). Files and config are read at
                     start: restart to pick up new files. Ctrl+C to exit.
  (config)           mermaid-lint.config.js / .mermaidlintrc / package.json#mermaidLint

Exit codes:
  0  all blocks valid (and no error-severity findings or --strict warnings)
  1  a block failed to parse, an "error"-severity rule fired, or --strict + warnings
  2  usage error, IO error, no files found, or (--changed / --since) not a
     git repo, unknown ref, or no merge base
`);
}

async function runTextMode(
  files: string[],
  quiet: boolean,
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  engine: Engine,
  fix: boolean,
  stdinEntry?: StdinEntry,
  cache?: LintCache,
): Promise<number> {
  const counts = createFindingCounts();
  const tally = createTally();

  // Under --strict a warning fails the run, which makes it a failure for
  // reporting too — `--quiet` promises "only failures + summary", so silencing
  // it would exit 1 with nothing to act on.
  const showWarnings = !quiet || strict;
  const progress = createProgress(process.stderr, quiet);

  // `lintPath` decides how the text is read (see StdinEntry); `filePath` is
  // how it is reported.
  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
    lintPath = filePath,
  ) => {
    const result = await lintContent(
      lintPath,
      text,
      rules,
      fences,
      engine,
      fileCache,
    );
    addFile(tally, filePath, result);
    printFindings(filePath, result, showWarnings, counts);
  };

  if (stdinEntry) {
    progress(`scanning ${stdinEntry.path}`);
    const before = counts.blocks;
    await processContent(
      stdinEntry.path,
      stdinEntry.content,
      undefined,
      stdinEntry.lintPath,
    );
    // Read as Markdown and nothing found: most likely a bare diagram whose
    // header keyword is misspelled or unknown, which would otherwise pass.
    if (
      !quiet &&
      counts.blocks === before &&
      stdinEntry.content.trim() !== ''
    ) {
      process.stderr.write(
        'note: no Mermaid diagram on stdin. It is read as Markdown unless its first statement is a diagram type (flowchart, sequenceDiagram, ...).\n',
      );
    }
  }

  for (const file of files) {
    progress(`scanning ${file}`);
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      counts.failures++;
      addUnreadable(tally);
      printUnreadable(file, err);
      continue;
    }
    await processContent(file, text, cache);
  }

  const { blocks: blockCount, failures, warnings: warningCount } = counts;
  // Strict warnings make the run fail, so the summary must not call it valid.
  const strictFailure = strict && warningCount > 0;
  const resultStr =
    failures > 0
      ? chalk.red(`${failures} failure${failures !== 1 ? 's' : ''}`)
      : strictFailure
        ? ''
        : chalk.green('all valid');
  const warnStr =
    showWarnings && warningCount > 0
      ? chalk.yellow(`${warningCount} warning${warningCount !== 1 ? 's' : ''}`)
      : '';
  const summaryStr = [resultStr, warnStr].filter(Boolean).join(', ');
  const totalFiles = files.length + (stdinEntry ? 1 : 0);
  process.stderr.write(
    `checked ${blockCount} diagram${blockCount !== 1 ? 's' : ''} in ${totalFiles} file${totalFiles !== 1 ? 's' : ''} — ${summaryStr}\n`,
  );
  const rollup = formatRollup(tally);
  if (rollup !== null) process.stderr.write(`${rollup}\n`);
  printTypeDistribution(tally.types);
  if (
    shouldShowDoctorHint({
      isTTY: !!process.stderr.isTTY,
      quiet,
      ci: process.env.CI,
      diagrams: tally.diagrams,
      fix,
    })
  ) {
    process.stderr.write(
      chalk.dim('  run mermaid-lint doctor for a full report\n'),
    );
  }
  return failures > 0 || strictFailure ? 1 : 0;
}

function printTypeDistribution(types: Record<string, number>): void {
  const entries = Object.entries(types).sort((a, b) => b[1] - a[1]);
  if (entries.length < 2) return;
  const maxKeyLen = Math.max(...entries.map(([k]) => k.length));
  for (const [key, count] of entries) {
    process.stderr.write(`  ${key.padEnd(maxKeyLen)}  ${count}\n`);
  }
}

function printExplainUsage(out: NodeJS.WritableStream = process.stderr): void {
  out.write(`Usage: mermaid-lint explain <rule-id>

  rule-id            A semantic rule id, e.g. duplicate-ids, no-self-loop.
                     See docs/semantic-rules.md for the full rule list.
                     A mermaid 13 warning code, e.g. mermaid/STYLE_UNKNOWN_NODE,
                     is explained by mermaid-warnings.
`);
}

/**
 * Rule descriptions are written for a Markdown table, so code is in backticks.
 * On a color terminal the color carries that distinction and the backticks are
 * noise. Without color they are the only thing separating code from prose —
 * "so `a/` repeats `a`" does not survive losing them — so they stay.
 */
function formatRuleDescription(desc: string): string {
  if (chalk.level === 0) return desc;
  return desc.replace(/`([^`]+)`/g, (_match, code: string) => chalk.cyan(code));
}

function runExplain(args: string[]): number {
  // Anywhere in the list, as the top-level parser treats it: `explain
  // no-self-loop --help` is a request for help, not a stray argument.
  if (args.includes('--help') || args.includes('-h')) {
    printExplainUsage(process.stdout);
    return 0;
  }
  if (args.length === 0) {
    printExplainUsage(process.stderr);
    return 2;
  }
  if (args.length > 1) {
    process.stderr.write(`error: unexpected argument "${args[1]}"\n`);
    printExplainUsage(process.stderr);
    return 2;
  }
  const asked = args[0];
  // A mermaid warning code is explained by its group, `mermaid-warnings`.
  const code = isMermaidWarningId(asked) ? asked : undefined;
  const ruleArg = code === undefined ? asked : 'mermaid-warnings';
  if (Object.hasOwn(REMOVED_RULES, ruleArg)) {
    process.stderr.write(
      `error: ${removedRuleMessage(ruleArg, REMOVED_RULES[ruleArg] as RemovedRule)}\n`,
    );
    return 2;
  }
  if (!isRuleId(ruleArg)) {
    process.stderr.write(
      `error: unknown rule id "${ruleArg}"\nSee https://mermaidlint.com/rules/ for the full rule list.\n`,
    );
    return 2;
  }
  const {
    defaultSeverity: severity,
    docsScope,
    description,
    examples,
    docsUrl,
  } = explainRule(ruleArg);
  const indent = (source: string) => source.replace(/^(?=.)/gm, '    ');
  const about =
    code === undefined
      ? ''
      : `${chalk.bold(code)} is the mermaid 13 warning code ${code.slice('mermaid/'.length)}, one of the codes the rule mermaid-warnings reports.\n\n`;
  const configure =
    code === undefined
      ? `rules: { "${ruleArg}": "off" | "warn" | "error" }`
      : `rules: { "${code}": "off" | "warn" | "error" } (this code), or { "${ruleArg}": ... } (every code)`;
  process.stdout.write(
    `${about}${chalk.bold(ruleArg)} (${severity}, ${docsScope})\n\n${formatRuleDescription(description)}.\n\nIncorrect:\n\n${indent(examples.incorrect)}\n\nCorrect:\n\n${indent(examples.correct)}\n\nConfigure: ${configure}\nDocs: ${docsUrl}\n`,
  );
  return 0;
}

async function main(argv: string[]): Promise<number> {
  if (argv[0] === 'explain') {
    return runExplain(argv.slice(1));
  }
  if (argv[0] === 'doctor') {
    return runDoctor(argv.slice(1), version);
  }
  if (argv[0] === 'fmt') {
    return runFmt(argv.slice(1));
  }
  if (argv[0] === 'check') {
    return runCheck(argv.slice(1));
  }
  if (argv[0] === 'fix') {
    return runFix(argv.slice(1));
  }
  const args = parseArgs(argv, 'lint');
  if (args.help) {
    printHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printHelp();
    return 2;
  }

  const prepared = await prepareRun(args, { configFormat: true });
  if (typeof prepared === 'number') return prepared;
  const { files, rules, strict, fences, mermaid, render, stdinEntry } =
    prepared;
  const engine: Engine = { mermaid, render };
  const format = args.format ?? prepared.configFormat ?? 'text';

  // Nothing changed is a clean run, not a missing-files error — but say so,
  // so it cannot be mistaken for a pass over the whole repo. JSON mode keeps
  // stderr silent and reports an empty, still-parseable result instead, and
  // so does SARIF mode: code-scanning uploads expect a log on every run.
  if (prepared.changedSince !== undefined && files.length === 0) {
    if (format === 'json')
      return runJsonMode([], rules, strict, fences, engine);
    if (format === 'sarif')
      return runSarifMode([], rules, strict, fences, engine);
    process.stderr.write('no changed files to lint\n');
    return 0;
  }

  // Watch mode prints text whatever the config's `format` says: there is no
  // one JSON or SARIF document in a run that never ends.
  if (args.watch) {
    return runWatch({
      files,
      rules,
      fences,
      engine,
      strict,
      quiet: args.quiet,
    });
  }

  if (args.fix) {
    // A rule-backed fix follows its rule, as the lint below reads it.
    const fixRules = { rules };
    if (stdinEntry) {
      const fixed = fixText(stdinEntry.content, {
        path: stdinEntry.lintPath,
        fences,
        ...fixRules,
      });
      process.stdout.write(fixed);
      return 0;
    }
    for (const file of files) {
      let content: string;
      try {
        content = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const fixed = fixText(content, { path: file, fences, ...fixRules });
      if (fixed !== content) {
        writeFileSync(file, fixed, 'utf8');
        process.stderr.write(`fixed: ${file}\n`);
      }
    }
  }

  // `--fix` rewrites files mid-run, and stdin has no file to key on: both
  // bypass the cache (a stdin-only run neither reads nor writes it).
  const cache =
    args.cache && !args.fix && files.length > 0
      ? openLintCache({
          location: args.cacheLocation,
          cliVersion: version,
          mermaid,
          render,
          rules,
          fences,
        })
      : undefined;

  const exitCode =
    format === 'json'
      ? await runJsonMode(files, rules, strict, fences, engine, {
          stdinEntry,
          cache,
        })
      : format === 'sarif'
        ? await runSarifMode(files, rules, strict, fences, engine, {
            stdinEntry,
            cache,
          })
        : await runTextMode(
            files,
            args.quiet,
            rules,
            strict,
            fences,
            engine,
            args.fix,
            stdinEntry,
            cache,
          );

  if (cache) {
    try {
      cache.save();
    } catch (err: unknown) {
      // A cache that cannot be written costs the next run its speed-up, not
      // its result. JSON and SARIF output keep stderr silent.
      if (format === 'text') {
        const msg = err instanceof Error ? err.message : String(err);
        process.stderr.write(
          `warning: cannot write cache ${args.cacheLocation}: ${msg}\n`,
        );
      }
    }
  }
  return exitCode;
}

/**
 * Resolves once everything written to `stream` has gone out. A pipe takes
 * about 64 KB at once and the rest later, so exiting right after a write
 * loses the rest: a long JSON or SARIF report reached its reader cut off
 * mid-string (up to 0.86.1). A reader that has gone away (`| head`) ends the
 * wait too: there is nobody left to write to.
 */
function flushed(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    stream.once('error', () => resolve());
    stream.write('', () => resolve());
  });
}

const code = await main(process.argv.slice(2));
await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
process.exit(code);
