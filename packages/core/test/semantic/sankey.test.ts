import { describe, expect, it } from 'vitest';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS } from '../../src/rules.js';
import { block, only } from './helpers.js';

describe('experimental diagram-specific rules', () => {
  it('flags only a zero value: mermaid warns about the rest itself', () => {
    // mermaid 13 reports a negative or blank value as `SANKEY_INVALID_VALUE`
    // and draws every spelling of zero here silently (probed on 13.0.0).
    const zeros = ['0', '-0', '+0', '00', '0.0', '0e0', '.0', '"0"', ' 0 '];
    const b = block(
      [
        'sankey-beta',
        '  A,B,-1',
        '  B,C,   ',
        ...zeros.map((z, i) => `  N${i},M${i},${z}`),
      ].join('\n'),
      'sankey-beta',
    );
    const warnings = only(b, 'sankey-non-positive-value');
    expect(warnings.map((w) => w.line)).toEqual(zeros.map((_, i) => i + 4));
    expect(warnings[0].message).toContain('non-positive value (0)');
  });

  it('does not flag sankey-beta with positive link values', () => {
    const b = block('sankey-beta\n  A,B,1\n  B,C,2', 'sankey-beta');
    expect(only(b, 'sankey-non-positive-value')).toEqual([]);
  });
});

describe('sankey-beta rules', () => {
  function sankeyBlock(body: string): Block {
    return block(body, 'sankey-beta');
  }

  it('keeps a valid sankey diagram clean', () => {
    const b = sankeyBlock('sankey-beta\n  Source,Target,10\n  Target,Sink,5');
    expect(only(b, 'sankey-duplicate-link')).toEqual([]);
  });

  it('flags repeated source/target rows after trimming endpoint whitespace', () => {
    const b = sankeyBlock(
      'sankey-beta\n  Source , Target,10\n  Source,Target ,5',
    );
    const warnings = only(b, 'sankey-duplicate-link');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('Source');
    expect(warnings[0].message).toContain('Target');
    expect(warnings[0].line).toBe(3);
  });

  it('flags repeated source/target rows even when the values differ', () => {
    const b = sankeyBlock(
      'sankey-beta\n  Source,Target,10\n  Source,Target,999',
    );
    const warnings = only(b, 'sankey-duplicate-link');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('Source');
    expect(warnings[0].message).toContain('Target');
    expect(warnings[0].line).toBe(3);
  });

  it('respects suppression directives and rule-off configuration', () => {
    const suppressed = sankeyBlock(
      'sankey-beta\n  %% mermaid-lint-disable-diagram sankey-duplicate-link: legacy suppression test\n  A,B,1\n  A,B,2',
    );
    expect(only(suppressed, 'sankey-duplicate-link')).toEqual([]);

    const b = sankeyBlock('sankey-beta\n  A,B,1\n  A,B,2');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'sankey-duplicate-link': 'off',
    };
    expect(only(b, 'sankey-duplicate-link', rules)).toEqual([]);
  });
});

describe('sankey-empty-node rule', () => {
  const find = (rows: string) =>
    only(block(`sankey-beta\n${rows}`, 'sankey-beta'), 'sankey-empty-node');

  it('reports a source or target of blanks (warn)', () => {
    const w = find('Grid, ,104\n ,Heat,3\nGrid," ",1');
    expect(w.map((x) => [x.line, x.severity])).toEqual([
      [2, 'warn'],
      [3, 'warn'],
      [4, 'warn'],
    ]);
    expect(w[0].message).toBe(
      'this sankey link has no target: the field holds only blanks, so mermaid draws a node with no name. Name the target.',
    );
    expect(w[1].message).toContain('has no source');
  });

  it('leaves named nodes, a blank value and an empty field alone', () => {
    // mermaid rejects an empty field, and warns about a blank value.
    expect(find('Grid,Heat,104\nGrid, Heat , \nGrid,,3\n%% a, ,1')).toEqual([]);
  });
});
