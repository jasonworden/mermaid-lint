import type { MermaidSource, RulesConfig } from '@mermaid-lint/core';
import { loadCore } from './core.js';

export interface FixOptions {
  /** Fence markers to recognize — the project config's `fences`. */
  fences?: ('backtick' | 'tilde')[];
  /**
   * The project config's `rules` and `semantic`: a rule-backed fix applies
   * only where its rule would report, as diagnostics read them.
   */
  rules?: RulesConfig;
  semantic?: boolean;
  /**
   * The `mermaid` diagnostics validate with: its major decides which rules,
   * and so which rule-backed fixes, run. Defaults to the bundled copy.
   */
  mermaid?: MermaidSource;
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
  const { fixText, mermaidMajorOf, resolveRules } = await loadCore();
  const fixed = fixText(text, {
    path,
    fences: opts.fences,
    rules: resolveRules({ rules: opts.rules, semantic: opts.semantic }),
    major: mermaidMajorOf(opts.mermaid),
  });
  return fixed === text ? null : fixed;
}
