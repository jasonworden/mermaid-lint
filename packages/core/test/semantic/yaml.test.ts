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
    // A header on the line below its key.
    expect(lines('yaml\na:\n  >\n    b')).toEqual([3]);
  });

  it('flags a stripped folded block with a blank or deeper line in it', () => {
    for (const body of [
      'yaml\na: >-\n  b\n\n  c',
      'yaml\na: >-\n  b\n    c\n  d',
      // The indentation indicator sets the content's indentation, so `b`
      // is deeper than it: mermaid draws `b\nc`.
      'yaml\na: >2-\n    b\n  c',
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
      // Trailing blank lines after a stripped block are dropped, and so
      // are leading ones: mermaid draws `b`.
      'yaml\na: >-\n  b\n\n',
      'yaml\na: >-\n\n  b',
      // A `>` continuing a plain value is its text: `foo > bar`.
      'yaml\na: foo\n  >\n    bar',
      // Inside a quoted value that runs over lines: `x b: > c`.
      'yaml\na: "x\n  b: >\n    c"',
      "yaml\na: 'x\n  b: >\n    c'",
      'yaml\na: "q \\" b: >\n  x"',
      // Inside a flow collection that runs over lines.
      'yaml\na: [\n  b: >,\n  c\n]',
      // A comment ending in `word: >`: `a` holds a map.
      'yaml\na: # note: >\n  b: 1',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('does not run on mermaid 12, which has no YAML diagram', () => {
    expect(only12(yaml('yaml\na: >\n  b'), RULE)).toEqual([]);
  });
});

// mermaid 13's own model of the YAML: the strings it holds, with the source
// offset each starts at and whether it is a literal block (`multiline`).
interface YamlNode {
  type: string;
  value?: unknown;
  multiline?: boolean;
  range?: { start: number };
  members?: { value: YamlNode }[];
  items?: YamlNode[];
}

function strings(node: YamlNode | undefined, out: YamlNode[] = []): YamlNode[] {
  if (node === undefined) return out;
  if (node.type === 'string') out.push(node);
  for (const member of node.members ?? []) strings(member.value, out);
  for (const item of node.items ?? []) strings(item, out);
  return out;
}

describe('yaml-folded-line-break against mermaid 13', () => {
  it('flags exactly the folded block scalars mermaid holds a line break in', async () => {
    const mermaid = (
      (await import('mermaid')) as unknown as {
        createMermaid(): {
          prepare(
            text: string,
          ): Promise<{ parse: { model: { root: YamlNode } } }>;
        };
      }
    ).createMermaid();
    const bodies = [
      'yaml\na: >\n  b',
      'yaml\na: >-\n  b\n  c',
      'yaml\na: >-\n  b\n\n  c',
      'yaml\na: >-\n\n  b',
      'yaml\na: >-\n  b\n    c\n  d',
      'yaml\na: >-\n  b\n    \n  c',
      'yaml\na: >2-\n    b\n  c',
      'yaml\na: >-2\n   b\n  c',
      'yaml\na:\n  >\n    b',
      'yaml\n- >\n  b\n- x: >-\n    c\n\n    d',
      'yaml\na: &x >-\n  b\n\n  c\nb: *x',
      'yaml\na: |\n  k: >\n    v\nb: >\n  w',
      'yaml\na: foo\n  >\n    bar',
      'yaml\na: foo\n\n  >\n    bar',
      'yaml\na: "x\n  b: >\n    c"',
      "yaml\na: 'it''s\n  b: >\n  x'\nc: >\n  y",
      'yaml\na: [\n  "b: >",\n  c\n]\nd: >-\n  e\n\n  f',
      'yaml\na: # note: >\n  b: 1',
      'yaml\nurl: http://x\nb: >\n  c',
    ];
    for (const body of bodies) {
      const { model } = (await mermaid.prepare(body)).parse;
      const expected = strings(model.root).filter(
        (s) =>
          !s.multiline &&
          typeof s.value === 'string' &&
          s.value.includes('\n') &&
          /^(?:&\S+\s+)?>/.test(body.slice(s.range?.start ?? 0)),
      );
      expect(lines(body).length, body).toBe(expected.length);
    }
  });
});
