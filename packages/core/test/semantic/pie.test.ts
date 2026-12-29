import { describe, expect, it } from 'vitest';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS } from '../../src/rules.js';
import { block, only, superlinearGrowth, timeGrowth } from './helpers.js';

describe('pie-duplicate-label rule', () => {
  function pieBlock(body: string): Block {
    return block(body, 'pie');
  }

  // Render probe, mermaid 12.4.1 and 13.0.0 alike: `"Dogs" : 10`, `"Cats" :
  // 10`, `"Dogs" : 90` draws two slices at 50% each, so the repeat's value is
  // dropped and the first kept (13 also warns, PIE_DUPLICATE_SLICE). The
  // message must not claim a separate slice.
  it('says mermaid keeps the first value', () => {
    const b = pieBlock('pie\n  "Dogs" : 10\n  "Cats" : 5\n  "Dogs" : 3');
    const [warning] = only(b, 'pie-duplicate-label');
    expect(warning.message).toContain('mermaid keeps the first value');
    expect(warning.message).not.toContain('separate slices');
  });

  it('returns [] when every slice label is unique', () => {
    const b = pieBlock('pie title Pets\n  "Dogs" : 10\n  "Cats" : 5');
    expect(only(b, 'pie-duplicate-label')).toEqual([]);
  });

  it('fires when a label is repeated (warn)', () => {
    const b = pieBlock('pie\n  "Dogs" : 10\n  "Cats" : 5\n  "Dogs" : 3');
    const warnings = only(b, 'pie-duplicate-label');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('"Dogs"');
    expect(warnings[0].message).toContain('first on line 2');
    expect(warnings[0].line).toBe(4);
  });

  it('fires for single-quoted labels too', () => {
    const b = pieBlock("pie\n  'Dogs' : 10\n  'Dogs' : 3");
    const warnings = only(b, 'pie-duplicate-label');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('"Dogs"');
  });

  it('returns [] for non-pie diagrams', () => {
    const b = block('flowchart LR\n  A --> B');
    expect(only(b, 'pie-duplicate-label')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram pie-duplicate-label', () => {
    const b = pieBlock(
      'pie\n  %% mermaid-lint-disable-diagram pie-duplicate-label: legacy suppression test\n  "Dogs" : 10\n  "Dogs" : 3',
    );
    expect(only(b, 'pie-duplicate-label')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = pieBlock('pie\n  "Dogs" : 10\n  "Dogs" : 3');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'pie-duplicate-label': 'off',
    };
    expect(only(b, 'pie-duplicate-label', rules)).toEqual([]);
  });
});

describe('pie-zero-value rule', () => {
  function pieBlock(body: string): Block {
    return block(body, 'pie');
  }

  it('returns [] when all slices have positive values', () => {
    const b = pieBlock('pie\n  "Dogs" : 10\n  "Cats" : 0.5');
    expect(only(b, 'pie-zero-value')).toEqual([]);
  });

  it('fires for a zero-valued slice (warn)', () => {
    const b = pieBlock('pie\n  "Dogs" : 10\n  "Cats" : 0');
    const warnings = only(b, 'pie-zero-value');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('"Cats"');
    expect(warnings[0].line).toBe(3);
  });

  it('returns [] when configured off', () => {
    const b = pieBlock('pie\n  "Cats" : 0');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'pie-zero-value': 'off',
    };
    expect(only(b, 'pie-zero-value', rules)).toEqual([]);
  });
});

describe('pie-no-data rule', () => {
  function pieBlock(body: string): Block {
    return block(body, 'pie');
  }

  it('returns [] when the chart has at least one slice', () => {
    const b = pieBlock('pie title Pets\n  "Dogs" : 10');
    expect(only(b, 'pie-no-data')).toEqual([]);
  });

  // mermaid 13 draws a slice for each (pinned in mermaid-behavior.test.ts).
  it.each([
    ['on the header line', 'pie "a" : 1'],
    ['after showData', 'pie showData "a" : 1'],
    ['before a comment', 'pie\n  "a" : 1 %% note'],
    ['with an escaped quote', 'pie\n  "a\\"b" : 1'],
    ['with an escaped single quote', "pie\n  'it\\'s' : 1"],
    ['whose label runs over a line break', 'pie\n  "a\nb" : 1'],
    ['after a stray quote', "pie\n  accDescr {\n  \"a\n  }\n  'b' : 1"],
  ])('counts a slice %s', (_, body) => {
    expect(only(pieBlock(body), 'pie-no-data')).toEqual([]);
  });

  it.each([
    'pie title x "a" : 1',
    'pie\n  title "a" : 1',
    'pie %% "a" : 1',
    'pie showData',
  ])('still fires on text that is no slice: %s', (body) => {
    expect(only(pieBlock(body), 'pie-no-data')).toHaveLength(1);
  });

  it('reads the same rows for the other pie rules', () => {
    const zero = pieBlock('pie "a" : 0\n  "b" : 0 %% note\n  "c\nd" : 0');
    expect(only(zero, 'pie-zero-value').map((w) => w.line)).toEqual([1, 2, 3]);
    expect(only(zero, 'pie-zero-value')[2].message).toContain('"c d"');
    // mermaid keeps both: the labels differ by a blank.
    const near = pieBlock('pie\n  "a" : 1\n  "a " : 2');
    expect(only(near, 'pie-duplicate-label')).toEqual([]);
    const twice = pieBlock('pie "a" : 1\n  "a" : 2 %% note');
    expect(only(twice, 'pie-duplicate-label').map((w) => w.line)).toEqual([2]);
  });

  it('stays linear on unclosed, escaped and long labels', () => {
    const run = (body: string) => only(pieBlock(body), 'pie-no-data');
    for (const body of [
      (n: number) => `pie\n${'"a\\"\n'.repeat(n)}`,
      (n: number) => `pie\n${`"a\n'b\n`.repeat(n)}`,
      (n: number) => `pie\n"${'\\"'.repeat(n * 4)}`,
      (n: number) => `pie\n"${'a\n'.repeat(n * 4)}" : 1`,
      (n: number) => `pie\n"a" :${' '.repeat(n * 8)}x`,
    ]) {
      const growth = timeGrowth(body, run, 2_000);
      expect(growth, String(body)).toBeLessThan(superlinearGrowth());
    }
  });

  it('fires when a pie has no data rows (warn)', () => {
    const b = pieBlock('pie title Empty');
    const warnings = only(b, 'pie-no-data');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
  });

  it('ignores comment-only bodies as still having no data', () => {
    const b = pieBlock('pie\n  %% nothing here yet');
    expect(only(b, 'pie-no-data')).toHaveLength(1);
  });

  it('does not fire when the only slice has a negative value', () => {
    // A negative value parses in Mermaid, so it still counts as a slice.
    const b = pieBlock('pie\n  "Debt" : -5');
    expect(only(b, 'pie-no-data')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = pieBlock('pie title Empty');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'pie-no-data': 'off',
    };
    expect(only(b, 'pie-no-data', rules)).toEqual([]);
  });
});
