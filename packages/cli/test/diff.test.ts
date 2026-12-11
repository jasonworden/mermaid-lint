import { describe, expect, it } from 'vitest';
import { unifiedDiff } from '../src/diff.js';

/** Apply a unified diff to `before`, as patch would, to check it round-trips. */
function apply(before: string, diff: string): string {
  const src = before === '' ? [] : before.split('\n');
  const srcNoEol = src.length > 0 && src[src.length - 1] !== '';
  if (!srcNoEol) src.pop();
  const out: string[] = [];
  let at = 0;
  let last = '';
  let newSideNoEol = false;
  for (const line of diff.split('\n').slice(2, -1)) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@$/.exec(line);
    if (hunk) {
      const len = hunk[2] === undefined ? 1 : Number(hunk[2]);
      const start = len === 0 ? Number(hunk[1]) : Number(hunk[1]) - 1;
      while (at < start) out.push(src[at++]);
    } else if (line === '\\ No newline at end of file') {
      if (last !== '-') newSideNoEol = true;
    } else {
      last = line[0];
      if (last !== '+') at++;
      if (last !== '-') out.push(line.slice(1));
    }
  }
  // An old last line no hunk reached keeps its own (missing) newline.
  const noEol = at < src.length ? srcNoEol : newSideNoEol;
  while (at < src.length) out.push(src[at++]);
  if (out.length === 0) return '';
  return out.join('\n') + (noEol ? '' : '\n');
}

describe('unifiedDiff', () => {
  it('is empty for equal texts', () => {
    expect(unifiedDiff('a.md', 'x\n', 'x\n')).toBe('');
  });

  it('prints headers, a hunk with three lines of context, and changes', () => {
    const before = 'a\nb\nc\nd\ne\nf\ng\nh\n';
    const after = 'a\nb\nc\nd\nE\nf\ng\nh\n';
    expect(unifiedDiff('docs/a.md', before, after)).toBe(
      [
        '--- docs/a.md',
        '+++ docs/a.md',
        '@@ -2,7 +2,7 @@',
        ' b',
        ' c',
        ' d',
        '-e',
        '+E',
        ' f',
        ' g',
        ' h',
        '',
      ].join('\n'),
    );
  });

  it('splits changes more than six kept lines apart into two hunks', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `l${i}`);
    const after = [...lines];
    after[1] = 'X';
    after[15] = 'Y';
    const diff = unifiedDiff(
      'a',
      `${lines.join('\n')}\n`,
      `${after.join('\n')}\n`,
    );
    expect(diff.match(/^@@ .* @@$/gm)).toEqual([
      '@@ -1,5 +1,5 @@',
      '@@ -13,7 +13,7 @@',
    ]);
  });

  it('marks a last line with no newline', () => {
    expect(unifiedDiff('a.mmd', 'graph TD\nA', 'graph TD\n    A')).toBe(
      [
        '--- a.mmd',
        '+++ a.mmd',
        '@@ -1,2 +1,2 @@',
        ' graph TD',
        '-A',
        '\\ No newline at end of file',
        '+    A',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });

  it('numbers an insertion into an empty text from 0', () => {
    expect(unifiedDiff('a', '', 'x\n')).toBe(
      '--- a\n+++ a\n@@ -0,0 +1 @@\n+x\n',
    );
  });

  it('applies the style to each part', () => {
    const diff = unifiedDiff('a', 'x\n', 'y\n', {
      header: (s) => `<h>${s}`,
      hunk: (s) => `<@>${s}`,
      removed: (s) => `<->${s}`,
      added: (s) => `<+>${s}`,
    });
    expect(diff).toBe('<h>--- a\n<h>+++ a\n<@>@@ -1 +1 @@\n<->-x\n<+>+y\n');
  });

  it('round-trips through patch on generated edits', () => {
    // A small deterministic generator, so a failure reproduces.
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const words = ['a', 'b', 'c', '', '    d', 'end'];
    for (let t = 0; t < 300; t++) {
      const make = () =>
        Array.from({ length: rand(25) }, () => words[rand(words.length)]).join(
          '\n',
        ) + (rand(4) === 0 ? '' : '\n');
      const before = make();
      const after = rand(2) === 0 ? make() : before.replace(/a/g, '  a');
      const diff = unifiedDiff('f', before, after);
      if (before === after) expect(diff).toBe('');
      else expect(apply(before, diff)).toBe(after);
    }
  });
});
