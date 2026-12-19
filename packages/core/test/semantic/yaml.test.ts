import { describe, expect, it } from 'vitest';
import { block, only, only12 } from './helpers.js';

const RULE = 'yaml-folded-line-break';
const yaml = (body: string, type = 'yaml') => block(body, type);
const lines = (body: string, type?: string) =>
  only(yaml(body, type), RULE).map((f) => f.line);

describe('yaml-folded-line-break rule', () => {
  it('flags a folded block that keeps its final line break', () => {
    const [finding] = only(yaml('yaml\na: >\n  b'), RULE);
    expect(finding.line).toBe(2);
    expect(finding.severity).toBe('warn');
    expect(finding.message).toContain('the folded block scalar of `a`');
    expect(finding.message).toContain('visible `\\n` after the text');
    for (const header of [
      'a: >+',
      'a: >2',
      'a: >+2',
      'a: > # note',
      'a: &x >',
      'A: >',
      '"a b": >',
    ]) {
      expect(lines(`yaml\n${header}\n   b`), header).toEqual([2]);
    }
  });

  it('flags one in a list item, nested under a key, with CRLF, or on yaml-beta', () => {
    const item = only(yaml('yaml\nitems:\n  - >\n    b'), RULE);
    expect(item.map((f) => f.line)).toEqual([3]);
    expect(item[0].message).toContain('this folded block scalar');
    expect(lines('yaml\n- a: >\n    b\n  c: 1')).toEqual([2]);
    expect(lines('yaml\na:\n  b: >\n    c\n  d: 1')).toEqual([3]);
    expect(lines('yaml\r\na: >\r\n  b\r\n')).toEqual([2]);
    expect(lines('yaml-beta\na: >\n  b', 'yaml-beta')).toEqual([2]);
  });

  it('flags a stripped folded block with a blank or deeper line in it', () => {
    for (const body of [
      'yaml\na: >-\n  b\n\n  c',
      'yaml\na: >-\n  b\n    c\n  d',
    ]) {
      const found = only(yaml(body), RULE);
      expect(
        found.map((f) => f.line),
        body,
      ).toEqual([2]);
      expect(found[0].message, body).toContain('keeps a line break');
    }
  });

  it('leaves alone what mermaid draws without a stray `\\n`', () => {
    for (const body of [
      // The fixed forms: stripped, or a literal block drawn line by line.
      'yaml\na: >-\n  b\n  c',
      'yaml\na: |\n  b\n  c',
      'yaml\na: |+\n  b\n',
      // A `key: >` inside a literal block is its text.
      'yaml\na: |\n  b: >\n    c',
      // A `>` ending a plain or quoted value, or in a comment.
      'yaml\na: x >',
      'yaml\na: "x >"',
      'yaml\n# a: >\n#   b\nc: 1',
      'yaml\n%% a: >\nc: 1',
      // No content: the value is empty.
      'yaml\na: >\nb: 1',
      // Trailing blank lines after a stripped block are dropped.
      'yaml\na: >-\n  b\n\n',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('does not run on mermaid 12, which has no YAML diagram', () => {
    expect(only12(yaml('yaml\na: >\n  b'), RULE)).toEqual([]);
  });
});
