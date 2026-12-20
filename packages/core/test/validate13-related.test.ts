// The context mermaid 13 lists with a warning (where a repeated name was
// first declared, the axis a short curve is measured against), reported as a
// finding's `related` locations (#439). The inputs are probed on mermaid
// 13.0.0; a release that lists its context differently fails here.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Diagnostic,
  type Mermaid13Handle,
  lintDocumentSync,
  lintMarkdown,
  preloadMermaid13,
  resolveRules,
  withRelated,
} from '../index.js';
import type { MermaidLike } from '../src/mermaid-types.js';
import { validateWithMermaid13 } from '../src/validate13.js';
import { makeMermaid13Project } from './helpers/mermaid-project.js';

let handle: Mermaid13Handle;
beforeAll(async () => {
  handle = await preloadMermaid13({
    from: 'project',
    baseDir: await makeMermaid13Project(),
  });
}, 60_000);

const RULES = resolveRules({
  rules: { 'no-experimental': 'off', 'require-acc-title': 'off' },
});

/** The mermaid warnings of `text`, with their related locations. */
async function found(
  path: string,
  text: string,
  rules: Record<string, string> = {},
): Promise<Diagnostic[]> {
  const resolved = resolveRules({
    rules: {
      'no-experimental': 'off',
      'require-acc-title': 'off',
      ...rules,
    },
  });
  return (await lintMarkdown(path, text, {}, resolved)).filter((d) =>
    d.ruleId.startsWith('mermaid/'),
  );
}

/** What the sync path reports for the same text. */
function foundSync(path: string, text: string): Diagnostic[] {
  const result = lintDocumentSync(path, text, handle, {}, RULES);
  return [
    ...result.blocks.flatMap((b) => b.diagnostics),
    ...result.document,
  ].filter((d) => d.ruleId.startsWith('mermaid/'));
}

const at = (d: Diagnostic) => ({
  line: d.line,
  related: d.related?.map((r) => [r.line, r.column, r.message]),
});

const VENN = 'venn-beta\n  set A\n  set B\n  union A,B\n  union A,B\n  set A\n';

describe('a code that lists its occurrences', () => {
  it('pairs each occurrence with its own context when the counts match', async () => {
    expect((await found('a.mmd', VENN)).map(at)).toEqual([
      {
        line: 5,
        related: [[4, 3, 'First declared here: `union A,B`.']],
      },
      { line: 6, related: [[2, 3, 'First declared here: `set A`.']] },
    ]);
  });

  it('pairs them whichever repeat comes first', async () => {
    // `set B` repeats first, so its first declaration comes first in the
    // context, though it is later in the text than `set A`'s.
    expect(
      (
        await found('a.mmd', 'venn-beta\n  set A\n  set B\n  set B\n  set A\n')
      ).map(at),
    ).toEqual([
      { line: 4, related: [[3, 3, 'First declared here: `set B`.']] },
      { line: 5, related: [[2, 3, 'First declared here: `set A`.']] },
    ]);
  });

  it('pairs a requirement repeated out of order with its earlier definition', async () => {
    const body =
      'requirementDiagram\n  requirement a {\n    id: 1\n  }\n  requirement b {\n    id: 2\n  }\n  requirement b {\n    id: 3\n  }\n  requirement a {\n    id: 4\n  }\n';
    // requirement-duplicate-name, on by default, reports these lines too.
    const rules = { 'requirement-duplicate-name': 'off' };
    expect((await found('a.mmd', body, rules)).map(at)).toEqual([
      { line: 8, related: [[5, 3, 'Earlier definition of "b".']] },
      { line: 11, related: [[2, 3, 'Earlier definition of "a".']] },
    ]);
  });

  it('puts all the context on the first finding when the counts differ', async () => {
    // Three copies of `set A`: two findings, one first declaration.
    expect(
      (await found('a.mmd', 'venn-beta\n  set A\n  set A\n  set A\n')).map(at),
    ).toEqual([
      { line: 3, related: [[2, 3, 'First declared here: `set A`.']] },
      { line: 4, related: undefined },
    ]);
  });

  it('carries no related locations where mermaid lists no context', async () => {
    expect(
      (await found('a.mmd', 'sankey-beta\n\nA,B,abc\nB,C,10\nC,D,xyz\n')).map(
        at,
      ),
    ).toEqual([
      { line: 3, related: undefined },
      { line: 5, related: undefined },
    ]);
  });
});

describe('a code that does not list its occurrences', () => {
  it('takes every entry that is not a restatement as context, wherever it is', async () => {
    // RADAR_EMPTY_RANGE warns at `max 2`; the `min 2` below it is context.
    expect(
      (
        await found(
          'a.mmd',
          'radar-beta\n  axis A, B, C\n  curve one{1, 2, 3}\n  max 2\n  min 2\n',
        )
      ).map(at),
    ).toEqual([
      {
        line: 4,
        related: [
          [5, 3, 'The `min` option.'],
          [3, 9, 'The curve `one`, drawn at the centre.'],
        ],
      },
    ]);
  });

  it('reports where a repeated commit id was first used', async () => {
    const body =
      'gitGraph\n  commit id: "a"\n  commit id: "b"\n  commit id: "a"\n';
    expect(
      (
        await found('a.mmd', body, { 'gitgraph-duplicate-commit-id': 'off' })
      ).map(at),
    ).toEqual([{ line: 4, related: [[2, 14, '`a` is first used here.']] }]);
  });
});

