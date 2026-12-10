import {
  ALL_FENCE_MARKERS,
  ChangedFilesError,
  type FenceMarker,
  type ResolvedRules,
  detectDiagramType,
  discoverFiles,
  extractMermaidBlocks,
  isKnownDiagramType,
  loadConfig,
  resolveRules,
  validateConfig,
} from '@mermaid-lint/core';
import { type Args, type LintFormat, expandGlobs } from './args.js';

/**
 * Stdin, as a run reads it. `path` is how it is reported (`<stdin>`);
 * `lintPath` is the path it is linted under, which decides how it is read:
 * `<stdin>.mmd` for a bare diagram, `<stdin>` (Markdown) otherwise.
 */
export interface StdinEntry {
  path: string;
  lintPath: string;
  content: string;
}

/**
 * Whether stdin holds a bare diagram rather than Markdown: it has no Mermaid
 * fence, and its first statement is a diagram-type keyword (`flowchart`,
 * `sequenceDiagram`, ...). Anything else stays Markdown, so piping a document
 * that has no diagrams still finds none. A misspelled keyword is read as
 * Markdown too; the text-mode run says so when stdin yields no diagram.
 */
export function isBareDiagram(
  text: string,
  fences: readonly FenceMarker[],
): boolean {
  if (extractMermaidBlocks('<stdin>', text, { fences }).length > 0) {
    return false;
  }
  return isKnownDiagramType(detectDiagramType(text.replace(/\r\n/g, '\n')));
}

export interface PreparedRun {
  files: string[];
  rules: ResolvedRules;
  fences: readonly FenceMarker[];
  strict: boolean;
  /** The config file's `fmt.indent`; only fmt honors it. */
  fmtIndent?: number | 'tab';
  /** The config file's `format`; only the lint run honors it. */
  configFormat?: LintFormat;
  stdinEntry?: StdinEntry;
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
  let stdinContent: string | undefined;
  if (args.stdin) {
    if (process.stdin.isTTY) {
      process.stderr.write(
        'error: stdin is a TTY — pipe content or pass file paths\n',
      );
      return 2;
    }
    stdinContent = await readStdin();
  }

  const changedSince = args.since ?? (args.changed ? 'HEAD' : undefined);
  if (changedSince !== undefined && stdinContent !== undefined) {
    process.stderr.write(
      'error: --changed / --since cannot be combined with stdin (-)\n',
    );
    return 2;
  }

  const config = await loadConfig();

  const configProblem = validateConfig(config);
  if (configProblem !== undefined) {
    process.stderr.write(`config error: ${configProblem}\n`);
    return 2;
  }

  const fences: readonly FenceMarker[] = config.fences ?? ALL_FENCE_MARKERS;
  const stdinEntry: StdinEntry | undefined =
    stdinContent === undefined
      ? undefined
      : {
          path: '<stdin>',
          lintPath: isBareDiagram(stdinContent, fences)
            ? '<stdin>.mmd'
            : '<stdin>',
          content: stdinContent,
        };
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
    fmtIndent: config.fmt?.indent,
    stdinEntry,
    changedSince,
  };
}
