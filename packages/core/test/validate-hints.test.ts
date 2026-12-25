import { describe, expect, it } from 'vitest';
import { noteParts } from '../src/suggest.js';
import { validateWithMermaidJS } from '../src/validate.js';

// What `hints.ts` adds to mermaid 13's errors from the diagram's
// own text: the type a mistyped keyword was meant to be, a corrected line for
// a few common mistakes, and where a missing `end` belongs. Each has a case
// that fires and a near miss that must not.

async function errorOf(body: string) {
  const result = await validateWithMermaidJS(body);
  expect(result.ok, body).toBe(false);
  if (result.ok) throw new Error('expected a syntax error');
  return result.error;
}

/** The body with the error's line replaced by its suggestion. */
function repaired(body: string, line: number, suggestion: string): string {
  const lines = body.split('\n');
  lines[line - 1] = suggestion;
  return lines.join('\n');
}

describe('a mistyped diagram type', () => {
  it('names the type it was probably meant to be, on the keyword', async () => {
    const error = await errorOf('flowchrat LR\n  A --> B');
    expect(error).toEqual({
      message: 'unknown diagram type `flowchrat`; did you mean `flowchart`?',
      suggestion: 'flowchart LR',
      line: 1,
      col: 1,
      code: 'UNSUPPORTED_DIAGRAM',
    });
  });

  it('finds the keyword below comments and keeps its indentation', async () => {
    const error = await errorOf('%% note\n  sequenceDiagarm\n  A->>B: hi');
    expect(error.line).toBe(2);
    expect(error.col).toBe(3);
    expect(error.suggestion).toBe('  sequenceDiagram');
  });

  it('declines to guess when nothing is close', async () => {
    const error = await errorOf('notADiagram\n  a\n  b');
    expect(error.message).toBe('unknown diagram type `notADiagram`');
    expect(error.suggestion).toBeUndefined();
  });

  it('never echoes the diagram into the message', async () => {
    const error = await errorOf('notADiagram\n  Parse error on line 9: x');
    expect(error.message).not.toContain('Parse error');
  });

  it("keeps mermaid's message when there is no header at all", async () => {
    const error = await errorOf('\n');
    expect(error.message).toMatch(/^No diagram type detected/);
    expect(error.line).toBeUndefined();
  });
});

describe('corrected lines', () => {
  const CASES: ReadonlyArray<
    readonly [name: string, body: string, suggestion: string]
  > = [
    ['a lowercase direction', 'flowchart lr\n  A --> B', 'flowchart LR'],
    ['a lowercase direction before `;`', 'graph td;\n  A --> B', 'graph TD;'],
    [
      'a Note over two actors with no colon',
      'sequenceDiagram\n  A->>B: hi\n  Note over A,B hello there',
      '  Note over A,B: hello there',
    ],
    [
      'a Note beside an actor with no colon',
      'sequenceDiagram\n  A->>B: hi\n  Note right of A hello',
      '  Note right of A: hello',
    ],
    [
      'a space in a node id',
      'flowchart LR\n  Start Here --> B',
      '  StartHere[Start Here] --> B',
    ],
    [
      'a space in a node id in another script',
      'flowchart LR\n  开始 这里 --> B',
      '  开始这里[开始 这里] --> B',
    ],
    [
      'a space in a node id that mixes scripts',
      'flowchart LR\n  A世界 B世界 --> C',
      '  A世界B世界[A世界 B世界] --> C',
    ],
    [
      'a label closed with the wrong delimiter',
      'flowchart LR\n  A[text) --> B',
      '  A[text] --> B',
    ],
    ['a label never closed', 'flowchart LR\n  A[text --> B', '  A[text] --> B'],
    [
      'a round label never closed',
      'flowchart LR\n  A(text --> B',
      '  A(text) --> B',
    ],
    [
      'an unquoted paren in a label',
      'flowchart LR\n  A[call f(x)] --> B',
      '  A["call f(x)"] --> B',
    ],
    ['`end` as a node id', 'flowchart LR\n  A --> end', '  A --> End'],
  ];

  it.each(CASES)('suggests the line for %s', async (_name, body, want) => {
    const error = await errorOf(body);
    expect(error.suggestion).toBe(want);
    // `--fix` does not write these, so they are not marked fixable.
    expect(error.fixable).toBeUndefined();
  });

  it.each(CASES)('whose suggestion mermaid accepts: %s', async (_n, body) => {
    const error = await errorOf(body);
    const fixed = repaired(body, error.line ?? 0, error.suggestion ?? '');
    expect(await validateWithMermaidJS(fixed)).toEqual({ ok: true });
  });

  it("keeps the fixer's line where `--fix` rewrites it", async () => {
    const error = await errorOf('sequenceDiagram\n  A->>B hello');
    expect(error.suggestion).toBe('  A->>B: hello');
    expect(error.fixable).toBe(true);
  });

  const NEAR_MISSES: ReadonlyArray<readonly [name: string, body: string]> = [
    ['a direction that is no direction', 'flowchart ZZ\n  A --> B'],
    ['three bare words before a link', 'flowchart LR\n  A B C --> D'],
    ['an `end` with no block to close', 'flowchart LR\n  end --> A'],
    [
      'a participant named Notebook',
      'sequenceDiagram\n  participant Notebook\n  Notebook->>B hello there @',
    ],
    ['an unclosed class body', 'classDiagram\n  class A {\n    +int x'],
    [
      'a Note over three actors, which no colon repairs',
      'sequenceDiagram\n  Note over A,B,C hello',
    ],
    ['a pie row with no colon', 'pie\n  "A" 40'],
  ];

  it.each(NEAR_MISSES)('suggests nothing for %s', async (_name, body) => {
    const error = await errorOf(body);
    if (error.fixable) return;
    expect(error.suggestion).toBeUndefined();
  });

  it('never suggests the line as written', async () => {
    for (const [, body] of [...CASES, ...NEAR_MISSES]) {
      const error = await errorOf(body);
      if (error.suggestion === undefined) continue;
      expect(error.suggestion).not.toBe(
        body.split('\n')[(error.line ?? 1) - 1],
      );
    }
  });
});

