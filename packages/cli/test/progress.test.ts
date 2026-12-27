import { describe, expect, it } from 'vitest';
import { createProgress } from '../src/progress.js';

function stream(isTTY: boolean | undefined) {
  const written: string[] = [];
  return {
    isTTY,
    written,
    write(text: string) {
      written.push(text);
    },
  };
}

describe('createProgress', () => {
  it('writes one line per call to a terminal', () => {
    const tty = stream(true);
    const progress = createProgress(tty, false);
    progress('scanning a.md');
    progress('scanning b.md');
    expect(tty.written).toHaveLength(2);
    expect(tty.written[0]).toContain('scanning a.md');
    expect(tty.written[1]).toMatch(/scanning b\.md.*\n$/s);
  });

  it('writes nothing to a pipe or a file', () => {
    for (const isTTY of [false, undefined]) {
      const pipe = stream(isTTY);
      createProgress(pipe, false)('scanning a.md');
      expect(pipe.written).toEqual([]);
    }
  });

  it('writes nothing under --quiet, on a terminal too', () => {
    const tty = stream(true);
    createProgress(tty, true)('scanning a.md');
    expect(tty.written).toEqual([]);
  });
});
