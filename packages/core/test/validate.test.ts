import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Block } from '../src/extract.js';
import { MermaidSourceError, preloadMermaid } from '../src/mermaid-source.js';
import { RULE_DEFAULTS } from '../src/rules.js';
import { checkSemantics } from '../src/semantic/index.js';
import { detectDiagramType } from '../src/type-detect.js';
// The entry points every caller uses, on the bundled mermaid. What mermaid
// itself reports (messages, positions, warnings) is in validate-*.test.ts.
import {
  validateBlock,
  validateBlockSync,
  validateWithMermaidJS,
} from '../src/validate.js';

function makeBlock(body: string): Block {
  return {
    path: 'test.md',
    line: 1,
    col: 1,
    body,
    type: detectDiagramType(body),
  };
}

describe('validateBlock', () => {
  it('accepts a valid flowchart', async () => {
    const result = await validateBlock(makeBlock('flowchart LR\n  A --> B'));
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('accepts a valid sequenceDiagram', async () => {
    const result = await validateBlock(
      makeBlock('sequenceDiagram\n  Alice->>Bob: Hello'),
    );
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('rejects an empty block', async () => {
    const result = await validateBlock(makeBlock(''));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('empty');
    expect(result.warnings).toEqual([]);
  });

  it('rejects the unclosed fence sentinel', async () => {
    const result = await validateBlock(makeBlock('__UNCLOSED_FENCE__'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('unclosed');
    expect(result.warnings).toEqual([]);
  });

  it('names the fence, not mermaid, when an unclosed fence hides diagrams', async () => {
    const one = await validateBlock({
      ...makeBlock('__UNCLOSED_FENCE__'),
      hiddenFences: 1,
    });
    const three = await validateBlock({
      ...makeBlock('__UNCLOSED_FENCE__'),
      hiddenFences: 3,
    });
    expect(one.ok).toBe(false);
    if (one.ok || three.ok) return;
    expect(one.error.structural).toBe(true);
    expect(one.error.message).toBe(
      'this code fence is not closed before the `mermaid` fence below it, so that diagram is part of it: it does not render and is not checked',
    );
    expect(three.error.message).toBe(
      'this code fence is not closed before the 3 `mermaid` fences below it, so those diagrams are part of it: they do not render and are not checked',
    );
  });

  it('rejects invalid mermaid syntax', async () => {
    const result = await validateBlock(
      makeBlock('flowchart LR\n  A -->|broken label B'),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
    expect(result.warnings).toEqual([]);
  });

  it('reports the malformed pie row without suggesting that the chart is empty', async () => {
    const result = await validateBlock(makeBlock('pie\n  "Quotes" 30'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.line).toBe(2);
    expect(result.warnings.map((w) => w.rule)).not.toContain('pie-no-data');
  });

  // Each body has the thing its rule says is missing, on a line mermaid
  // rejects, so the advice to add one would be wrong.
  it.each([
    ['radar-no-curves', 'radar-beta\n  axis a, b\n  curve c{1 2'],
    ['wardley-no-components', 'wardley-beta\n  component X 0.5, 0.3]'],
    ['treemap-no-leaves', 'treemap-beta\n"a" 1'],
    ['packet-no-fields', 'packet\n  0-7 "x"'],
    ['quadrant-no-points', 'quadrantChart\n  A: 0.1, 0.2]'],
    ['gitgraph-no-commits', 'gitGraph\n  commits'],
    ['journey-no-tasks', 'journey\n  section S\n  Tea 5 Me'],
    ['journey-empty-section', 'journey\n  section S\n  Tea 5 Me'],
    ['gantt-empty-section', 'gantt\n  section S\n  A 2024'],
    [
      'architecture-no-edges',
      'architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n  a:R - L:b',
    ],
    // An embedded diagram's finding goes too, whatever the host's type.
    [
      'pie-no-data',
      'flowchart LR\n  A --> p\n  mermaid p {\n    pie\n      "Quotes" 30\n  }',
    ],
    [
      'pie-no-data',
      'stateDiagram-v2\n  [*] --> p\n  mermaid p {\n    pie\n      "Quotes" 30\n  }',
    ],
  ])('leaves %s out when mermaid rejects the diagram', async (rule, body) => {
    const block = makeBlock(body);
    expect(checkSemantics(block).map((w) => w.rule)).toContain(rule);
    const handle = await preloadMermaid({ from: 'bundled' });
    for (const result of [
      await validateBlock(block),
      validateBlockSync(block, RULE_DEFAULTS, undefined, handle),
    ]) {
      expect(result.ok).toBe(false);
      expect(result.warnings.map((w) => w.rule)).not.toContain(rule);
    }
  });

  it('keeps the other findings of a rejected diagram', async () => {
    const result = await validateBlock(makeBlock('pie\n  "a" : 0\n  "b" 2'));
    expect(result.ok).toBe(false);
    expect(result.warnings.map((w) => w.rule)).toContain('pie-zero-value');
  });

  it('still reports an empty pie that parses', async () => {
    const result = await validateBlock(makeBlock('pie title Empty'));
    expect(result.ok).toBe(true);
    expect(result.warnings.map((w) => w.rule)).toContain('pie-no-data');
  });

  it('returns semantic findings on a valid diagram with conflicting node labels', async () => {
    const result = await validateBlock(
      makeBlock('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C'),
    );
    // A semantic error does not flip parse validity — the diagram still renders.
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].rule).toBe('duplicate-ids');
    expect(result.warnings[0].severity).toBe('error');
  });
});

describe('validateWithMermaidJS', () => {
  it('accepts a valid flowchart', async () => {
    const result = await validateWithMermaidJS('flowchart LR\n  A --> B');
    expect(result.ok).toBe(true);
  });

  it('rejects invalid syntax', async () => {
    const result = await validateWithMermaidJS(
      'flowchart LR\n  A -->|broken label B',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBeTruthy();
  });
});

// `message` is now the translated text and cites no line at all; mermaid's own
// wording moves to `raw`, which is what carries the citations and therefore
// what `mapParserMessageLines` acts on. See `ValidationError`.

describe('caller-supplied mermaid source', () => {
  const project = (baseDir: string) => ({ from: 'project', baseDir }) as const;

  it('leaves structural checks to run without loading mermaid', async () => {
    const missing = project(join(tmpdir(), 'mermaid-lint-no-such-project'));
    const result = await validateBlock(makeBlock('   '), undefined, undefined, {
      mermaid: missing,
    });
    expect(result.ok).toBe(false);
  });

  it('propagates a MermaidSourceError', async () => {
    const missing = project(join(tmpdir(), 'mermaid-lint-no-such-project'));
    await expect(
      validateBlock(makeBlock('graph TD\n  A-->B'), undefined, undefined, {
        mermaid: missing,
      }),
    ).rejects.toBeInstanceOf(MermaidSourceError);
  });
});
