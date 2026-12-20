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
  getEngineVersions,
  installedMermaid,
  isKnownDiagramType,
  loadMermaid,
  mermaidSource,
  removedRulesIn,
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

/** A flowchart-style direction on a header line (`flowchart LR`). */
const DIRECTION_RE = /^(?:LR|RL|TB|TD|BT)$/;
/** A title, which takes free text after it (`pie title Pets adopted`). */
const TITLE_RE = /^(?:title|accTitle\s*:)(?=\s|$)/;

/**
 * What may follow each plain-word keyword on its header line and mean
 * something to mermaid 13, probed on 13.0.0 against a valid body of each
 * type. A keyword missing here takes nothing. mermaid 13 parses any text
 * after `block`, `ishikawa`, `kanban`, `mindmap` and `timeline` and draws
 * none of it, so for those only the forms other headers give meaning count.
 */
const HEADER_REST: Readonly<Record<string, readonly RegExp[]>> = {
  agentflow: [DIRECTION_RE],
  architecture: [TITLE_RE],
  block: [DIRECTION_RE, TITLE_RE],
  cynefin: [TITLE_RE],
  eventmodeling: [TITLE_RE],
  flowchart: [DIRECTION_RE],
  gantt: [TITLE_RE],
  graph: [DIRECTION_RE],
  ishikawa: [DIRECTION_RE, TITLE_RE],
  journey: [TITLE_RE],
  kanban: [DIRECTION_RE, TITLE_RE],
  mindmap: [DIRECTION_RE, TITLE_RE],
  packet: [TITLE_RE],
  pie: [TITLE_RE, /^showData(?:\s+title(?:\s|$).*)?$/],
  radar: [TITLE_RE],
  railroad: [TITLE_RE],
  swimlane: [DIRECTION_RE],
  timeline: [DIRECTION_RE, TITLE_RE],
  treemap: [TITLE_RE, /^"[^"]*"$/],
  venn: [TITLE_RE],
  wardley: [TITLE_RE],
  xychart: [TITLE_RE, /^(?:horizontal|vertical)$/],
};

/**
 * Whether stdin holds a bare diagram rather than Markdown: it has no Mermaid
 * fence, and its first statement is a diagram-type keyword (`flowchart`,
 * `sequenceDiagram`, `sankey`, ...). Anything else stays Markdown, so piping
 * a document that has no diagrams still finds none. A misspelled keyword is
 * read as Markdown too; the text-mode run says so when stdin yields no
 * diagram.
 *
 * A keyword that is a plain lowercase word (`pie`, `venn`, `timeline`) can
 * also open a sentence or a heading (`venn diagrams - a primer`), so for
 * those the rest of the header line decides: it must be empty, or only what
 * mermaid 13 reads on that header ({@link HEADER_REST}: a direction, a
 * title, `showData`, ...). A `%%` comment, and anything after a `;` (`graph
 * TD; A-->B`), are left out first. Anything else after the keyword makes the
 * text Markdown, a stray word included (`mindmap ideas`).
 */
