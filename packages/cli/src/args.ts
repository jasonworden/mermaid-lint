import {
  type ParseArgsOptionsConfig,
  parseArgs as nodeParseArgs,
} from 'node:util';
import fg from 'fast-glob';

export type LintFormat = 'text' | 'json' | 'sarif';
export type DoctorFormat = 'text' | 'json' | 'mermaid' | 'badge' | 'markdown';

export type Command = 'lint' | 'doctor' | 'fmt' | 'check' | 'fix';

const FORMATS: Record<'lint' | 'doctor' | 'check', readonly string[]> = {
  lint: ['text', 'json', 'sarif'],
  check: ['text', 'json', 'sarif'],
  doctor: ['text', 'json', 'mermaid', 'badge', 'markdown'],
};
const FORMAT_ERRORS = {
  lint: '--format must be text, json, or sarif',
  check: '--format must be text, json, or sarif',
  doctor: '--format must be text, json, mermaid, badge or markdown',
};
/**
 * Lint-run flags a read-only report has no use for. Doctor reports on the
 * whole repo, so it narrows to no changed-files subset, and it always lints
 * afresh, so it has no cache to read or write.
 */
const DOCTOR_REJECTS = new Set([
  '--fix',
  '--strict',
  '--quiet',
  '-',
  '--changed',
  '--since',
  '--cache',
  '--cache-location',
]);
/**
 * Lint-run flags that have no meaning for a formatter: it reports no
 * findings, so it has no output format, severity or rule switches, and it
 * rewrites files, so it keeps no cache. `--fix` is a different operation.
 * `--quiet` is shared: for fmt it silences the left-unformatted notes.
 */
const FMT_REJECTS = new Set([
  '--fix',
  '--strict',
  '--no-semantic',
  '--render',
  '--format',
  '--cache',
  '--cache-location',
]);
/** fmt's own flags, which mean nothing to lint or doctor. */
const FMT_ONLY = new Set(['--check', '--diff', '--indent']);
/**
 * `--watch` belongs to the lint run alone: doctor is a one-off report, and
 * fmt, check and fix rewrite or gate files rather than report as you edit.
 */
const LINT_ONLY = new Set(['--watch']);
/**
 * Flags `check` has no use for. It never fixes, so no `--fix`, and it reads
 * `fmt.indent` from the config as `fmt --check` does, with no `--indent` of
 * its own. `--check` is what it always does; `--diff` shows each file that
 * would be reformatted as fmt --diff shows it. `--cache` caches its lint, as
 * the lint run's does.
 */
const CHECK_REJECTS = new Set(['--fix', '--check', '--indent']);
/**
 * Flags `fix` has no use for. It is `--fix` itself, so it takes no `--fix`;
 * it reports in text, and it rewrites files, so it keeps no cache.
 * `--check` and `--diff` make it a dry run, as they make fmt one.
 */
const FIX_REJECTS = new Set([
  '--fix',
  '--format',
  '--cache',
  '--cache-location',
]);
const REJECTS: Record<Command, ReadonlySet<string>> = {
  lint: FMT_ONLY,
  doctor: new Set([...DOCTOR_REJECTS, ...FMT_ONLY, ...LINT_ONLY]),
  fmt: new Set([...FMT_REJECTS, ...LINT_ONLY]),
  check: new Set([...CHECK_REJECTS, ...LINT_ONLY]),
  fix: new Set([...FIX_REJECTS, ...LINT_ONLY]),
};

export interface Args {
  quiet: boolean;
  all: boolean;
  paths: string[];
  help: boolean;
  format: LintFormat | DoctorFormat | null;
  noSemantic: boolean;
  strict: boolean;
  /** The render check: also render every diagram mermaid 13 parses. */
  render: boolean;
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
  /** fmt: report files that would change instead of writing them. */
  check: boolean;
  /** fmt: with --check (which it implies), print each change as a diff. */
  diff: boolean;
  /**
   * fmt: one indentation level, in spaces or `'tab'`; `null` when `--indent`
   * is absent, so the config file's `fmt.indent` (or the default) applies.
   */
  indent: number | 'tab' | null;
  /** lint: keep running and re-lint each watched file when it changes. */
  watch: boolean;
}

