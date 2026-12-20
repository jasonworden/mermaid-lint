import { describe, expect, it } from 'vitest';
import { block } from './helpers.js';
import { only } from './helpers.js';

describe('quadrant-duplicate-point rule', () => {
  function quadrantBlock(body: string): Block {
    return block(body, 'quadrantChart');
  }

  it('returns [] when point labels are unique', () => {
    const b = quadrantBlock('quadrantChart\n  A: [0.3, 0.6]\n  B: [0.5, 0.2]');
    expect(only(b, 'quadrant-duplicate-point')).toEqual([]);
  });

  it('flags a duplicate point label, keyed by label not coordinates', () => {
    const b = quadrantBlock(
      'quadrantChart\n  Campaign A: [0.3, 0.6]\n  Campaign A: [0.5, 0.2]',
    );
    const warnings = only(b, 'quadrant-duplicate-point');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Campaign A`');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });

  it('ignores the `:::class` suffix when comparing labels', () => {
    const b = quadrantBlock(
      'quadrantChart\n  A:::good: [0.3, 0.6]\n  A: [0.5, 0.2]',
    );
    expect(only(b, 'quadrant-duplicate-point')).toHaveLength(1);
  });

  it('does not treat axis or quadrant lines as points', () => {
    const b = quadrantBlock(
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  quadrant-1 Expand\n  A: [0.3, 0.6]',
    );
    expect(only(b, 'quadrant-duplicate-point')).toEqual([]);
  });
});

describe('quadrant-no-points rule', () => {
  function quadrantBlock(body: string): Block {
    return block(body, 'quadrantChart');
  }

  it('returns [] when the chart has at least one point', () => {
    const b = quadrantBlock('quadrantChart\n  A: [0.3, 0.6]');
    expect(only(b, 'quadrant-no-points')).toEqual([]);
  });

  it('flags a quadrantChart with labels but no data points', () => {
    const b = quadrantBlock(
      'quadrantChart\n  title Reach\n  x-axis Low --> High\n  quadrant-1 Expand',
    );
    const warnings = only(b, 'quadrant-no-points');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
  });
});

describe('quadrant-missing-x-axis rule', () => {
  function quadrantBlock(body: string): Block {
    return block(body, 'quadrantChart');
  }

  it('returns [] when the chart has an x-axis', () => {
    const b = quadrantBlock(
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]',
    );
    expect(only(b, 'quadrant-missing-x-axis')).toEqual([]);
  });

  it('flags a chart with points and no x-axis', () => {
    const b = quadrantBlock(
      'quadrantChart\n  y-axis Low --> High\n  A: [0.3, 0.6]',
    );
    const warnings = only(b, 'quadrant-missing-x-axis');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
  });

  it('does not fire on a chart with no points', () => {
    const b = quadrantBlock('quadrantChart\n  title Reach');
    expect(only(b, 'quadrant-missing-x-axis')).toEqual([]);
  });
});

describe('quadrant-missing-y-axis rule', () => {
  function quadrantBlock(body: string): Block {
    return block(body, 'quadrantChart');
  }

  it('returns [] when the chart has a y-axis', () => {
    const b = quadrantBlock(
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]',
    );
    expect(only(b, 'quadrant-missing-y-axis')).toEqual([]);
  });

  it('flags a chart with points and no y-axis', () => {
    const b = quadrantBlock(
      'quadrantChart\n  x-axis Low --> High\n  A: [0.3, 0.6]',
    );
    const warnings = only(b, 'quadrant-missing-y-axis');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
  });

  it('does not fire on a chart with no points', () => {
    const b = quadrantBlock('quadrantChart\n  title Reach');
    expect(only(b, 'quadrant-missing-y-axis')).toEqual([]);
  });
});

describe('quadrant-duplicate-quadrant rule', () => {
  function quadrantBlock(body: string): Block {
    return block(body, 'quadrantChart');
  }

  it('returns [] when each quadrant region is labeled once', () => {
    const b = quadrantBlock(
      'quadrantChart\n  quadrant-1 First\n  quadrant-2 Second\n  A: [0.3, 0.6]',
    );
    expect(only(b, 'quadrant-duplicate-quadrant')).toEqual([]);
  });

  it('flags the same quadrant region labeled twice', () => {
    const b = quadrantBlock(
      'quadrantChart\n  quadrant-1 First\n  quadrant-1 Second\n  A: [0.3, 0.6]',
    );
    const warnings = only(b, 'quadrant-duplicate-quadrant');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('quadrant-1');
    expect(warnings[0].message).toContain('line 2');
    expect(warnings[0].line).toBe(3);
  });
});

describe('quadrant-color-without-hash rule', () => {
  const rule = 'quadrant-color-without-hash';
  const find = (body: string, major = 12) =>
    only(block(body, 'quadrantChart'), rule, undefined, major);
  const base = 'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High';

  it('reports a colour without # on mermaid 12 (warn)', () => {
    const w = find(`${base}\n  A: [0.3, 0.5] radius: 10, color: f00`);
    expect(w.map((x) => [x.line, x.severity])).toEqual([[4, 'warn']]);
    expect(w[0].message).toBe(
      '`color: f00` has no `#`: mermaid 12 writes it into the SVG as is, which is not a colour, so the point is drawn black. Write `color: #f00`.',
    );
    expect(
      find(`${base}\n  classDef hot stroke-color: 00ff00`)[0].message,
    ).toContain('so the stroke is not drawn. Write `stroke-color: #00ff00`.');
  });

  it('stays quiet on mermaid 13, which draws the colour', () => {
    expect(find(`${base}\n  A: [0.3, 0.5] color: f00`, 13)).toEqual([]);
  });

  it('leaves #-colours, names, comments, labels and other lines alone', () => {
    for (const line of [
      'A: [0.3, 0.5] color: #f00',
      'A: [0.3, 0.5] color: red',
      '%% A: [0.3, 0.5] color: f00',
      'title color: f00',
      'quadrant-1 color: f00',
      'A: [0.3, 0.5]',
    ]) {
      expect(find(`${base}\n  ${line}`), line).toEqual([]);
    }
  });

  it('reads CRLF and frontmatter', () => {
    const body = `${base}\n  A: [0.3, 0.5] color: f00`;
    expect(find(body.replaceAll('\n', '\r\n'))).toHaveLength(1);
    expect(find(`---\ntitle: x\n---\n${body}`).map((x) => x.line)).toEqual([7]);
  });
});