describe('an occurrence that is not reported', () => {
  it('takes its context with it when its own rule reports the line', async () => {
    // gitgraph-duplicate-commit-id reports line 4, so the warning there,
    // and the first use paired with it, are dropped.
    const body =
      'gitGraph\n  commit id: "a"\n  commit id: "b"\n  commit id: "a"\n';
    expect((await found('a.mmd', body)).map(at)).toEqual([]);
    expect(
      (
        await found('a.mmd', body, { 'gitgraph-duplicate-commit-id': 'off' })
      ).map(at),
    ).toEqual([{ line: 4, related: [[2, 14, '`a` is first used here.']] }]);
  });

  it('takes its context with it when a directive suppresses it', async () => {
    const body =
      'venn-beta\n  set A\n  set B\n  union A,B\n  union A,B\n  %% mermaid-lint-disable-next-line mermaid/VENN_DUPLICATE: on purpose\n  set A\n';
    expect((await found('a.mmd', body)).map(at)).toEqual([
      { line: 5, related: [[4, 3, 'First declared here: `union A,B`.']] },
    ]);
  });
});

describe('the line mapping', () => {
  it('maps a fenced block’s related lines into the document', async () => {
    const md = `# Venn\n\nSome text.\n\n\`\`\`mermaid\n${VENN}\`\`\`\n`;
    expect((await found('a.md', md)).map(at)).toEqual([
      { line: 10, related: [[9, 3, 'First declared here: `union A,B`.']] },
      { line: 11, related: [[7, 3, 'First declared here: `set A`.']] },
    ]);
  });

  it('keeps an indented fence’s columns, as the finding’s', async () => {
    const md =
      '# T\n\n- item\n\n  ```mermaid\n  venn-beta\n    set A\n    set B\n    set A\n  ```\n';
    expect((await found('a.md', md)).map(at)).toEqual([
      { line: 9, related: [[7, 5, 'First declared here: `set A`.']] },
    ]);
  });

  it('places an embedded diagram’s context in the host', async () => {
    const body =
      'flowchart LR\n  A --> v\n  mermaid v {\n    venn-beta\n      set A\n      set B\n      set A\n  }\n';
    expect((await found('a.mmd', body)).map(at)).toEqual([
      { line: 7, related: [[5, 7, 'First declared here: `set A`.']] },
    ]);
  });

  it('reports the same on the sync path, in a .mmd file and a fence', async () => {
    const md = `# Venn\n\n\`\`\`mermaid\n${VENN}\`\`\`\n`;
    expect(foundSync('a.mmd', VENN)).toEqual(await found('a.mmd', VENN));
    expect(foundSync('a.md', md)).toEqual(await found('a.md', md));
    expect(foundSync('a.md', md).map(at)).toEqual([
      { line: 8, related: [[7, 3, 'First declared here: `union A,B`.']] },
      { line: 9, related: [[5, 3, 'First declared here: `set A`.']] },
    ]);
  });
});

describe('related entries from a stub mermaid', () => {
  /** A mermaid whose `parse` returns `warnings` for any text. */
  const stub = (warnings: unknown[]): MermaidLike => ({
    parse: async () => ({ warnings }),
  });
  // Offsets into this text: line 1 at 0, line 2 at 6, line 3 at 12, line 4
  // at 18.
  const text = 'xxxxx\nxxxxx\nxxxxx\nxxxxx\n';
  const range = (start: number) => ({ start, end: start + 2 });

  it('leaves out an entry at the finding’s own line and column', async () => {
    // Same start as the warning but another end: not a restatement, and it
    // says nothing the finding does not.
    const verdict = await validateWithMermaid13(
      stub([
        {
          code: 'ANY_CODE',
          message: 'm',
          range: range(6),
          related: [
            { message: 'here', range: { start: 6, end: 7 } },
            { message: 'there', range: range(0) },
          ],
        },
      ]),
      text,
    );
    expect(verdict).toEqual({
      ok: true,
      warnings: [
        {
          code: 'ANY_CODE',
          message: 'm',
          line: 2,
          col: 1,
          related: [{ line: 1, col: 1, message: 'There.' }],
        },
      ],
    });
  });

  it('makes each entry one sentence on one line', async () => {
    const verdict = await validateWithMermaid13(
      stub([
        {
          code: 'ANY_CODE',
          message: 'm',
          range: range(12),
          related: [{ message: 'the first\nof two', range: range(0) }],
        },
      ]),
      text,
    );
    expect(verdict).toMatchObject({
      warnings: [{ related: [{ message: 'The first of two.' }] }],
    });
  });

  it('pairs in order for a listed code and keeps an entry after the occurrences as context', async () => {
    const verdict = await validateWithMermaid13(
      stub([
        {
          code: 'VENN_DUPLICATE',
          message: 'm',
          range: range(12),
          related: [
            { message: 'again', range: range(18) },
            { message: 'first of line 3', range: range(0) },
            // After the context began, so context too, though it is later in
            // the text than the warning.
            { message: 'first of line 4', range: range(6) },
          ],
        },
      ]),
      text,
    );
    expect(verdict).toMatchObject({
      warnings: [
        { line: 3, related: [{ line: 1, message: 'First of line 3.' }] },
        { line: 4, related: [{ line: 2, message: 'First of line 4.' }] },
      ],
    });
  });
});

describe('withRelated', () => {
  it('appends each related location as (line N: message)', () => {
    expect(
      withRelated('Repeated.', [
        { line: 2, column: 3, message: 'First here.' },
        { line: 5, column: 1, message: 'And here.' },
      ]),
    ).toBe('Repeated. (line 2: First here.) (line 5: And here.)');
  });

  it('leaves a message with none alone', () => {
    expect(withRelated('Repeated.', undefined)).toBe('Repeated.');
  });
});