/**
 * Every flag either command knows. `strict: false` below keeps unknown flags
 * as tokens instead of throwing; `checkToken` rejects them itself, in argv
 * order, so the first problem on the command line is the one reported.
 */
const OPTIONS = {
  quiet: { type: 'boolean' },
  all: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  'no-gitignore': { type: 'boolean' },
  'no-semantic': { type: 'boolean' },
  strict: { type: 'boolean' },
  render: { type: 'boolean' },
  fix: { type: 'boolean' },
  changed: { type: 'boolean' },
  cache: { type: 'boolean' },
  watch: { type: 'boolean' },
  check: { type: 'boolean' },
  diff: { type: 'boolean' },
  indent: { type: 'string' },
  format: { type: 'string' },
  since: { type: 'string' },
  'cache-location': { type: 'string' },
  include: { type: 'string', multiple: true },
  exclude: { type: 'string', multiple: true },
  ext: { type: 'string', multiple: true },
} as const satisfies ParseArgsOptionsConfig;

type OptionName = keyof typeof OPTIONS;

/** The message for a value flag given no value (or an empty one). */
const MISSING_VALUE: Partial<Record<OptionName, string>> = {
  'cache-location': '--cache-location requires a path argument',
  include: '--include requires a glob argument',
  exclude: '--exclude requires a glob argument',
  ext: '--ext requires an extension argument (e.g. --ext crv)',
  indent: '--indent must be a number of spaces from 1 to 8, or tab',
};

/** `--indent` value: `tab`, or a whole number of spaces from 1 to 8. */
function parseIndent(value: string | undefined): number | 'tab' | null {
  if (value === 'tab') return 'tab';
  if (value === undefined || !/^[1-8]$/.test(value)) return null;
  return Number(value);
}

const isOptionName = (name: string): name is OptionName =>
  Object.hasOwn(OPTIONS, name);

/**
 * Parse `argv` for `command`.
 *
 * `util.parseArgs` runs non-strict, with `tokens`, because its strict mode
 * cannot reproduce this CLI's contract: it throws on the first unknown flag
 * even when an earlier argument is the real error (`doctor --fix --bogus`
 * must report `--fix`), it rejects a value that starts with `-` (`--format
 * --quiet` must say `got: --quiet`), and it reads `-x` as a short option
 * where this CLI has always taken it as a path. So each token is checked
 * here in argv order, and the first error stops the walk.
 */
