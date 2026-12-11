/**
 * A unified diff of two texts, line by line, for `--diff` in fmt, check and
 * fix. The lines come from core's output; this only shows them.
 */

import chalk from 'chalk';

/** Lines of context around each change, as `diff -u` and git print. */
const CONTEXT = 3;

type Op = { kind: ' ' | '-' | '+'; text: string };

/** How each part of a diff is shown: plain, or colored by the caller. */
export interface DiffStyle {
  header: (s: string) => string;
  hunk: (s: string) => string;
  removed: (s: string) => string;
  added: (s: string) => string;
}

const PLAIN: DiffStyle = {
  header: (s) => s,
  hunk: (s) => s,
  removed: (s) => s,
  added: (s) => s,
};

/**
 * `--diff` output on stdout (fmt, check and fix), colored as git colors a
 * diff on a terminal.
 */
export const DIFF_STYLE: DiffStyle = {
  header: (s) => chalk.bold(s),
  hunk: (s) => chalk.cyan(s),
  removed: (s) => chalk.red(s),
  added: (s) => chalk.green(s),
};

const NO_EOL = '\\ No newline at end of file';

/**
 * Split a text into lines, without their `\n`. A last line with no newline
 * after it is flagged, so it differs from the same line with one.
 */
function splitLines(text: string): { lines: string[]; noEol: boolean } {
  if (text === '') return { lines: [], noEol: false };
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') {
    lines.pop();
    return { lines, noEol: false };
  }
  return { lines, noEol: true };
}

/**
 * The shortest edit script from `a` to `b` (Myers' O(ND) algorithm), as a list
 * of kept, removed and added lines. The lines both share at the start and end
 * are matched first, and each step of the search keeps only the diagonals it
 * reached, so time and memory grow with the number of changed lines (D), not
 * the length of the file: fmt changes few lines of a long document.
 */
function editScript(a: string[], b: string[]): Op[] {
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
  const keep = (lines: string[]): Op[] =>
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

function middleScript(a: string[], b: string[]): Op[] {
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
  const ops: Op[] = [];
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

/** A hunk range: `start` as `diff -u` prints it, and `,len` unless it is 1. */
function range(first: number, len: number): string {
  const start = len === 0 ? first : first + 1;
  return len === 1 ? `${start}` : `${start},${len}`;
}

/**
 * A unified diff from `before` to `after`, both shown under `path`, or `''`
 * when they are equal. Each line keeps its own bytes (a CRLF line keeps its
 * `\r`), and a last line with no newline is marked as `diff -u` marks it.
 */
export function unifiedDiff(
  path: string,
  before: string,
  after: string,
  style: DiffStyle = PLAIN,
): string {
  if (before === after) return '';
  const a = splitLines(before);
  const b = splitLines(after);
  // Compare a newline-less last line as different from the same text with a
  // newline: \0 cannot occur in a line of text read from a file we format.
  const key = (s: { lines: string[]; noEol: boolean }) =>
    s.noEol
      ? [...s.lines.slice(0, -1), `${s.lines[s.lines.length - 1]}\0`]
      : s.lines;
  const ops = editScript(key(a), key(b));

  const out: string[] = [
    style.header(`--- ${path}`),
    style.header(`+++ ${path}`),
  ];
  // Each op's position in `a` and `b` before it, to number the hunks.
  let ai = 0;
  let bi = 0;
  const pos = ops.map((op) => {
    const at = { a: ai, b: bi };
    if (op.kind !== '+') ai++;
    if (op.kind !== '-') bi++;
    return at;
  });

  let i = 0;
  while (i < ops.length) {
    if (ops[i].kind === ' ') {
      i++;
      continue;
    }
    // A hunk: CONTEXT lines before the first change, through the last change
    // with no more than 2 * CONTEXT kept lines between changes, then CONTEXT.
    const start = Math.max(0, i - CONTEXT);
    let end = i;
    let j = i;
    while (j < ops.length) {
      if (ops[j].kind !== ' ') {
        end = j;
        j++;
        continue;
      }
      let run = j;
      while (run < ops.length && ops[run].kind === ' ') run++;
      if (run === ops.length || run - j > 2 * CONTEXT) break;
      j = run;
    }
    const stop = Math.min(ops.length, end + 1 + CONTEXT);
    const hunk = ops.slice(start, stop);
    const aLen = hunk.filter((op) => op.kind !== '+').length;
    const bLen = hunk.filter((op) => op.kind !== '-').length;
    out.push(
      style.hunk(
        `@@ -${range(pos[start].a, aLen)} +${range(pos[start].b, bLen)} @@`,
      ),
    );
    for (let h = start; h < stop; h++) {
      const op = ops[h];
      const text = op.text.endsWith('\0') ? op.text.slice(0, -1) : op.text;
      const line = `${op.kind}${text}`;
      out.push(
        op.kind === '-'
          ? style.removed(line)
          : op.kind === '+'
            ? style.added(line)
            : line,
      );
      if (op.text.endsWith('\0')) out.push(NO_EOL);
    }
    i = stop;
  }
  return `${out.join('\n')}\n`;
}
