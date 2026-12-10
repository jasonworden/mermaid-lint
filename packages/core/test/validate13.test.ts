// SPIKE (#229): pins what the mermaid 13 backend reports, so a beta bump that
// changes the error shape fails here rather than in the probe's numbers.
import { describe, expect, it } from 'vitest';
import { validateWithMermaid13 } from '../src/validate13.js';

describe('validateWithMermaid13', () => {
  it('accepts a valid diagram and names its type', async () => {
    const result = await validateWithMermaid13('flowchart TD\n  A --> B\n');
    expect(result).toEqual({
      ok: true,
      diagramType: 'flowchart-v2',
      warnings: [],
    });
  });

  it('locates an unclosed bracket at its opener', async () => {
    const result = await validateWithMermaid13(
      'flowchart TD\n  A[open --> B\n',
    );
    if (result.ok) throw new Error('expected a rejection');
    expect(result.error).toMatchObject({
      code: 'SYNTAX',
      line: 2,
      col: 4,
      length: 1,
    });
    expect(result.error.message).toMatch(/^Unclosed node label/);
    // The code frame stays in `raw`, out of the one-line message.
    expect(result.error.message).not.toContain('\n');
    expect(result.error.raw).toContain('2 |   A[open --> B');
    expect(result.error.diagnostics[0]).toMatchObject({
      severity: 'error',
      code: 'UNCLOSED',
      line: 2,
      col: 4,
      endLine: 2,
      endCol: 5,
      related: [{ line: 3, col: 1 }],
    });
  });

  it('reports lines in the source as written, past front matter and comments', async () => {
    const result = await validateWithMermaid13(
      '---\ntitle: x\n---\n%% a comment\nsequenceDiagram\n  A->>B hi\n',
    );
    if (result.ok) throw new Error('expected a rejection');
    expect(result.error.line).toBe(6);
    expect(result.error.col).toBe(11);
  });

  it('reports every error it recovered past, not only the first', async () => {
    const result = await validateWithMermaid13(
      'sequenceDiagram\n  A->>B hi\n  A-x\n',
    );
    if (result.ok) throw new Error('expected a rejection');
    expect(result.error.diagnostics.map((d) => d.line)).toEqual([2, 3]);
  });

  it('gives an unsupported diagram type a code and no position', async () => {
    const result = await validateWithMermaid13('zenuml\n  A.b()\n');
    if (result.ok) throw new Error('expected a rejection');
    expect(result.error.code).toBe('UNSUPPORTED_DIAGRAM');
    expect(result.error.line).toBeUndefined();
    expect(result.error.col).toBeUndefined();
    expect(result.error.diagnostics).toEqual([]);
  });

  it('passes on the warnings mermaid attaches to an accepted diagram', async () => {
    const result = await validateWithMermaid13(
      'gitGraph\n  commit id: "a"\n  commit id: "a"\n',
    );
    if (!result.ok) throw new Error('expected a valid diagram');
    expect(result.warnings.map((w) => w.code)).toEqual(['GIT_DUPLICATE_ID']);
  });
});