export function isBareDiagram(
  text: string,
  fences: readonly FenceMarker[],
): boolean {
  if (extractMermaidBlocks('<stdin>', text, { fences }).length > 0) {
    return false;
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const keyword = detectDiagramType(lines.join('\n'));
  if (!isKnownDiagramType(keyword)) return false;
  if (!/^[a-z]+$/.test(keyword)) return true;
  // The header is the first line that opens with the keyword: frontmatter
  // above it holds `key: value` lines, never the bare word.
  const header =
    lines.map((l) => l.trim()).find((l) => l.split(/\s+/)[0] === keyword) ?? '';
  const rest = header
    .slice(keyword.length)
    .replace(/%%.*$/, '')
    .split(';')[0]
    .trim();
  return (
    rest === '' || (HEADER_REST[keyword] ?? []).some((re) => re.test(rest))
  );
}

/**
 * The stderr line for a project mermaid that is not the one core bundles, or
 * `undefined` when there is nothing to say. Exactly the facts of
 * `loadMermaid`: only the slice it reads is taken, so it is easy to test.
 */
export function projectMermaidNote(loaded: {
  version: string;
  major: number;
  matchesBundled: boolean;
  testedVersion: string;
}): string | undefined {
  const { version, testedVersion } = loaded;
  if (loaded.major === 12) {
    return version === testedVersion
      ? `note: using project mermaid ${version} on the legacy mermaid 12 pipeline; its verdicts can differ from mermaid 13's, the default`
      : `note: using project mermaid ${version} on the legacy mermaid 12 pipeline (tested with ${testedVersion}); line numbers may be off where mermaid changed its preprocessing`;
  }
  return loaded.matchesBundled
    ? undefined
    : `note: using project mermaid ${version} (tested with ${testedVersion})`;
}

/** A project's `mermaid` that differs from the bundled one (`installedMermaid`). */
export interface InstalledMermaid {
  version: string;
  supported: boolean;
}

/**
 * The stderr line for a run with no `mermaid` setting in a project that
 * installs a `mermaid` other than the bundled `bundledVersion`.
 */
export function installedMermaidNote(
  installed: InstalledMermaid,
  bundledVersion: string,
): string {
  return installed.supported
    ? `note: this project installs mermaid ${installed.version}; linting with the bundled ${bundledVersion}. Set "mermaid": "project" to lint with yours, or "bundled" to silence this note`
    : `note: this project installs mermaid ${installed.version}, which mermaid-lint cannot lint with; linting with the bundled ${bundledVersion}. Set "mermaid": "bundled" to silence this note`;
}

export interface PreparedRun {
  files: string[];
  rules: ResolvedRules;
  fences: readonly FenceMarker[];
  strict: boolean;
  /**
   * Which `mermaid` gives the verdict: the config's `mermaid` setting,
   * resolved from the config file's directory.
   */
  mermaid: MermaidSource;
  /**
   * The render check: `--render`, or the config's `render`. Also render
   * every diagram mermaid 13 parses; ignored on mermaid 12.
   */
  render: boolean;
  /**
   * With no `mermaid` setting, the `mermaid` the project installs, when it is
   * not the bundled version. Only set for a run that validates.
   */
  installedMermaid?: InstalledMermaid;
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
  // A rule that was removed is not an error: the entry does nothing.
  for (const note of removedRulesIn(config.rules)) {
    process.stderr.write(`config warning: ${note}\n`);
  }

  // A project's mermaid is looked up from the config file's directory, so a
  // run from a subdirectory finds the same one as a run from the root.
  const mermaidBase = found ? dirname(found.path) : process.cwd();
  const mermaid = mermaidSource(config.mermaid, mermaidBase);
  // JSON and SARIF keep stderr silent; `versions.mermaid` says it there.
  const format = args.format ?? (configFormat ? config.format : undefined);
  const quiet = format === 'json' || format === 'sarif';
  if (validates && mermaid.from === 'project') {
    try {
      const loaded = await loadMermaid(mermaid);
      const note = projectMermaidNote(loaded);
      if (note !== undefined && !quiet) process.stderr.write(`${note}\n`);
    } catch (err: unknown) {
      if (!(err instanceof MermaidSourceError)) throw err;
      process.stderr.write(`config error: ${err.message}\n`);
      return 2;
    }
  }
  // Only an absent setting: "bundled" written out is the user's answer.
  let installed: InstalledMermaid | undefined;
  if (validates && config.mermaid === undefined) {
    const bundledVersion = getEngineVersions().mermaid;
    const project = installedMermaid(mermaidBase);
    if (project !== undefined && project.version !== bundledVersion) {
      installed = project;
      if (!quiet) {
        process.stderr.write(
          `${installedMermaidNote(project, bundledVersion)}\n`,
        );
      }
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
  const render = args.render || config.render === true;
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
    render,
    installedMermaid: installed,
    configFormat: config.format,
    fmtIndent: config.fmt?.indent,
    stdinEntry,
    changedSince,
  };
}
