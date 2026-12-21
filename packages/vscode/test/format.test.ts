import { formatText } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import { applyFormatEdits, computeFormatEdits } from '../src/format.js';

const MMD = 'flowchart LR\nsubgraph S\nA --> B\nend\n';
const MMD_4 = 'flowchart LR\n    subgraph S\n        A --> B\n    end\n';

const MD = [
  '# Title',
  '',
  'Some   prose   left   alone.',
  '',
  '```mermaid',
  'sequenceDiagram',
  'loop every minute',
  'A->>B: ping',
  'end',
  '```',
  '',
  '```js',
  'if (x) {',
  'y();',
  '}',
  '```',
  '',
  '~~~mermaid',
  'flowchart TD',
  'subgraph one',
  'C --> D',
  'end',
  '~~~',
  '',
].join('\n');

async function formatAll(
  path: string,
  text: string,
  opts?: Parameters<typeof computeFormatEdits>[2],
): Promise<string> {
  return applyFormatEdits(text, await computeFormatEdits(path, text, opts));
}

describe('computeFormatEdits', () => {
  it('formats a .mmd file as one diagram, as formatText does', async () => {
    expect(await formatAll('d.mmd', MMD)).toBe(MMD_4);
    expect(await formatAll('d.mermaid', MMD)).toBe(MMD_4);
    expect(await formatAll('d.mmd', MMD)).toBe(
      formatText(MMD, { path: 'd.mmd' }),
    );
  });

  it('returns no edits when nothing changes', async () => {
    expect(await computeFormatEdits('d.mmd', MMD_4)).toEqual([]);
    expect(await computeFormatEdits('a.md', '# no diagrams\n')).toEqual([]);
  });

  it('trims each edit to the lines that change', async () => {
    const edits = await computeFormatEdits('d.mmd', MMD);
    expect(edits).toHaveLength(1);
    // The header line is unchanged, so the edit starts after it.
    expect(edits[0].start).toBe('flowchart LR\n'.length);
  });

  it('gives Markdown one edit per changed diagram, matching formatText', async () => {
    const edits = await computeFormatEdits('a.md', MD);
    expect(edits).toHaveLength(2);
    expect(applyFormatEdits(MD, edits)).toBe(formatText(MD, { path: 'a.md' }));
    // No edit reaches the prose or the js block.
    const jsStart = MD.indexOf('```js');
    const jsEnd = MD.indexOf('~~~mermaid');
    for (const e of edits) {
      expect(e.end <= jsStart || e.start >= jsEnd).toBe(true);
      expect(e.start).toBeGreaterThan(MD.indexOf('```mermaid'));
    }
  });

  it('honors fmt.indent', async () => {
    expect(await formatAll('d.mmd', MMD, { indent: 2 })).toBe(
      'flowchart LR\n  subgraph S\n    A --> B\n  end\n',
    );
    expect(await formatAll('d.mmd', MMD, { indent: 'tab' })).toBe(
      'flowchart LR\n\tsubgraph S\n\t\tA --> B\n\tend\n',
    );
  });

  it('honors fences', async () => {
    const out = await formatAll('a.md', MD, { fences: ['backtick'] });
    expect(out).toBe(formatText(MD, { path: 'a.md', fences: ['backtick'] }));
    expect(out).toContain('subgraph one\nC --> D\nend'); // tilde block untouched
  });

  it('formats only the diagrams a range touches', async () => {
    // Line 20 (0-indexed) is inside the tilde block.
    const edits = await computeFormatEdits('a.md', MD, {
      range: { startLine: 20, endLine: 20 },
    });
    expect(edits).toHaveLength(1);
    expect(edits[0].start).toBeGreaterThan(MD.indexOf('~~~mermaid'));
    // Prose only: nothing to do.
    expect(
      await computeFormatEdits('a.md', MD, {
        range: { startLine: 0, endLine: 2 },
      }),
    ).toEqual([]);
  });

  it('keeps CRLF line endings', async () => {
    const crlf = MD.replace(/\n/g, '\r\n');
    const out = await formatAll('a.md', crlf);
    expect(out).toBe(formatText(crlf, { path: 'a.md' }));
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    const mmd = MMD.replace(/\n/g, '\r\n');
    expect(await formatAll('d.mmd', mmd)).toBe(MMD_4.replace(/\n/g, '\r\n'));
  });

  it('formats an indented fence and keeps its prefix', async () => {
    const md = '- item\n\n  ```mermaid\n  flowchart LR\n  A --> B\n  ```\n';
    expect(await formatAll('a.md', md)).toBe(
      '- item\n\n  ```mermaid\n  flowchart LR\n      A --> B\n  ```\n',
    );
  });

  it('drops trailing blank lines in a .mmd file without a final newline', async () => {
    const src = 'flowchart LR\nA --> B\n\n\n';
    expect(await formatAll('d.mmd', src)).toBe(
      formatText(src, { path: 'd.mmd' }),
    );
    const noEol = 'flowchart LR\n\n\nA --> B';
    expect(await formatAll('d.mmd', noEol)).toBe(
      formatText(noEol, { path: 'd.mmd' }),
    );
  });

  it('leaves an unclosed fence and an empty block alone', async () => {
    const md = '```mermaid\n```\n\n```mermaid\nflowchart LR\nA --> B\n';
    expect(await computeFormatEdits('a.md', md)).toEqual([]);
  });
});
