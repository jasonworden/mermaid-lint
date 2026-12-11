import type { FenceMarker } from './fences.js';
import { fixText } from './fix.js';
import {
  type FormatChange,
  type FormatOptions,
  type FormatReport,
  changedRun,
  formatTextWithReport,
} from './format.js';

/**
 * Apply {@link fixText}'s mechanical fixes, then {@link formatTextWithReport}'s
 * layout, to one document: what `mermaid-lint fix` writes.
 *
 * In this order because `fixText` keeps line counts, as markdownlint, remark
 * and textlint need of it, while the formatter is free to change them:
 * formatting last lays out the fixed text, and nothing has to map lines
 * through a layout change.
 *
 * The report is the formatter's, with one difference: its `changes` are in
 * lines of `src`, not of the fixed text, and cover the fixes too, so
 * replacing each run with its `lines`, last first, turns `src` into `text`.
 * They are needed because closing an unclosed fence adds a line. A fixed
 * line away from the formatter's run for its block is a run of its own, so a
 * block can have more than one. `skipped`,
 * `diagrams` and `formatted` are the formatter's as they are; the fixes move
 * no opening fence, so a skipped block's `line` is a line of `src` too.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation, as for both steps.
 * @returns The fixed and formatted text, with the formatter's report.
 * @public
 */
export function fixAndFormat(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): FormatReport {
  const fixed = fixText(src, { path: opts?.path, fences: opts?.fences });
  const report = formatTextWithReport(fixed, opts);
  if (fixed === src) return report;
  return { ...report, changes: composeChanges(src, fixed, report) };
}

/**
 * The runs that turn `src` into `report.text`, given that `fixed` lies
 * between them: `fixText` rewrote lines of `src` in place and may have added
 * a closing fence, and `report.changes` are runs in lines of `fixed`. Each
 * formatter run is kept whole, joined with any fixed line it overlaps or
 * touches; a fixed line elsewhere is a run of its own, or of its neighbours.
 */
function composeChanges(
  src: string,
  fixed: string,
  report: FormatReport,
): FormatChange[] {
  const before = src.split('\n');
  const mid = fixed.split('\n');
  const after = report.text.split('\n');
  const whole = () => {
    const run = changedRun(before, after, 1, 1);
    return run ? [run] : [];
  };

  // For each line of `fixed`, the line of `src` it came from, or -1 for a
  // line the fixes added. The walk is `fix_mermaid`'s: a mismatched line is
  // an addition only when the `src` line reappears right after it.
  const origin: number[] = [];
  let i = 0;
  for (let j = 0; j < mid.length; j++) {
    if (i < before.length && before[i] === mid[j]) {
      origin.push(i++);
      continue;
    }
    const added =
      i >= before.length ||
      (mid.length - j > before.length - i && before[i] === mid[j + 1]);
    origin.push(added ? -1 : i++);
  }
  if (i !== before.length) return whole();

  // Spans of `fixed`, 0-based and half-open: each formatter run, and each
  // line the fixes changed or added. Joined where they overlap or touch.
  const spans: Array<{ start: number; end: number }> = [];
  for (const c of report.changes) {
    spans.push({ start: c.startLine - 1, end: c.endLine });
  }
  for (let j = 0; j < mid.length; j++) {
    if (origin[j] === -1 || before[origin[j]] !== mid[j]) {
      spans.push({ start: j, end: j + 1 });
    }
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const groups: Array<{ start: number; end: number }> = [];
  for (const span of spans) {
    const last = groups[groups.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else groups.push({ ...span });
  }

  // How many lines each formatter run added (or, negative, dropped).
  const growth = (c: FormatChange) =>
    c.lines.length - (c.endLine - c.startLine + 1);
  const kept = (from: number, to: number) => {
    let n = 0;
    for (let j = from; j < to; j++) if (origin[j] !== -1) n++;
    return n;
  };

  const changes: FormatChange[] = [];
  for (const { start, end } of groups) {
    let afterStart = start;
    let afterCount = end - start;
    for (const c of report.changes) {
      if (c.endLine <= start && c.startLine - 1 < start) {
        afterStart += growth(c);
      } else if (c.startLine - 1 >= start && c.endLine <= end) {
        afterCount += growth(c);
      }
    }
    const beforeStart = kept(0, start);
    const beforeCount = kept(start, end);
    const run = changedRun(
      before.slice(beforeStart, beforeStart + beforeCount),
      after.slice(afterStart, afterStart + afterCount),
      beforeStart + 1,
      afterStart + 1,
    );
    if (run) changes.push(run);
  }

  // The runs must rebuild the text exactly; if they somehow do not, one run
  // over everything that changed is still right.
  const rebuilt = [...before];
  for (const c of [...changes].reverse()) {
    rebuilt.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...c.lines);
  }
  return rebuilt.join('\n') === report.text ? changes : whole();
}
