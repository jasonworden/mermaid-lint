/**
 * A unified diff of two texts, line by line, for `--diff` in fmt, check and
 * fix. The lines come from core's output; this only shows them.
 */

import { diffLines } from '@mermaid-lint/core';
import chalk from 'chalk';

/** Lines of context around each change, as `diff -u` and git print. */
const CONTEXT = 3;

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
  const ops = diffLines(key(a), key(b));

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
