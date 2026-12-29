import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

/** The `pie` line up to where a row may start: `pie "a" : 1` is a slice. */
const PIE_HEADER_RE = /^\s*pie(?:\s+showData)?/;

/** A label's opening quote, with nothing but blanks before it. */
const LABEL_START_RE = /^\s*(["'])/;

/**
 * A label in either quote style, from its opening quote. `\` escapes any
 * character but a line break, which a label may hold as it is.
 * Captures [1]=double-quoted label, [2]=single-quoted label.
 */
const LABEL_RE = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/y;

/**
 * What follows a label in a data row, `"label" : value`, up to its line's end
 * or a comment. Captures [1]=value. The sign is optional: a negative value
 * still counts as a slice, but only a zero is flagged (see `pie-zero-value`).
 */
const PIE_VALUE_RE =
  /[^\S\n]*:[^\S\n]*(-?\d+(?:\.\d+)?)[^\S\n]*(?:%%[^\n]*)?(?=\n|$)/y;

interface PieSlice {
  label: string;
  value: number;
  line: number;
}

function parsePieSlices(lines: string[], headerLine: number): PieSlice[] {
  const slices: PieSlice[] = [];
  const text = lines.join('\n');
  // Quotes with no closing one ahead, so that no later line looks again.
  const unclosed = new Set<string>();
  let start = 0; // of line `i` in `text`
  for (let i = 0; i < lines.length; i++) {
    const lineStart = start;
    start += lines[i].length + 1;
    const header =
      i === headerLine - 1
        ? (PIE_HEADER_RE.exec(lines[i])?.[0].length ?? 0)
        : 0;
    const open = LABEL_START_RE.exec(lines[i].slice(header));
    if (open === null || unclosed.has(open[1])) continue;
    LABEL_RE.lastIndex = lineStart + header + open[0].length - 1;
    const label = LABEL_RE.exec(text);
    if (label === null) {
      unclosed.add(open[1]);
      continue;
    }
    PIE_VALUE_RE.lastIndex = LABEL_RE.lastIndex;
    const value = PIE_VALUE_RE.exec(text);
    if (value === null) continue;
    slices.push({
      label: (label[1] ?? label[2]).replace(/\\(["'\\])/g, '$1'),
      value: Number(value[1]),
      line: i + 1,
    });
    // A label that ran on: go on below the row's last line.
    while (start < PIE_VALUE_RE.lastIndex) start += lines[++i].length + 1;
  }
  return slices;
}

/** A label as a message quotes it: on one line. */
function oneLine(label: string): string {
  return label.replace(/\r?\n/g, ' ');
}

function isPie(block: Block): boolean {
  return block.type === 'pie';
}

export const pieDuplicateLabel: Rule = {
  id: 'pie-duplicate-label',
  appliesTo: isPie,
  evaluate: ({ lines, headerLine, fileLine }) => {
    const seen = new Map<string, number>(); // label -> first line
    const findings: RuleFinding[] = [];
    for (const slice of parsePieSlices(lines, headerLine)) {
      const firstLine = seen.get(slice.label);
      if (firstLine === undefined) {
        seen.set(slice.label, slice.line);
      } else {
        findings.push({
          message: `pie slice "${oneLine(slice.label)}" is defined more than once (first on line ${fileLine(firstLine)}); mermaid keeps the first value and ignores this one, so the slice is drawn once, at the first value.`,
          line: slice.line,
        });
      }
    }
    return findings;
  },
};

export const pieZeroValue: Rule = {
  id: 'pie-zero-value',
  appliesTo: isPie,
  evaluate: ({ lines, headerLine }) =>
    parsePieSlices(lines, headerLine)
      .filter((slice) => slice.value === 0)
      .map((slice) => ({
        message: `pie slice "${oneLine(slice.label)}" has a value of 0 and renders as an invisible (zero-area) slice.`,
        line: slice.line,
      })),
};

export const pieNoData: Rule = {
  id: 'pie-no-data',
  absence: true,
  appliesTo: isPie,
  evaluate: ({ lines, headerLine }) => {
    if (parsePieSlices(lines, headerLine).length > 0) return [];
    return [
      {
        message:
          'pie chart has no data slices and renders empty; add at least one `"label" : value` row.',
        line: headerLine,
      },
    ];
  },
};