export function parseArgs(argv: string[], command: Command): Args {
  const args: Args = {
    quiet: false,
    all: false,
    paths: [],
    help: false,
    format: null,
    noSemantic: false,
    strict: false,
    render: false,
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
    check: false,
    diff: false,
    indent: null,
    watch: false,
  };
  const { values, tokens } = nodeParseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    strict: false,
    tokens: true,
  });

  const checkToken = (token: (typeof tokens)[number]): string | null => {
    if (token.kind === 'option-terminator') return 'unknown flag: --';
    if (token.kind === 'positional') {
      if (token.value !== '-') args.paths.push(token.value);
      else if (REJECTS[command].has('-')) {
        return `- is not supported by ${command}`;
      } else args.stdin = true;
      return null;
    }
    const raw = argv[token.index];
    // A single-dash argument other than `-h` (`-q`, `-hx`, `-1`) has always
    // been a path, not a short option or a group of them.
    if (!raw.startsWith('--')) {
      if (raw === '-h') args.help = true;
      else args.paths.push(raw);
      return null;
    }
    const flag = `--${token.name}`;
    if (REJECTS[command].has(flag)) {
      return `${flag} is not supported by ${command === 'lint' ? 'lint (it belongs to mermaid-lint fmt)' : command}`;
    }
    if (!isOptionName(token.name)) return `unknown flag: ${raw}`;
    if (OPTIONS[token.name].type === 'boolean') {
      // A boolean flag with `=value` attached is no flag this CLI knows.
      if (token.inlineValue) return `unknown flag: ${raw}`;
      if (token.name === 'help') args.help = true;
      return null;
    }
    const value = token.value;
    if (token.name === 'indent') {
      return parseIndent(value) === null
        ? (MISSING_VALUE.indent ?? null)
        : null;
    }
    if (token.name === 'format') {
      // Only lint, doctor and check get here: fmt and fix reject --format
      // above.
      if (command === 'fmt' || command === 'fix') return null;
      if (value !== undefined && FORMATS[command].includes(value)) return null;
      // `--format=` names the empty value it got; `--format ''` never did.
      const got = token.inlineValue || value ? `, got: ${value}` : '';
      return `${FORMAT_ERRORS[command]}${got}`;
    }
    if (token.name === 'since') {
      // A ref never starts with `-`; this is the next flag, not a ref.
      if (!value || value.startsWith('-')) {
        return '--since requires a git ref (e.g. --since origin/main)';
      }
      return null;
    }
    return value ? null : (MISSING_VALUE[token.name] ?? null);
  };

  let lastIndex = -1;
  for (const token of tokens) {
    // A short-option group (`-hx`) is one argv entry split into a token per
    // letter; it is handled once, as the entry it came from.
    if (token.index === lastIndex) continue;
    lastIndex = token.index;
    const error = checkToken(token);
    if (error) {
      // As before, an error ends the parse: nothing after it is read, and a
      // `--help` before it still wins.
      args.error = error;
      return args;
    }
  }

  // Every token passed checkToken, so each value below is present and valid.
  const str = (name: OptionName) => values[name] as string | undefined;
  const list = (name: OptionName) =>
    (values[name] as string[] | undefined) ?? [];
  const bool = (name: OptionName) => values[name] === true;
  args.quiet = bool('quiet');
  args.all = bool('all');
  args.noGitignore = bool('no-gitignore');
  args.noSemantic = bool('no-semantic');
  args.strict = bool('strict');
  args.render = bool('render');
  args.fix = bool('fix');
  args.changed = bool('changed');
  args.cache = bool('cache');
  args.watch = bool('watch');
  args.diff = bool('diff');
  args.check = bool('check') || args.diff;
  args.indent = parseIndent(str('indent')) ?? args.indent;
  args.format = (str('format') ?? null) as LintFormat | DoctorFormat | null;
  args.since = str('since') ?? null;
  args.cacheLocation = str('cache-location') ?? args.cacheLocation;
  args.include = list('include');
  args.exclude = list('exclude');
  args.ext = list('ext').flatMap((v) => v.split(','));
  if (args.changed && args.since !== null) {
    args.error =
      '--changed and --since cannot be combined (--changed is --since HEAD)';
  } else if (args.watch) {
    args.error = watchConflict(args);
  }
  return args;
}

/**
 * The lint flags `--watch` cannot run with, or `null`. Watch mode reports in
 * text as files change, so it has no single JSON or SARIF document to print;
 * it never rewrites files, since a fix on save would wake the watcher again;
 * stdin has no file to watch; and every change is linted afresh, so it keeps
 * no cache.
 */
function watchConflict(args: Args): string | null {
  if (args.format === 'json' || args.format === 'sarif') {
    return `--watch reports in text; it cannot be combined with --format ${args.format}`;
  }
  if (args.fix) return '--watch cannot be combined with --fix';
  if (args.stdin) return '--watch cannot read stdin (-): it watches files';
  if (args.cache) return '--watch cannot be combined with --cache';
  return null;
}

export function expandGlobs(paths: string[]): string[] {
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
