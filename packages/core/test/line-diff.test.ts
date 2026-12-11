import { describe, expect, it } from 'vitest';
import { changedRuns, diffLines } from '../src/line-diff.js';

/** Replace each run with its lines, last first, as the contract promises. */
function rebuild(before: string[], after: string[]): string[] {
  const out = [...before];
  for (const c of [...changedRuns(before, after)].reverse()) {
    out.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...c.lines);
  }
  return out;
}

describe('diffLines', () => {
  it('keeps, removes and adds lines in order', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual([
      { kind: ' ', text: 'a' },
      { kind: '-', text: 'b' },
      { kind: '+', text: 'x' },
      { kind: ' ', text: 'c' },
    ]);
  });
});

describe('changedRuns', () => {
  it('is empty for equal texts', () => {
    expect(changedRuns(['a', 'b'], ['a', 'b'])).toEqual([]);
  });

  it('reports a replacement in input and output lines', () => {
    expect(changedRuns(['a', 'b', 'c'], ['a', 'x', 'y', 'c'])).toEqual([
      { startLine: 2, endLine: 2, formattedStartLine: 2, lines: ['x', 'y'] },
    ]);
  });

  it('reports a pure addition as an empty range', () => {
    expect(changedRuns(['a', 'c'], ['a', 'b', 'c'])).toEqual([
      { startLine: 2, endLine: 1, formattedStartLine: 2, lines: ['b'] },
    ]);
  });

  it('reports a pure removal with no lines', () => {
    expect(changedRuns(['a', 'b', 'c'], ['a', 'c'])).toEqual([
      { startLine: 2, endLine: 2, formattedStartLine: 2, lines: [] },
    ]);
  });

  it('splits runs at kept lines, and the runs rebuild the text', () => {
    const before = ['```mermaid', 'flowchart TD', 'A->B', '```', 'text', '```'];
    const after = [
      '```mermaid',
      'flowchart TD',
      '    A-->B',
      '```',
      'text',
      '```',
      '```',
    ];
    expect(changedRuns(before, after)).toHaveLength(2);
    expect(rebuild(before, after)).toEqual(after);
  });
});
