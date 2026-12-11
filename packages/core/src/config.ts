import { lilconfig } from 'lilconfig';
import { type FenceMarker, isFenceMarker } from './fences.js';
import type { MermaidSetting } from './mermaid-source.js';
import { type RulesConfig, isRuleSeverity } from './rules.js';

const FORMATS: readonly string[] = ['text', 'json', 'sarif'];

/**
 * Resolved mermaid-lint configuration, as loaded from a config file or the
 * `mermaidLint` field in `package.json`.
 *
 * @public
 */
export interface MermaidLintConfig {
  /** Glob patterns of files to lint. */
  files?: string[];
  /** Glob patterns to exclude. */
  ignore?: string[];
  /** Treat semantic warnings as errors. */
  strict?: boolean;
  /** Enable semantic checks (e.g. duplicate-id detection). */
  semantic?: boolean;
  /**
   * Per-rule severity overrides (`"off"` | `"warn"` | `"error"`), layered over
   * the built-in defaults. E.g. `{ "prefer-flowchart": "off", "duplicate-ids":
   * "error" }`. Ignored when `semantic` is `false` (which disables every rule).
   */
  rules?: RulesConfig;
  /** Output format for the CLI. */
  format?: 'text' | 'json' | 'sarif';
  /**
   * Extra file extensions to include in auto-discovery, beyond the built-in
   * markdown family (`.md`, `.mdx`, `.markdown`, `.mmd`). E.g. `["crv"]` to
   * lint Mermaid fences in Carve files. Merges with the `--ext` CLI flag.
   */
  extensions?: string[];
  /**
   * Which code-fence markers to recognize for Mermaid blocks. Defaults to both
   * `"backtick"` (```` ```mermaid ````) and `"tilde"` (`~~~mermaid`), matching
   * CommonMark. Restrict to e.g. `["backtick"]` to ignore tilde fences.
   */
  fences?: FenceMarker[];
  /**
   * Which `mermaid` gives the verdict: `"bundled"` (the default), the copy
   * mermaid-lint ships, or `"project"`, the one the linted project installs.
   * A project copy must share the bundled major version.
   */
  mermaid?: MermaidSetting;
  /**
   * Settings for `mermaid-lint fmt` (and anything else that formats with
   * `formatText`, such as the MCP server's `format_mermaid`), so every
   * formatter in a repo agrees with the one its CI runs. `indent` is one
   * level of indentation: 1 to 8 spaces, or `"tab"`; the `--indent` flag
   * overrides it, and the default is 4.
   */
  fmt?: { indent?: number | 'tab' };
}

/**
 * A config that was found on disk, with the file it came from.
 *
 * @public
 */
export interface LoadedConfig {
  /** The resolved configuration. */
  config: MermaidLintConfig;
  /**
   * Absolute path of the file it was read from (a `package.json` when it came
   * from the `mermaidLint` field).
   */
  path: string;
}

/**
 * Options for {@link findConfig}.
 *
 * @public
 */
export interface FindConfigOptions {
  /**
   * Whether a JavaScript config (`.js`, `.cjs`, `.mjs`) may be imported, which
   * runs it. Defaults to `true`. Pass `false` where the directory is not one
   * the user chose to run code from — a long-lived server started in whatever
   * project is open, say. The search is unchanged; a JavaScript config it
   * lands on is refused with a {@link JavaScriptConfigError}, not skipped.
   */
  javascript?: boolean;
}

/**
 * Thrown by {@link findConfig} when the project's config is a JavaScript file
 * and the caller did not allow one to be run. The file was not imported.
 *
 * @public
 */
export class JavaScriptConfigError extends Error {
  /** Absolute path of the JavaScript config that was found. */
  readonly path: string;

  constructor(path: string) {
    super(`${path} is a JavaScript config, and running one is not allowed`);
    this.name = 'JavaScriptConfigError';
    this.path = path;
  }
}

