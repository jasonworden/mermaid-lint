import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { MermaidSetting, MermaidSource } from '@mermaid-lint/core';

// Loading a project's `mermaid`, or a JavaScript config, runs the project's
// code. VS Code's trust covers a workspace folder, and a config search walks
// up past it (to the home directory, or /), so code is run only when the
// workspace is trusted AND the file sits inside the folder being linted.
// Everything here is free of the `vscode` module so it is unit-testable.

/** Whether `path` is `folder` itself or somewhere below it. */
export function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

/**
 * The nearest ancestor of `dir` (itself included) with its own
 * `node_modules/mermaid`: where core will import a project's mermaid from.
 * Mirrors core's lookup without importing anything.
 */
export function findMermaidOwner(dir: string): string | undefined {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, 'node_modules', 'mermaid', 'package.json'))) {
      return d;
    }
    if (dirname(d) === d) return undefined;
  }
}

/** Which `mermaid` a workspace folder validates with, and why not if ignored. */
export interface WorkspaceMermaid {
  source: MermaidSource;
  /** Set when the config asked for the project's mermaid and was overruled. */
  warning?: string;
}

export interface WorkspaceMermaidInput {
  /** The config's `mermaid` setting. */
  setting: MermaidSetting | undefined;
  /** The config file that set it; its directory is the lookup base, as in the CLI. */
  configPath: string | undefined;
  /** The workspace folder the linted file belongs to, if any. */
  folder: string | undefined;
  /** `workspace.isTrusted`. */
  trusted: boolean;
  /** The bundled mermaid's version, for the warning. */
  bundledVersion: string;
  /**
   * Where the project's mermaid resolves from (`findMermaidOwner`), when it
   * resolves. Left undefined, core reports the missing mermaid itself.
   */
  mermaidOwner?: string;
}

/**
 * Decide which `mermaid` gives the verdict for a file. `"mermaid": "project"`
 * is honored only in a trusted workspace, from a config inside the file's
 * workspace folder, with a mermaid that resolves inside it too. Otherwise the
 * bundled copy is used and a warning says why: the one place a fallback is
 * allowed, because the user sees it.
 */
export function resolveWorkspaceMermaid(
  input: WorkspaceMermaidInput,
): WorkspaceMermaid {
  const { setting, configPath, folder, trusted, bundledVersion, mermaidOwner } =
    input;
  const bundled: MermaidSource = { from: 'bundled' };
  if (setting !== 'project' || configPath === undefined) {
    return { source: bundled };
  }
  const ignored = `the bundled mermaid ${bundledVersion} is used.`;
  if (!trusted) {
    return {
      source: bundled,
      warning: `mermaid-lint: this workspace isn't trusted, so "mermaid": "project" is ignored and ${ignored}`,
    };
  }
  if (folder === undefined || !isInside(folder, configPath)) {
    return {
      source: bundled,
      warning: `mermaid-lint: the config ${configPath} is outside the workspace folder, so its "mermaid": "project" is ignored and ${ignored}`,
    };
  }
  if (mermaidOwner !== undefined && !isInside(folder, mermaidOwner)) {
    return {
      source: bundled,
      warning: `mermaid-lint: the mermaid for ${configPath} resolves from ${mermaidOwner}, outside the workspace folder, so "mermaid": "project" is ignored and ${ignored}`,
    };
  }
  return { source: { from: 'project', baseDir: dirname(configPath) } };
}

/**
 * Why a JavaScript config found at `path` may not be loaded, or `undefined`
 * when it may: the workspace is trusted and the file is inside `folder`.
 */
export function jsConfigRefusal(
  path: string,
  folder: string | undefined,
  trusted: boolean,
): string | undefined {
  if (!trusted) {
    return `mermaid-lint: this workspace isn't trusted, so the JavaScript config ${path} was not loaded; defaults are used.`;
  }
  if (folder === undefined || !isInside(folder, path)) {
    return `mermaid-lint: the JavaScript config ${path} is outside the workspace folder, so it was not loaded; defaults are used.`;
  }
  return undefined;
}
