#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  ALL_FENCE_MARKERS,
  ChangedFilesError,
  type Diagnostic,
  type DocumentLintResult,
  type FenceMarker,
  type ResolvedRules,
  SYNTAX_RULE_ID,
  discoverFiles,
  explainRule,
  fixText,
  getEngineVersions,
  isFenceMarker,
  isRuleId,
  isRuleSeverity,
  lintDocument,
  loadConfig,
  parseFileDirectives,
  resolveRules,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import fg from 'fast-glob';
import { type CachedBlock, LintCache, cacheKey, hashContent } from './cache.js';
import {
  type SarifFileInput,
  type SarifReadError,
  buildSarif,
} from './sarif.js';
import {
  addFile,
  addUnreadable,
  createTally,
  formatRollup,
  shouldShowDoctorHint,
} from './stats.js';

const { version } = createRequire(import.meta.url)('../package.json') as {
  version: string;
};

const FORMATS = ['text', 'json', 'sarif'] as const;
type Format = (typeof FORMATS)[number];

function isFormat(value: unknown): value is Format {
  return (FORMATS as readonly unknown[]).includes(value);
}

interface Args {
  quiet: boolean;
  all: boolean;
  paths: string[];
  help: boolean;
  format: Format | null;
  noSemantic: boolean;
  strict: boolean;
  noGitignore: boolean;
  stdin: boolean;
  include: string[];
  exclude: string[];
  ext: string[];
  error: string | null;
  fix: boolean;
  changed: boolean;
  since: string | null;
  cache: boolean;
  cacheLocation: string;
}

interface DiagramResult {
  line: number;
  col: number;
  type: string;
  ok: boolean;
  error?: {
    message: string;
    line?: number;
    col?: number;
    raw?: string;
    suggestion?: string;
    fixable?: boolean;
  };
  warnings: Array<{
    rule: string;
    message: string;
    line?: number;
    severity: 'warn' | 'error';
  }>;
}

interface FileResult {
  path: string;
  diagrams: DiagramResult[];
  /** Document-level findings: file-scope directive problems and unused file directives. */
  warnings: DiagramResult['warnings'];
}

interface JsonOutput {
  version: string;
  files: FileResult[];
  summary: {
    files: number;
    diagrams: number;
    ok: number;
    errors: number;
    warnings: number;
    types: Record<string, number>;
  };
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    quiet: false,
    all: false,
    paths: [],
    help: false,
    format: null,
    noSemantic: false,
    strict: false,
    noGitignore: false,
    stdin: false,
    include: [],
    exclude: [],
    ext: [],
    error: null,
    fix: false,
    changed: false,
    since: null,
    cache: false,
    cacheLocation: '.mermaidlintcache',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-') args.stdin = true;
    else if (a === '--quiet') args.quiet = true;
    else if (a === '--all') args.all = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--no-gitignore') args.noGitignore = true;
    else if (a === '--format') {
      const val = argv[++i];
      if (!isFormat(val)) {
        args.error = `--format must be text, json, or sarif${val ? `, got: ${val}` : ''}`;
        break;
      }
      args.format = val;
    } else if (a.startsWith('--format=')) {
      const val = a.slice('--format='.length);
      if (!isFormat(val)) {
        args.error = `--format must be text, json, or sarif, got: ${val}`;
        break;
      }
      args.format = val;
    } else if (a === '--no-semantic') args.noSemantic = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '--fix') args.fix = true;
    else if (a === '--changed') args.changed = true;
    else if (a === '--since' || a.startsWith('--since=')) {
      const val = a.startsWith('--since=')
        ? a.slice('--since='.length)
        : argv[++i];
      // A ref never starts with `-`; this is the next flag, not a ref.
      if (!val || val.startsWith('-')) {
        args.error = '--since requires a git ref (e.g. --since origin/main)';
        break;
      }
      args.since = val;
    } else if (a === '--cache') args.cache = true;
    else if (a === '--cache-location' || a.startsWith('--cache-location=')) {
      const val = a.startsWith('--cache-location=')
        ? a.slice('--cache-location='.length)
        : argv[++i];
      if (!val) {
        args.error = '--cache-location requires a path argument';
        break;
      }
      args.cacheLocation = val;
    } else if (a === '--include' || a.startsWith('--include=')) {
      const val = a.startsWith('--include=')
        ? a.slice('--include='.length)
        : argv[++i];
      if (!val) {
        args.error = '--include requires a glob argument';
        break;
      }
      args.include.push(val);
    } else if (a === '--exclude' || a.startsWith('--exclude=')) {
      const val = a.startsWith('--exclude=')
        ? a.slice('--exclude='.length)
        : argv[++i];
      if (!val) {
        args.error = '--exclude requires a glob argument';
        break;
      }
      args.exclude.push(val);
    } else if (a === '--ext' || a.startsWith('--ext=')) {
      const val = a.startsWith('--ext=') ? a.slice('--ext='.length) : argv[++i];
      if (!val) {
        args.error = '--ext requires an extension argument (e.g. --ext crv)';
        break;
      }
      args.ext.push(...val.split(','));
    } else if (a.startsWith('--')) {
      args.error = `unknown flag: ${a}`;
      break;
    } else args.paths.push(a);
  }
  if (!args.error && args.changed && args.since !== null) {
    args.error =
      '--changed and --since cannot be combined (--changed is --since HEAD)';
  }
  return args;
}

