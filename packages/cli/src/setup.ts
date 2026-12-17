import { dirname } from 'node:path';
import {
  ALL_FENCE_MARKERS,
  ChangedFilesError,
  type FenceMarker,
  type LoadedConfig,
  type MermaidSource,
  MermaidSourceError,
  type ResolvedRules,
  detectDiagramType,
  discoverFiles,
  extractMermaidBlocks,
  findConfig,
  isKnownDiagramType,
  loadMermaid,
  mermaidSource,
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
  /**
   * Which `mermaid` the parser fallback runs: the config's `mermaid` setting,
   * resolved from the config file's directory.
   */
  mermaid: MermaidSource;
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
 *
 * With `validates` (the default), a project `mermaid` is loaded here, before
 * any file is linted, so one that cannot be used ends the run with a config
 * error instead of failing on the first diagram. A command that never
 * validates (`fmt`) passes `false`. `configFormat` is for the lint run, the
 * only command that honors the config file's `format`: it decides, with
 * `--format`, whether stderr must stay silent.
 */
export async function prepareRun(
  args: Args,
  {
    validates = true,
    configFormat = false,
  }: { validates?: boolean; configFormat?: boolean } = {},
): Promise<PreparedRun | number> {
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

  let found: LoadedConfig | undefined;
  try {
    found = await findConfig();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`config error: ${msg}\n`);
    return 2;
  }
  const config = found?.config ?? {};

  const configProblem = validateConfig(config);
  if (configProblem !== undefined) {
    process.stderr.write(`config error: ${configProblem}\n`);
    return 2;
  }

  // A project's mermaid is looked up from the config file's directory, so a
  // run from a subdirectory finds the same one as a run from the root.
  const mermaid = mermaidSource(
    config.mermaid,
    found ? dirname(found.path) : process.cwd(),
  );
  if (validates && mermaid.from === 'project') {
    try {
      const loaded = await loadMermaid(mermaid);
      // JSON and SARIF keep stderr silent; `versions.mermaid` says it there.
      const format = args.format ?? (configFormat ? config.format : undefined);
      const quiet = format === 'json' || format === 'sarif';
      if (!loaded.matchesBundled && !quiet) {
        process.stderr.write(
          loaded.major === 13
            ? `note: using project mermaid ${loaded.version}; mermaid 13 support is experimental, and its verdicts can differ from mermaid 12's\n`
            : `note: using project mermaid ${loaded.version} (tested with ${loaded.bundledVersion}); line numbers may be off where mermaid changed its preprocessing\n`,
        );
      }
    } catch (err: unknown) {
      if (!(err instanceof MermaidSourceError)) throw err;
      process.stderr.write(`config error: ${err.message}\n`);
      return 2;
    }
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
    mermaid,
    configFormat: config.format,
    fmtIndent: config.fmt?.indent,
    stdinEntry,
    changedSince,
  };
}
