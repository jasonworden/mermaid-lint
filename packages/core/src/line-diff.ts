import type { FormatChange } from './format.js';

/**
 * One line of a line diff: kept (`' '`), removed (`'-'`) or added (`'+'`).
 *
 * @public
 */
export interface LineEdit {
  kind: ' ' | '-' | '+';
  text: string;
}

/**
 * The shortest edit script from `a` to `b` (Myers' O(ND) algorithm), as a list
 * of kept, removed and added lines: the diff behind `mermaid-lint fmt --diff`
 * and {@link fixAndFormat}'s `changes`. The lines both share at the start and end
 * are matched first, and each step of the search keeps only the diagonals it
 * reached, so time and memory grow with the number of changed lines (D), not
 * the length of the file: fmt changes few lines of a long document.
 *
 * @param a - The lines before.
 * @param b - The lines after.
 * @returns Every line of both, in order, each kept, removed or added.
 * @public
 */
export function diffLines(a: string[], b: string[]): LineEdit[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }
  const keep = (lines: string[]): LineEdit[] =>
    lines.map((text) => ({ kind: ' ', text }));
  return [
    ...keep(a.slice(0, head)),
    ...middleScript(
      a.slice(head, a.length - tail),
      b.slice(head, b.length - tail),
    ),
    ...keep(a.slice(a.length - tail)),
  ];
}

function middleScript(a: string[], b: string[]): LineEdit[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  // trace[d] holds v for diagonals -d..d as it stood before step d.
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }

  // Walk the trace back from (n, m), collecting the ops in reverse.
  const ops: LineEdit[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const vd = trace[d];
    const at = (k: number) => vd[k + d];
    const k = x - y;
    const prevK =
      k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ kind: ' ', text: a[--x] });
      y--;
    }
    if (x === prevX) ops.push({ kind: '+', text: b[--y] });
    else ops.push({ kind: '-', text: a[--x] });
  }
  // Step 0 is the snake from (0, 0) along the diagonal.
  while (x > 0) {
    ops.push({ kind: ' ', text: a[--x] });
    y--;
  }
  return ops.reverse();
}

/**
 * Each run of changed lines in the shortest diff from `before` to `after`,
 * as a {@link FormatChange}: input lines `startLine` to `endLine` (an empty
 * range, `endLine` one less, for a pure addition) became `lines`. Replacing
 * the runs, last first, turns `before` into `after`.
 */
export function changedRuns(before: string[], after: string[]): FormatChange[] {
  const runs: FormatChange[] = [];
  let beforeLine = 1;
  let afterLine = 1;
  let run: FormatChange | undefined;
  for (const { kind, text } of diffLines(before, after)) {
    if (kind === ' ') {
      run = undefined;
      beforeLine++;
      afterLine++;
      continue;
    }
    if (!run) {
      run = {
        startLine: beforeLine,
        endLine: beforeLine - 1,
        formattedStartLine: afterLine,
        lines: [],
      };
      runs.push(run);
    }
    if (kind === '-') {
      run.endLine = beforeLine++;
    } else {
      run.lines.push(text);
      afterLine++;
    }
  }
  return runs;
}