function expandGlobs(paths: string[]): string[] {
  return paths.flatMap((p) => {
    if (!/[*?{[]/.test(p)) return [p];
    // cmd and PowerShell do not expand globs, so on Windows a pattern arrives
    // with the separators the user typed — and fast-glob reads `\` as an
    // escape, never a separator, so `docs\*.md` would match nothing. Only on
    // win32: elsewhere `\` is a legal filename character and a real escape.
    const pattern = process.platform === 'win32' ? p.replaceAll('\\', '/') : p;
    try {
      return fg.sync(pattern, { dot: false, onlyFiles: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(
        `warning: glob expansion failed for "${p}": ${msg}\n`,
      );
      return [];
    }
  });
}

function printHelp(): void {
  process.stdout.write(`Usage: mermaid-lint [--all] [--changed | --since <ref>] [--quiet] [--strict] [--no-semantic] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [--format text|json|sarif] [--fix] [--cache] [--cache-location <path>] [paths...] [-]
       mermaid-lint explain <rule-id>

  paths              Files or glob patterns to validate. Overrides default discovery.
  -                  Read from stdin (pipe: cat file.mmd | mermaid-lint -).
  explain <rule-id>  Print a rule's default severity, scope, and rationale.
  (no args)          Default: git-tracked *.md / *.mdx / *.markdown / *.mmd files.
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
  --quiet            Suppress per-file progress and warnings; only failures + summary.
                     With --strict, warnings fail the run and are still shown.
  --strict           Exit 1 if any warnings are present (in addition to errors).
  --no-semantic      Disable all semantic rule checks (e.g. duplicate node IDs).
                     Per-rule severity is configurable via the "rules" config key
                     ("off" | "warn" | "error").
  --format text      Human-readable output (default).
  --format json      Machine-readable JSON to stdout; stderr is silent.
  --format sarif     SARIF 2.1.0 to stdout for code scanning; stderr is silent.
  --fix              Fix mechanical errors in-place (arrow normalization,
                     missing colons, unclosed fences).
  --cache            Skip files unchanged since the last --cache run and replay
                     their stored results. Ignored with --fix and for stdin.
  --cache-location <path>
                     Where --cache keeps its file (default: .mermaidlintcache
                     in the current directory). Add it to .gitignore.
  (config)           mermaid-lint.config.js / .mermaidlintrc / package.json#mermaidLint

Exit codes:
  0  all blocks valid (and no error-severity findings or --strict warnings)
  1  a block failed to parse, an "error"-severity rule fired, or --strict + warnings
  2  usage error, IO error, no files found, or (--changed / --since) not a
     git repo, unknown ref, or no merge base
`);
}

async function readStdin(): Promise<string> {
  process.stdin.setEncoding('utf8');
  let out = '';
  for await (const chunk of process.stdin) out += chunk as string;
  return out;
}

/** One file's lint results: each diagram's, then the document-level findings. */
interface LintedFile {
  blocks: CachedBlock[];
  /** File-scope directive problems and unused file directives. */
  document: Diagnostic[];
  /** The full result when the file was linted rather than replayed. */
  fresh?: DocumentLintResult;
}

/**
 * Lint one file's contents into the per-diagram results both formatters read.
 *
 * With a cache, a file whose contents hash to the stored entry is answered
 * from it, and a fresh result is stored for the next run. The cache holds
 * exactly what this returns, so a replayed run formats the same bytes as a
 * fresh one.
 */
async function lintContent(
  filePath: string,
  text: string,
  rules: ResolvedRules,
  fences: readonly FenceMarker[],
  cache?: LintCache,
): Promise<LintedFile> {
  const hash = cache ? hashContent(text) : '';
  const hit = cache?.get(filePath, hash);
  if (hit) return { blocks: hit, document: [] };
  const result = await lintDocument(filePath, text, { fences }, rules);
  const blocks: CachedBlock[] = result.blocks.map(({ block, diagnostics }) => ({
    line: block.line,
    col: block.col,
    type: block.type,
    diagnostics,
  }));
  cache?.set(filePath, hash, blocks);
  return { blocks, document: result.document, fresh: result };
}

async function runTextMode(
  files: string[],
  quiet: boolean,
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  fix: boolean,
  stdinEntry?: { path: string; content: string },
  cache?: LintCache,
): Promise<number> {
  let blockCount = 0;
  let failures = 0;
  let warningCount = 0;
  const tally = createTally();

  // Under --strict a warning fails the run, which makes it a failure for
  // reporting too — `--quiet` promises "only failures + summary", so silencing
  // it would exit 1 with nothing to act on.
  const showWarnings = !quiet || strict;

  // A non-syntax finding: an "error"-severity one fails the run like a parse
  // error; a warning only counts (and prints unless --quiet).
  const reportFinding = (path: string, d: Diagnostic) => {
    if (d.severity === 'error') {
      failures++;
      process.stdout.write(
        `${chalk.bold(path)}:${d.line}:${d.column}: ${chalk.red('error:')} ${d.ruleId}: ${d.message}\n`,
      );
    } else {
      warningCount++;
      if (showWarnings) {
        process.stdout.write(
          `${chalk.bold(path)}:${d.line}:${d.column}: ${chalk.yellow('warning:')} ${d.ruleId}: ${d.message}\n`,
        );
      }
    }
  };

  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
  ) => {
    const { blocks, document, fresh } = await lintContent(
      filePath,
      text,
      rules,
      fences,
      fileCache,
    );
    if (fresh) {
      addFile(
        tally,
        filePath,
        fresh,
        fileDirectivesOf(filePath, text, fresh.blocks),
      );
    }
    for (const block of blocks) {
      blockCount++;
      for (const d of block.diagnostics) {
        if (d.ruleId === SYNTAX_RULE_ID) {
          failures++;
          const msg = d.message.replace(/\s*\n\s*/g, ' | ');
          const fixableSuffix = d.fixable ? ' (fixable with --fix)' : '';
          process.stdout.write(
            `${chalk.bold(filePath)}:${d.line}:${d.column}: ${chalk.red('parse error:')} ${msg}${fixableSuffix}\n`,
          );
          if (d.suggestion !== undefined) {
            process.stdout.write(`  did you mean: ${d.suggestion}\n`);
          }
        } else {
          reportFinding(filePath, d);
        }
      }
    }
    for (const d of document) reportFinding(filePath, d);
  };

  if (stdinEntry) {
    if (!quiet)
      process.stderr.write(chalk.dim(`scanning ${stdinEntry.path}\n`));
    await processContent(stdinEntry.path, stdinEntry.content);
  }

  for (const file of files) {
    if (!quiet) process.stderr.write(chalk.dim(`scanning ${file}\n`));
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      failures++;
      addUnreadable(tally);
      const msg = err instanceof Error ? err.message : String(err);
      process.stdout.write(
        `${chalk.bold(file)}:0:0: ${chalk.red('parse error:')} cannot read file: ${msg}\n`,
      );
      continue;
    }
    await processContent(file, text, cache);
  }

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

async function runJsonMode(
  files: string[],
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  stdinEntry?: { path: string; content: string },
  cache?: LintCache,
): Promise<number> {
  let failures = 0;
  let totalWarnings = 0;
  let errorFindings = 0;
  let warnFindings = 0;
  const fileResults: FileResult[] = [];
  const tally = createTally();

  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
  ) => {
    const diagrams: DiagramResult[] = [];
    const { blocks, document, fresh } = await lintContent(
      filePath,
      text,
      rules,
      fences,
      fileCache,
    );
    if (fresh) {
      addFile(
        tally,
        filePath,
        fresh,
        fileDirectivesOf(filePath, text, fresh.blocks),
      );
    }
    const toWarning = (d: Diagnostic) => ({
      rule: d.ruleId,
      message: d.message,
      line: d.line,
      severity: d.severity === 'error' ? ('error' as const) : ('warn' as const),
    });
    for (const block of blocks) {
      const { diagnostics } = block;
      const syntaxDiag = diagnostics.find((d) => d.ruleId === SYNTAX_RULE_ID);
      const warningDiags = diagnostics.filter(
        (d) => d.ruleId !== SYNTAX_RULE_ID,
      );
      totalWarnings += warningDiags.length;
      for (const d of warningDiags) {
        if (d.severity === 'error') errorFindings++;
        else warnFindings++;
      }
      const dr: DiagramResult = {
        line: block.line,
        col: block.col,
        type: block.type,
        ok: !syntaxDiag,
        warnings: warningDiags.map(toWarning),
      };
      if (syntaxDiag) {
        failures++;
        dr.error = {
          message: syntaxDiag.message,
          line: syntaxDiag.line,
          col: syntaxDiag.column,
          raw: syntaxDiag.raw,
          suggestion: syntaxDiag.suggestion,
          fixable: syntaxDiag.fixable,
        };
      }
      diagrams.push(dr);
    }
    // Document-level findings are counted like diagram warnings: toward
    // summary.warnings, and by severity toward the exit code.
    totalWarnings += document.length;
    for (const d of document) {
      if (d.severity === 'error') errorFindings++;
      else warnFindings++;
    }
    fileResults.push({
      path: filePath,
      diagrams,
      warnings: document.map(toWarning),
    });
  };

  if (stdinEntry) {
    await processContent(stdinEntry.path, stdinEntry.content);
  }

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      addUnreadable(tally);
      const msg = err instanceof Error ? err.message : String(err);
      fileResults.push({
        path: file,
        diagrams: [
          {
            line: 0,
            col: 0,
            type: 'unknown',
            ok: false,
            error: { message: `cannot read file: ${msg}` },
            warnings: [],
          },
        ],
        warnings: [],
      });
      failures++;
      continue;
    }
    await processContent(file, text, cache);
  }

  const allDiagrams = fileResults.flatMap((f) => f.diagrams);

  // Derived from the emitted diagrams, not the tally: an unreadable file's
  // placeholder diagram counts as `unknown`, as it always has in this summary.
  const typeCounts: Record<string, number> = {};
  for (const d of allDiagrams) {
    typeCounts[d.type] = (typeCounts[d.type] ?? 0) + 1;
  }

  const output: JsonOutput = {
    version,
    files: fileResults,
    summary: {
      files: fileResults.length,
      diagrams: allDiagrams.length,
      ok: allDiagrams.filter((d) => d.ok).length,
      errors: failures,
      warnings: totalWarnings,
      types: typeCounts,
    },
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  return failures > 0 || errorFindings > 0 || (strict && warnFindings > 0)
    ? 1
    : 0;
}

async function runSarifMode(
  files: string[],
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  stdinEntry?: { path: string; content: string },
  cache?: LintCache,
): Promise<number> {
  let failures = 0;
  let warnFindings = 0;
  const fileResults: SarifFileInput[] = [];
  const readErrors: SarifReadError[] = [];

  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
  ) => {
    const { blocks } = await lintContent(
      filePath,
      text,
      rules,
      fences,
      fileCache,
    );
    const diagnostics: Diagnostic[] = blocks.flatMap((b) => b.diagnostics);
    // Counted exactly as text/json mode does, so the exit code matches.
    for (const d of diagnostics) {
      if (d.ruleId === SYNTAX_RULE_ID || d.severity === 'error') failures++;
      else warnFindings++;
    }
    fileResults.push({ path: filePath, diagnostics });
  };

  if (stdinEntry) {
    await processContent(stdinEntry.path, stdinEntry.content);
  }

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      failures++;
      const msg = err instanceof Error ? err.message : String(err);
      readErrors.push({ path: file, message: msg });
      continue;
    }
    await processContent(file, text, cache);
  }

  const sarif = buildSarif({
    version,
    cwd: process.cwd(),
    files: fileResults,
    readErrors,
  });
  process.stdout.write(`${JSON.stringify(sarif, null, 2)}\n`);
  return failures > 0 || (strict && warnFindings > 0) ? 1 : 0;
}

