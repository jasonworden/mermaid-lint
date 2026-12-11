import type { MermaidSetting, MermaidSource } from '@mermaid-lint/core';

/** Which `mermaid` a workspace folder validates with, and why not if ignored. */
export interface WorkspaceMermaid {
  source: MermaidSource;
  /** Set when the config asked for the project's mermaid and was overruled. */
  warning?: string;
}

/**
 * Decide which `mermaid` gives the verdict in a workspace folder. Loading a
 * project's `mermaid` runs its code, so `"mermaid": "project"` is honored only
 * in a trusted workspace; an untrusted one keeps the bundled copy and says so.
 * This is the one place a fallback is allowed, because the user sees the
 * warning.
 *
 * @param setting - The config's `mermaid` setting.
 * @param configDir - The directory of the config file that set it, where the
 *   project's `mermaid` is looked up from (as the CLI does). A setting only
 *   comes from a config file, so this is set whenever `setting` is.
 * @param trusted - `workspace.isTrusted`.
 * @param bundledVersion - The bundled mermaid's version, for the warning.
 */
export function resolveWorkspaceMermaid(
  setting: MermaidSetting | undefined,
  configDir: string | undefined,
  trusted: boolean,
  bundledVersion: string,
): WorkspaceMermaid {
  if (setting !== 'project' || configDir === undefined) {
    return { source: { from: 'bundled' } };
  }
  if (!trusted) {
    return {
      source: { from: 'bundled' },
      warning: `mermaid-lint: this workspace isn't trusted, so "mermaid": "project" is ignored and the bundled mermaid ${bundledVersion} is used.`,
    };
  }
  return { source: { from: 'project', baseDir: configDir } };
}
