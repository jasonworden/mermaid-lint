import type { FenceMarker } from './fences.js';
import { type FixOptions, fixText } from './fix.js';
import {
  type FormatOptions,
  type FormatReport,
  formatTextWithReport,
} from './format.js';
import { changedRuns, diffLines } from './line-diff.js';

/**
 * Apply {@link fixText}'s mechanical fixes, then {@link formatTextWithReport}'s
 * layout, to one document: what `mermaid-lint fix` writes.
 *
 * In this order because `fixText` keeps line counts, as markdownlint, remark
 * and textlint need of it, while the formatter is free to change them:
 * formatting last lays out the fixed text, and nothing has to map lines
 * through a layout change.
 *
 * The report is the formatter's, except for `changes` when the fixes changed
 * anything: they are then the runs of the shortest line diff from `src` to
 * `text` ({@link diffLines}), so they are in lines of `src` and cover the
 * fixes too, and replacing each with its `lines`, last first, turns `src`
 * into `text`. A block can then have more than one run, where an unchanged
 * line separates its changes. `skipped`, `diagrams` and `formatted` are the
 * formatter's as they are: the fixes move no opening fence (the one line
 * they can add closes an unclosed fence at the end of the document), so a
 * skipped block's `line` is a line of `src` too.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation, as for both steps, and
 *   the resolved rules (and mermaid major) the rule-backed fixes follow.
 * @returns The fixed and formatted text, with the formatter's report.
 * @public
 */
export function fixAndFormat(
  src: string,
  opts?: FormatOptions &
    Pick<FixOptions, 'rules' | 'major'> & {
      path?: string;
      fences?: readonly FenceMarker[];
    },
): FormatReport {
  const fixed = fixText(src, {
    path: opts?.path,
    fences: opts?.fences,
    rules: opts?.rules,
    major: opts?.major,
  });
  const report = formatTextWithReport(fixed, opts);
  if (fixed === src) return report;
  return {
    ...report,
    changes: changedRuns(src.split('\n'), report.text.split('\n')),
  };
}