/**
 * File-scope directives of a diagram-less Markdown file, which no block carries.
 * Only parsed when the text could contain one, to keep the common path free.
 */
function fileDirectivesOf(
  path: string,
  text: string,
  blocks: readonly unknown[],
) {
  return blocks.length === 0 && !path.endsWith('.mmd') && text.includes('<!--')
    ? parseFileDirectives(text)
    : undefined;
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
  const ruleArg = args[0];
  if (!isRuleId(ruleArg)) {
    process.stderr.write(
      `error: unknown rule id "${ruleArg}"\nSee docs/semantic-rules.md or README.md for the full rule list.\n`,
    );
    return 2;
  }
  const { defaultSeverity, docsScope, description } = explainRule(ruleArg);
  process.stdout.write(
    `${chalk.bold(ruleArg)} (${defaultSeverity}, ${docsScope})\n\n${formatRuleDescription(description)}.\n\nConfigure: rules: { "${ruleArg}": "off" | "warn" | "error" }\n`,
  );
  return 0;
}

async function main(argv: string[]): Promise<number> {
  if (argv[0] === 'explain') {
    return runExplain(argv.slice(1));
  }
  const args = parseArgs(argv);
  if (args.help) {
    printHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printHelp();
    return 2;
  }

  let stdinEntry: { path: string; content: string } | undefined;
  if (args.stdin) {
    if (process.stdin.isTTY) {
      process.stderr.write(
        'error: stdin is a TTY — pipe content or pass file paths\n',
      );
      return 2;
    }
    stdinEntry = { path: '<stdin>', content: await readStdin() };
  }

  const changedSince = args.since ?? (args.changed ? 'HEAD' : undefined);
  if (changedSince !== undefined && stdinEntry) {
    process.stderr.write(
      'error: --changed / --since cannot be combined with stdin (-)\n',
    );
    return 2;
  }

  const config = await loadConfig();

  if (config.format !== undefined && !isFormat(config.format)) {
    process.stderr.write(
      `config error: format must be "text", "json", or "sarif", got: "${config.format}"\n`,
    );
    return 2;
  }

  if (config.fences !== undefined) {
    if (!Array.isArray(config.fences) || !config.fences.every(isFenceMarker)) {
      process.stderr.write(
        'config error: fences must be an array of "backtick" and/or "tilde"\n',
      );
      return 2;
    }
  }

  if (config.rules !== undefined) {
    if (typeof config.rules !== 'object' || config.rules === null) {
      process.stderr.write('config error: rules must be an object\n');
      return 2;
    }
    for (const [rule, severity] of Object.entries(config.rules)) {
      if (!isRuleSeverity(severity)) {
        process.stderr.write(
          `config error: rules.${rule} must be "off", "warn", or "error", got: ${JSON.stringify(severity)}\n`,
        );
        return 2;
      }
    }
  }

  const fences: readonly FenceMarker[] = config.fences ?? ALL_FENCE_MARKERS;
  const strict = args.strict || (config.strict ?? false);
  // `--no-semantic` / `config.semantic: false` disables every rule; otherwise
  // the config `rules` map layers over the built-in defaults.
  const rules = resolveRules({
    rules: config.rules,
    semantic: args.noSemantic || config.semantic === false ? false : undefined,
  });
  const format: Format = args.format ?? config.format ?? 'text';

  let expandedPaths: string[];
  if (args.paths.length > 0 || args.include.length > 0) {
    expandedPaths = expandGlobs([...args.paths, ...args.include]);
  } else if (config.files && config.files.length > 0 && !args.all) {
    expandedPaths = expandGlobs(config.files);
    if (expandedPaths.length === 0) {
      process.stderr.write(
        'no files matched the glob patterns in your config file\n',
      );
      return 2;
    }
  } else {
    expandedPaths = [];
  }

  const ignore = [...(config.ignore ?? []), ...args.exclude];
  const extensions = [...args.ext, ...(config.extensions ?? [])];

  const shouldDiscover =
    expandedPaths.length > 0 || args.all || args.noGitignore || !stdinEntry;
  let files: string[] = [];
  if (shouldDiscover) {
    try {
      files = discoverFiles({
        all: args.all,
        paths: expandedPaths.length ? expandedPaths : undefined,
        ignore,
        noGitignore: args.noGitignore,
        extensions,
        changedSince,
      });
    } catch (err: unknown) {
      if (!(err instanceof ChangedFilesError)) throw err;
      process.stderr.write(`error: ${err.message}\n`);
      return 2;
    }
  }

  // Nothing changed is a clean run, not a missing-files error — but say so,
  // so it cannot be mistaken for a pass over the whole repo. JSON mode keeps
  // stderr silent and reports an empty, still-parseable result instead, and
  // so does SARIF mode: code-scanning uploads expect a log on every run.
  if (changedSince !== undefined && files.length === 0) {
    if (format === 'json') return runJsonMode([], rules, strict, fences);
    if (format === 'sarif') return runSarifMode([], rules, strict, fences);
    process.stderr.write('no changed files to lint\n');
    return 0;
  }

  if (files.length === 0 && !stdinEntry) {
    process.stderr.write(
      args.paths.length > 0 || args.include.length > 0
        ? 'no files matched the given paths\n'
        : args.all || args.noGitignore
          ? 'no supported files found on disk\n'
          : 'no tracked files found (is this a git checkout? try --all)\n',
    );
    return 2;
  }

  if (args.fix) {
    if (stdinEntry) {
      const fixed = fixText(stdinEntry.content, {
        path: stdinEntry.path,
        fences,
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
      const fixed = fixText(content, { path: file, fences });
      if (fixed !== content) {
        writeFileSync(file, fixed, 'utf8');
        process.stderr.write(`fixed: ${file}\n`);
      }
    }
  }

  // `--fix` rewrites files mid-run, and stdin has no file to key on: both
  // bypass the cache (a stdin-only run neither reads nor writes it). The key covers everything outside a file that decides
  // its diagnostics; `--strict`, `--quiet`, and `--format` only decide how
  // they are shown, so the cache holds results from before them.
  const cache =
    args.cache && !args.fix && files.length > 0
      ? LintCache.load(
          args.cacheLocation,
          cacheKey({
            versions: { cli: version, ...getEngineVersions() },
            node: process.versions.node,
            rules,
            fences,
          }),
        )
      : undefined;

  const exitCode =
    format === 'json'
      ? await runJsonMode(files, rules, strict, fences, stdinEntry, cache)
      : format === 'sarif'
        ? await runSarifMode(files, rules, strict, fences, stdinEntry, cache)
        : await runTextMode(
            files,
            args.quiet,
            rules,
            strict,
            fences,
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

const code = await main(process.argv.slice(2));
process.exit(code);
