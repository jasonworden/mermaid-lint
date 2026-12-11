import { loadCore } from './core.js';

export interface FixOptions {
  /** Fence markers to recognize — the project config's `fences`. */
  fences?: ('backtick' | 'tilde')[];
}

/**
 * Returns the auto-fixed text when it differs from the input, else null.
 * Core's `fixText` finds the Mermaid blocks itself, with the same fence rules
 * as diagnostics, `mermaid-lint --fix` and the formatter, so a block the
 * config's `fences` excludes is never rewritten.
 */
export async function computeFix(
  path: string,
  text: string,
  opts: FixOptions = {},
): Promise<string | null> {
  const { fixText } = await loadCore();
  const fixed = fixText(text, { path, fences: opts.fences });
  return fixed === text ? null : fixed;
}
