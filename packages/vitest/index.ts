import {
  type Diagnostic,
  type LintFilesOptions,
  blockToDiagnostics,
  collectMermaidBlocks,
  isMermaidSetting,
  mermaidSource,
  resolveRules,
  selectFailures,
  validateConfig,
  withRelated,
} from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';

export type { MermaidBlockResult } from '@mermaid-lint/core';
export { lintMermaidFiles } from '@mermaid-lint/core';

/** Options for {@link defineMermaidTests}: discovery, per-rule severities, strict. */
export interface MermaidTestOptions extends LintFilesOptions {
  /** Also fail on `warning`-severity semantic findings, not just errors. */
  strict?: boolean;
}

/**
 * The message to show for `d`. A mermaid 13 warning's id (`mermaid/<CODE>`)
 * leads it: this host shows no rule id, and the id is what a `rules` entry
 * or a suppression directive names to act on that one code.
 */
const withId = (d: Diagnostic): string =>
  withRelated(
    d.ruleId.startsWith('mermaid/') ? `${d.ruleId}: ${d.message}` : d.message,
    d.related,
  );

/**
 * Register one Vitest test per Mermaid block found under `opts`, failing any
 * block whose diagnostics include a syntax error or (under `strict`) a semantic
 * warning. Blocks are collected synchronously so tests register during Vitest's
 * collection phase; validation runs asynchronously inside each test.
 */
export function defineMermaidTests(opts: MermaidTestOptions = {}): void {
  const { strict = false, rules, mermaid, render, ...discoverOpts } = opts;
  // Checked up front: an unknown value would otherwise validate with the
  // bundled copy while the user believes their project's mermaid decided.
  if (mermaid !== undefined && !isMermaidSetting(mermaid)) {
    throw new Error(
      `@mermaid-lint/vitest: mermaid must be "bundled" or "project", got: ${JSON.stringify(mermaid)}`,
    );
  }
  const renderProblem = validateConfig({ render });
  if (renderProblem) throw new Error(`@mermaid-lint/vitest: ${renderProblem}`);
  const resolved = resolveRules({ rules });
  const blocks = collectMermaidBlocks(discoverOpts);

  describe('Mermaid diagrams', () => {
    it('finds at least one diagram', () => {
      expect(blocks.length, 'no mermaid blocks found').toBeGreaterThan(0);
    });

    it.each(blocks)('$path:$line is valid', async (block) => {
      const diagnostics = await blockToDiagnostics(block, resolved, {
        // Read at lint time: the project is wherever the tests run.
        mermaid: mermaidSource(mermaid, process.cwd()),
        render,
      });
      const failures = selectFailures(diagnostics, strict);
      const detail = failures.map(withId).join('; ');
      expect(failures, `${block.path}:${block.line}: ${detail}`).toHaveLength(
        0,
      );
    });
  });
}
