import {
  ALL_FENCE_MARKERS,
  ChangedFilesError,
  type FenceMarker,
  type ResolvedRules,
  discoverFiles,
  isFenceMarker,
  isRuleSeverity,
  loadConfig,
  resolveRules,
} from '@mermaid-lint/core';
import {
  type Args,
  type LintFormat,
  expandGlobs,
  isLintFormat,
} from './args.js';

export interface PreparedRun {
  files: string[];
  rules: ResolvedRules;
  fences: readonly FenceMarker[];
  strict: boolean;
  /** The config file's `format`; only the lint run honors it. */
  configFormat?: LintFormat;
  stdinEntry?: { path: string; content: string };
  /**
   * The ref `--changed` / `--since` narrowed discovery to. With it set, an
   * empty `files` means nothing changed: a clean run, not a usage error.
   */
  changedSince?: string;
}

async function readStdin(): Promise<string> {
  process.stdin.setEncoding('utf8');
  let out = '';
  for await (const chunk of process.stdin) out += chunk as string;
  return out;
}

/**
 * Reads stdin and the config file, validates the config, resolves rules, and
 * discovers files. Returns an exit code instead when it has already printed
 * why the run cannot go ahead.
 */
export async function prepareRun(args: Args): Promise<PreparedRun | number> {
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

  if (config.format !== undefined && !isLintFormat(config.format)) {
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

  if (files.length === 0 && !stdinEntry && changedSince === undefined) {
    process.stderr.write(
      args.paths.length > 0 || args.include.length > 0
        ? 'no files matched the given paths\n'
        : args.all || args.noGitignore
          ? 'no supported files found on disk\n'
          : 'no tracked files found (is this a git checkout? try --all)\n',
    );
    return 2;
  }

  return {
    files,
    rules,
    fences,
    strict,
    configFormat: config.format,
    stdinEntry,
    changedSince,
  };
}
