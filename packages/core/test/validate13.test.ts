// The mermaid 13 backend, against the real mermaid 13 core installs for its
// tests. It pins what 13 reports, so a bump that changes the error shape fails
// here.
import { beforeAll, describe, expect, it } from 'vitest';
import { lintMarkdown } from '../src/markdown-adapter.js';
import { resolveRules } from '../src/rules.js';
import { validateWithMermaidJS } from '../src/validate.js';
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
    // 13 writes "the `[` at line 2", a body line; the position says it.
    expect(d.message).toBe(
      'Unclosed node label: the `[` here has no closing `]`. Add `]` to close it.',
    );
    expect(d.raw).toBeUndefined();
    expect(d.suggestion).toBeUndefined();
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