describe('where a missing `end` belongs', () => {
  const PLACED: ReadonlyArray<
    readonly [name: string, body: string, where: string]
  > = [
    [
      'a subgraph, before the statement a dedent places it at',
      'flowchart TD\n  subgraph S\n    A --> B\n  C --> D',
      'before `C --> D`',
    ],
    [
      'a loop',
      'sequenceDiagram\n  loop daily\n    A->>B: hi\n  A->>B: bye',
      'before `A->>B: bye`',
    ],
    [
      'an alt, not closed at its own else',
      'sequenceDiagram\n  alt ok\n    A->>B: hi\n  else no\n    A->>B: bye',
      'at the end of the diagram',
    ],
  ];

  it.each(PLACED)('says so for %s', async (_name, body, where) => {
    const error = await errorOf(body);
    expect(error.message).toMatch(
      /Add `end` to close it\. It probably belongs /,
    );
    expect(error.message.endsWith(`It probably belongs ${where}.`)).toBe(true);
    // The position stays mermaid's: the block's opener.
    expect(error.line).toBe(2);
  });

  const UNPLACED: ReadonlyArray<readonly [name: string, body: string]> = [
    [
      'a flat block, whose statements are not indented',
      'flowchart TD\nsubgraph S\nA --> B\nC --> D',
    ],
    ['a block with no statements', 'flowchart TD\n  A --> B\n  subgraph S'],
    [
      'a box, whose message already names the line',
      'sequenceDiagram\n  box Group\n    participant A\n  A->>A: x',
    ],
    [
      'mixed tabs and spaces',
      'flowchart TD\n  subgraph S\n\t\tA --> B\n  C --> D',
    ],
  ];

  it.each(UNPLACED)('says nothing for %s', async (_name, body) => {
    const error = await errorOf(body);
    expect(error.message).not.toContain('It probably belongs');
  });
});

describe("mermaid's code and range on a syntax error", () => {
  it('carries the code of the defect', async () => {
    const codes = async (body: string) => (await errorOf(body)).code;
    expect(await codes('flowchart LR\n  A[text --> B')).toBe('UNCLOSED');
    expect(await codes('flowchart lr\n  A --> B')).toBe('UNKNOWN_DIRECTION');
    expect(await codes('flowchart LR\n  A --> end')).toBe('UNEXPECTED');
    expect(await codes('flowchart TD\n  subgraph S\n    A --> B')).toBe(
      'UNCLOSED_SUBGRAPH',
    );
    expect(await codes('flowchrat LR\n  A --> B')).toBe('UNSUPPORTED_DIAGRAM');
  });

  it('ends the range just past the offending text', async () => {
    // `Here`, columns 9 to 12.
    const error = await errorOf('flowchart LR\n  Start Here --> B');
    expect(error).toMatchObject({ line: 2, col: 9, endLine: 2, endCol: 13 });
  });

  it('gives no end where mermaid names an empty range', async () => {
    // Input ran out: there is no text to underline.
    const error = await errorOf(
      'sequenceDiagram\n  A->>B: hi\n  Note over A,B x',
    );
    expect(error.line).toBe(3);
    expect(error.endLine).toBeUndefined();
    expect(error.endCol).toBeUndefined();
  });

  it('gives no end to an error moved off the place mermaid named', async () => {
    // mermaid reports the end of the text, below the last line of content.
    const error = await errorOf('stateDiagram-v2\n  [*] -->\n\n');
    expect(error.line).toBe(2);
    expect(error.endLine).toBeUndefined();
  });
});

describe('splitting a Note with no colon', () => {
  const split = (source: string) => {
    const parts = noteParts(source);
    return parts && [parts.head, parts.actors, parts.text];
  };

  it('takes the longest actor list that leaves text after it', () => {
    expect(split('Note over A,B hello there')).toEqual([
      'Note over ',
      'A,B',
      'hello there',
    ]);
    expect(split('  note over A , B hi')).toEqual([
      '  note over ',
      'A , B',
      'hi',
    ]);
    // The comma belongs to the text when nothing follows the name after it.
    expect(split('Note over A ,hello')).toEqual(['Note over ', 'A', ',hello']);
    expect(split('Note left of A hello')).toEqual([
      'Note left of ',
      'A',
      'hello',
    ]);
    // Only `over` takes a list.
    expect(split('Note right of A , B')).toEqual([
      'Note right of ',
      'A',
      ', B',
    ]);
  });

  it('is nothing without actors, or without text', () => {
    expect(split('Note over A,B')).toBeUndefined();
    expect(split('Note over ')).toBeUndefined();
    expect(split('Note over , x')).toBeUndefined();
    expect(split('A->>B: Note over A')).toBeUndefined();
  });

  it('stays fast on a long line of commas', () => {
    const line = `Note over ! !${' ,!'.repeat(50_000)}`;
    const start = performance.now();
    noteParts(line);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