/**
 * Search for a mermaid-lint config via lilconfig (`.mermaidlintrc*`,
 * `mermaid-lint.config.*`, or the `mermaidLint` key in `package.json`),
 * starting from `cwd` and walking up, and say which file it came from.
 *
 * Each call searches again, so an edited JSON or rc file is picked up by the
 * next call. A JavaScript config is the exception: Node caches the module, so
 * a long-lived process keeps the version it first imported.
 *
 * @param cwd - Directory to begin the search from. Defaults to the process cwd.
 * @param options - Whether a JavaScript config may be run.
 * @returns The config and its path, or `undefined` when none is found.
 * @throws {@link JavaScriptConfigError} when `options.javascript` is `false`
 *   and the config the search lands on is a JavaScript file.
 * @public
 */
export async function findConfig(
  cwd?: string,
  options: FindConfigOptions = {},
): Promise<LoadedConfig | undefined> {
  const refuse = (path: string): never => {
    throw new JavaScriptConfigError(path);
  };
  const result = await lilconfig('mermaid-lint', {
    // Refusing in the loader, rather than dropping the JavaScript names from
    // the search, keeps the search itself the same as everyone else's: the
    // file it lands on is the one the CLI would use, so a caller is told
    // about it instead of being handed a config from further up the tree.
    ...(options.javascript === false && {
      loaders: { '.js': refuse, '.cjs': refuse, '.mjs': refuse },
    }),
    searchPlaces: [
      'package.json',
      '.mermaidlintrc',
      '.mermaidlintrc.json',
      '.mermaidlintrc.js',
      '.mermaidlintrc.cjs',
      '.mermaidlintrc.mjs',
      'mermaid-lint.config.js',
      'mermaid-lint.config.cjs',
      'mermaid-lint.config.mjs',
    ],
    packageProp: 'mermaidLint',
  }).search(cwd);
  if (!result) return undefined;
  return { config: result.config ?? {}, path: result.filepath };
}

/**
 * Search for and load a mermaid-lint config: {@link findConfig} without the
 * path. Returns `{}` when none is found.
 *
 * @param cwd - Directory to begin the search from. Defaults to the process cwd.
 * @returns The resolved {@link MermaidLintConfig} (empty if none found).
 * @public
 */
export async function loadConfig(cwd?: string): Promise<MermaidLintConfig> {
  return (await findConfig(cwd))?.config ?? {};
}

/**
 * Check the values of a loaded config that decide a lint run: `format`,
 * `fences`, `mermaid`, `rules` and `fmt`. A config file is untyped input, so a value can be
 * anything despite what {@link MermaidLintConfig} declares.
 *
 * Every integration that honors a project config reports the same problem in
 * the same words by calling this, rather than each checking for itself.
 *
 * @param config - A config as {@link loadConfig} returned it.
 * @returns What is wrong with the first invalid value, or `undefined` when
 *   the config is usable.
 * @public
 */
export function validateConfig(config: MermaidLintConfig): string | undefined {
  const { format, fences, mermaid, rules, fmt } = config as Record<
    string,
    unknown
  >;
  if (format !== undefined && !FORMATS.includes(format as string)) {
    return `format must be "text", "json", or "sarif", got: "${format}"`;
  }
  if (
    fences !== undefined &&
    !(Array.isArray(fences) && fences.every(isFenceMarker))
  ) {
    return 'fences must be an array of "backtick" and/or "tilde"';
  }
  if (mermaid !== undefined && mermaid !== 'bundled' && mermaid !== 'project') {
    return `mermaid must be "bundled" or "project", got: "${mermaid}"`;
  }
  if (rules !== undefined) {
    if (typeof rules !== 'object' || rules === null) {
      return 'rules must be an object';
    }
    for (const [rule, severity] of Object.entries(rules)) {
      if (!isRuleSeverity(severity)) {
        return `rules.${rule} must be "off", "warn", or "error", got: ${JSON.stringify(severity)}`;
      }
    }
  }
  if (fmt !== undefined) {
    if (typeof fmt !== 'object' || fmt === null || Array.isArray(fmt)) {
      return 'fmt must be an object';
    }
    const { indent } = fmt as Record<string, unknown>;
    if (
      indent !== undefined &&
      indent !== 'tab' &&
      !(
        Number.isInteger(indent) &&
        (indent as number) >= 1 &&
        (indent as number) <= 8
      )
    ) {
      return `fmt.indent must be a number of spaces from 1 to 8, or "tab", got: ${JSON.stringify(indent)}`;
    }
  }
  return undefined;
}
