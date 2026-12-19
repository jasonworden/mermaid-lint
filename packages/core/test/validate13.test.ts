// The mermaid 13 backend, the default: against the mermaid 13 core bundles,
// reached both as the bundled copy and as a project's own. It pins what 13
// reports, so a bump that changes the error shape fails here.
import { beforeAll, describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import { resolveRules } from '../src/rules.js';
import { validateWithMermaidJS } from '../src/validate.js';
import { mapMermaid13MessageLines } from '../src/validate13.js';
import { makeMermaid13Project } from './helpers/mermaid-project.js';

let mermaid: { from: 'project'; baseDir: string };
beforeAll(async () => {
  mermaid = { from: 'project', baseDir: await makeMermaid13Project() };
});

const fenced = (body: string) => `# Title\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
const syntax = async (path: string, text: string) =>
  (await lintMarkdown(path, text, { mermaid })).filter(
    (d) => d.ruleId === 'mermaid',
  );

describe('validating with a project mermaid 13', () => {
  it('accepts a valid diagram', async () => {
    expect(await syntax('a.mmd', 'flowchart TD\n  A --> B\n')).toEqual([]);
  });

  it('reports an unclosed bracket at its opener, in file coordinates', async () => {
    const [d, ...rest] = await syntax(
      'a.md',
      fenced('flowchart TD\n  A[open --> B\n'),
    );
    expect(rest).toEqual([]);
    expect(d).toMatchObject({ severity: 'error', line: 5, column: 4 });
    expect(d.message).toBe(
      'Unclosed node label: the `[` has no closing `]`. Add `]` to close it.',
    );
    expect(d.raw).toBeUndefined();
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });

  it('counts lines in the source as written, past front matter and comments', async () => {
    const [d] = await syntax(
      'a.mmd',
      '---\ntitle: x\n---\n%% a comment\nsequenceDiagram\n  A->>B hi\n',
    );
    expect(d).toMatchObject({ line: 6, column: 11 });
  });

  it('keeps an end-of-text error on the last line of a .mmd file', async () => {
    const [d] = await syntax('a.mmd', 'stateDiagram-v2\n  [*] -->\n\n');
    expect(d.line).toBe(2);
  });

  it('gives an undetected diagram type a one-line message at the block', async () => {
    const [d] = await syntax('a.md', fenced('bogus\n  x\n'));
    expect(d.line).toBe(3);
    expect(d.message).not.toContain('\n');
    expect(d.message).toMatch(/^No diagram type detected/);
  });

  it('still runs the semantic rules and honors suppression', async () => {
    const lint = (text: string) =>
      lintMarkdown('a.mmd', text, { mermaid }, resolveRules(true));
    const body = 'flowchart TD\n  A --> A\n';
    expect((await lint(body)).map((d) => d.ruleId)).toContain('no-self-loop');
    expect(
      await lint(
        'flowchart TD\n  %% mermaid-lint-disable-diagram mermaid: on purpose\n  A[open --> B\n',
      ),
    ).toEqual([]);
  });

  it('answers validateWithMermaidJS too', async () => {
    const result = await validateWithMermaidJS('pie\n "a" : x\n', { mermaid });
    expect(result).toEqual({
      ok: false,
      error: { message: 'Unexpected character `x`.', line: 2, col: 8 },
    });
  });
});

describe('validating with the bundled mermaid, which is a 13', () => {
  const bundled = async (path: string, text: string) =>
    (await lintMarkdown(path, text)).filter((d) => d.ruleId === 'mermaid');

  it('gives the verdict a project mermaid 13 gives', async () => {
    for (const text of [
      'flowchart TD\n  A --> B\n',
      'flowchart TD\n  A[open --> B\n',
      'sequenceDiagram\n  A->>B hi\n',
      'bogus\n  x\n',
    ]) {
      expect(await bundled('a.mmd', text)).toEqual(await syntax('a.mmd', text));
    }
  });

  it('answers validateWithMermaidJS with no source named', async () => {
    expect(await validateWithMermaidJS('pie\n "a" : x\n')).toEqual({
      ok: false,
      error: { message: 'Unexpected character `x`.', line: 2, col: 8 },
    });
  });
});

describe('what --fix would write, on mermaid 13', () => {
  const bundled = async (path: string, text: string) =>
    (await lintMarkdown(path, text)).filter((d) => d.ruleId === 'mermaid');

  it('marks a one-dash arrow fixable and suggests the fixed line', async () => {
    const [d] = await bundled('a.md', fenced('flowchart LR\n  A -> B\n'));
    expect(d).toMatchObject({
      line: 5,
      fixable: true,
      suggestion: '  A --> B',
    });
    // The message stays mermaid's own.
    expect(d.message).toMatch(/^Expected a line break/);
  });

  it('marks a missing sequence colon fixable', async () => {
    const [d] = await bundled(
      'a.mmd',
      'sequenceDiagram\n  Alice->>Bob hello\n',
    );
    expect(d).toMatchObject({
      line: 2,
      fixable: true,
      suggestion: '  Alice->>Bob: hello',
    });
  });

  it("never rewrites a number in the suggestion, which is the author's text", async () => {
    const [d] = await bundled(
      'a.md',
      fenced('sequenceDiagram\n  A->>B at line 2\n'),
    );
    expect(d.suggestion).toBe('  A->>B: at line 2');
  });

  it('adds neither field when the fixer leaves the line alone', async () => {
    const [d] = await bundled('a.mmd', 'flowchart LR\n  A[open --> B\n');
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });

  it('adds neither field when the fix is on another line than the error', async () => {
    // The error is the unclosed label on line 2; the fixer would only touch
    // the arrow on line 3, which mermaid 13 never got to.
    const [d] = await bundled(
      'a.mmd',
      'flowchart LR\n  A[open --> B\n  C -> D\n',
    );
    expect(d.line).toBe(2);
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });
});

describe('mapMermaid13MessageLines', () => {
  const plus3 = (n: number) => n + 3;

  it('maps every line mermaid cites', () => {
    expect(
      mapMermaid13MessageLines(
        'The id `a` is declared twice, at line 2 and at line 14.',
        plus3,
      ),
    ).toBe('The id `a` is declared twice, at line 5 and at line 17.');
  });

  it('leaves text in backticks alone', () => {
    expect(
      mapMermaid13MessageLines('Unexpected `x at line 2`, at line 2.', plus3),
    ).toBe('Unexpected `x at line 2`, at line 5.');
  });

  it('leaves a message that cites nothing as it is', () => {
    const message = 'Unclosed node label: the `[` has no closing `]`.';
    expect(mapMermaid13MessageLines(message, plus3)).toBe(message);
  });
});
