import { realpathSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import {
  JavaScriptConfigError,
  type MermaidLintConfig,
  type MermaidSource,
  MermaidSourceError,
  findConfig,
  loadMermaid,
  mermaidSource,
  validateConfig,
} from '@mermaid-lint/core';

/**
 * A directory with its symlinks resolved, as far as it exists: the part that
 * is not on disk yet is kept as written.
 */
function realDirectory(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    const parent = dirname(dir);
    return parent === dir ? dir : join(realDirectory(parent), basename(dir));
  }
}

/** Whether `dir` is `root` or lies beneath it, once symlinks are resolved. */
function isWithin(root: string, dir: string): boolean {
  const rel = relative(realDirectory(root), realDirectory(dir));
  return !(rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

/** Where the server looks for a config, and whether it may run JavaScript. */
export interface ConfigLookup {
  /** The server's directory; defaults to the process cwd. */
  cwd?: string;
  /** Whether a JavaScript config inside `cwd` may be run. */
  allowJsConfig?: boolean;
  /**
   * Whether the call parses with mermaid. When `false` (formatting, which
   * never calls mermaid), a `"mermaid": "project"` setting is neither gated
   * nor loaded. Defaults to `true`.
   */
  needsMermaid?: boolean;
}

/**
 * Find and check the mermaid-lint config that applies to one tool call: the
 * one nearest `path`'s directory, or the server's directory when the call
 * gives no `path`. Every tool that honors the project config goes through
 * here, so they all agree on which config applies and on when one is refused.
 *
 * @param path - The call's `path` input: a place, never a file to read.
 * @param options - The server's directory and JavaScript-config consent.
 * @returns The config, where it came from, and the `mermaid` the call
 *   validates with, or `undefined` for the built-in defaults (which use the
 *   bundled one).
 * @throws An `Error` whose message starts `config error: ` when the config
 *   cannot be read, is JavaScript the server may not run, or holds invalid
 *   values. The SDK reports it as a tool error carrying that message.
 */
export async function loadProjectConfig(
  path: string | undefined,
  options: ConfigLookup,
): Promise<
  | { path: string; config: MermaidLintConfig; mermaid: MermaidSource }
  | undefined
> {
  // The file is only a place: where its package's config would be found
  // and what kind of file it is. It is never opened, and may lie outside
  // the directory the server was started in.
  const cwd = options.cwd ?? process.cwd();
  // Symlinks are resolved before the search, so it walks up through the
  // directories the file really lives in. A walk up the path as written
  // could pass through directories the check below never saw.
  const searchFrom =
    path === undefined
      ? options.cwd
      : realDirectory(dirname(resolve(cwd, path)));
  // `--allow-js-config` is the user trusting the project the server was
  // started in. `path` is chosen by the caller, possibly on the word of
  // text it read, so it must not stretch that trust to any directory on
  // disk: outside the server's directory a JavaScript config is refused
  // as if the flag were not set.
  const outside = searchFrom !== undefined && !isWithin(cwd, searchFrom);
  // A config that cannot be read or used fails the call, as it fails the
  // CLI (exit 2): falling back to the defaults would hand back a verdict
  // the project's own lint run does not agree with.
  const found = await findConfig(searchFrom, {
    javascript: options.allowJsConfig === true && !outside,
  }).catch((err: unknown) => {
    if (err instanceof JavaScriptConfigError && options.allowJsConfig) {
      throw new Error(
        `config error: ${err.path} is a JavaScript config, and \`path\` is outside the directory the server was started in. --allow-js-config only covers configs reached from inside that directory. Ask the user to start the server in that project, or to use a JSON config there.`,
      );
    }
    if (err instanceof JavaScriptConfigError) {
      throw new Error(
        `config error: ${err.path} is a JavaScript config, which this server does not run unless it is started with --allow-js-config. Ask the user to add that flag to the server's arguments in their MCP client config if they trust this project, or to use a JSON config.`,
      );
    }
    throw new Error(
      `config error: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  const problem = found && validateConfig(found.config);
  if (found && problem !== undefined) {
    throw new Error(`config error: ${problem} (${found.path})`);
  }
  if (!found) return undefined;
  const wanted = mermaidSource(found.config.mermaid, dirname(found.path));
  if (wanted.from === 'project' && options.needsMermaid !== false) {
    // `"mermaid": "project"` runs code from the project's node_modules, so
    // it is held to the same two limits as a JavaScript config.
    if (options.allowJsConfig !== true) {
      throw new Error(
        `config error: ${found.path} sets "mermaid": "project", which loads code from that project's node_modules. This server does that only when started with --allow-js-config. Ask the user to add that flag to the server's arguments in their MCP client config if they trust this project, or to remove the setting.`,
      );
    }
    if (outside) {
      throw new Error(
        `config error: ${found.path} sets "mermaid": "project", and \`path\` is outside the directory the server was started in. --allow-js-config only covers projects reached from inside that directory. Ask the user to start the server in that project.`,
      );
    }
    // Load it now, so a project mermaid that is missing, too old or broken
    // fails the call here rather than as a parse error mid-lint.
    try {
      await loadMermaid(wanted);
    } catch (err: unknown) {
      if (!(err instanceof MermaidSourceError)) throw err;
      throw new Error(`config error: ${err.message}`);
    }
  }
  return { ...found, mermaid: wanted };
}
