import { type Loader, defaultLoaders, lilconfig } from 'lilconfig';
import type { FenceMarker } from './fences.js';
import type { MermaidSetting } from './mermaid-types.js';
import type { RulesConfig } from './rules.js';

export { validateConfig } from './config-validate.js';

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
   * Which `mermaid` gives the verdict: `"bundled"` (the default), the
   * mermaid 13 mermaid-lint ships, or `"project"`, the one the linted project
   * installs. A project copy must be mermaid 13 or mermaid 12 (12 runs the
   * legacy pipeline).
   */
  mermaid?: MermaidSetting;
  /**
   * The render check: also render every diagram mermaid 13 parses, as a
   * renderer would, so a defect only a render finds (a gantt task with no
   * start) is an error, and the warnings a render returns with no position
   * are reported. Off by default; the CLI's `--render` turns it on too. It
   * does nothing on mermaid 12.
   */
  render?: boolean;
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
 * @throws An `Error` whose message starts with the file's path when a file
 *   the search reads cannot be loaded: malformed JSON (a `package.json` on the
 *   way up included, even one with no `mermaidLint` key) or a JavaScript
 *   config that fails to import. The loader's own error is its `cause`.
 * @public
 */
export async function findConfig(
  cwd?: string,
  options: FindConfigOptions = {},
): Promise<LoadedConfig | undefined> {
  const refuse = (path: string): never => {
    throw new JavaScriptConfigError(path);
  };
  // The loaders' own errors (JSON.parse's, a failed import's) never name the
  // file, and lilconfig reads every package.json on the way up, so without
  // the path a broken file can be impossible to find.
  const named =
    (load: Loader): Loader =>
    async (filepath, content) => {
      try {
        return await load(filepath, content);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`${filepath}: ${msg}`, { cause: err });
      }
    };
  const loaders: Record<string, Loader> = Object.fromEntries(
    Object.entries(defaultLoaders).map(([ext, load]) => [ext, named(load)]),
  );
  const result = await lilconfig('mermaid-lint', {
    // Refusing in the loader, rather than dropping the JavaScript names from
    // the search, keeps the search itself the same as everyone else's: the
    // file it lands on is the one the CLI would use, so a caller is told
    // about it instead of being handed a config from further up the tree.
    loaders:
      options.javascript === false
        ? { ...loaders, '.js': refuse, '.cjs': refuse, '.mjs': refuse }
        : loaders,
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
