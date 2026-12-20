import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_FILE_EXTENSIONS,
  extractMermaidBlocks,
  fixText,
  formatText,
  isDiagramFile,
  lineFixes,
  lintDocument,
} from '../index.js';

// A file that is one whole diagram has two extensions, `.mmd` and
// `.mermaid`. Every entry point that takes a path must read both the same
// way: a `.mermaid` file read as Markdown has no fence, so no diagram, and a
// broken one passes.

const BROKEN = 'flowchart LR\n  A -->|broken\n';
const FIXABLE = 'flowchart LR\nsubgraph S\nA->B\nend\n';

describe('isDiagramFile', () => {
  it('is true for .mmd and .mermaid, and for nothing else', () => {
    expect(DIAGRAM_FILE_EXTENSIONS).toEqual(['.mmd', '.mermaid']);
    expect(isDiagramFile('a.mmd')).toBe(true);
    expect(isDiagramFile('docs/a.mermaid')).toBe(true);
    for (const path of [
      'a.md',
      'a.mdx',
      'mermaid',
      'a.mermaid.md',
      'a.mmd.txt',
    ]) {
      expect(isDiagramFile(path), path).toBe(false);
    }
  });
});

describe('a .mermaid file is one diagram, as a .mmd file is', () => {
  it('extracts one block at line 1', () => {
    const [mermaid, ...rest] = extractMermaidBlocks('a.mermaid', BROKEN);
    const [mmd] = extractMermaidBlocks('a.mmd', BROKEN);
    expect(rest).toEqual([]);
    expect({ ...mermaid, path: 'a.mmd' }).toEqual(mmd);
    expect(mermaid.line).toBe(1);
  });

  it('lints to the same diagnostics', async () => {
    const mermaid = await lintDocument('a.mermaid', BROKEN);
    const mmd = await lintDocument('a.mmd', BROKEN);
    expect(mermaid.blocks).toHaveLength(1);
    expect(mermaid.blocks[0].diagnostics).toEqual(mmd.blocks[0].diagnostics);
    expect(mermaid.blocks[0].diagnostics[0]).toMatchObject({
      line: 2,
      ruleId: 'mermaid',
    });
    expect(mermaid.document).toEqual(mmd.document);
  });

  it('reads no file-scope directive from it', async () => {
    // `<!-- -->` is Markdown's; in a diagram file it is not a directive.
    const text = `<!-- mermaid-lint-disable-file -->\n${BROKEN}`;
    const result = await lintDocument('a.mermaid', text);
    expect(result.blocks[0].diagnostics.length).toBeGreaterThan(0);
  });

  it('fixes and formats to the same text', () => {
    const fixed = fixText(FIXABLE, { path: 'a.mmd' });
    expect(fixed).not.toBe(FIXABLE);
    expect(fixText(FIXABLE, { path: 'a.mermaid' })).toBe(fixed);
    const formatted = formatText(FIXABLE, { path: 'a.mmd' });
    expect(formatted).not.toBe(FIXABLE);
    expect(formatText(FIXABLE, { path: 'a.mermaid' })).toBe(formatted);
    expect(lineFixes('a.mermaid', FIXABLE)).toEqual(
      lineFixes('a.mmd', FIXABLE),
    );
  });
});
