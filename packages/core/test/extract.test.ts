import { describe, expect, it } from 'vitest';
import type { Block } from '../src/extract.js';
import { bodyLineToFileLine, extractMermaidBlocks } from '../src/extract.js';

describe('extractMermaidBlocks', () => {
  it('extracts a single block', () => {
    const md = '# Doc\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      path: 'test.md',
      line: 3,
      col: 1,
      body: 'flowchart LR\n  A --> B',
    });
  });

  it('returns empty array when no mermaid blocks', () => {
    const blocks = extractMermaidBlocks('test.md', '# No mermaid here\n');
    expect(blocks).toHaveLength(0);
  });

  it('marks unclosed fence with sentinel body', () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('__UNCLOSED_FENCE__');
  });

  it('extracts multiple blocks in order', () => {
    const md =
      '```mermaid\nflowchart LR\n  A-->B\n```\n\n```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].body).toContain('flowchart');
    expect(blocks[1].body).toContain('sequenceDiagram');
  });

  it('normalises CRLF line endings in body', () => {
    const md = '```mermaid\r\nflowchart LR\r\n  A-->B\r\n```\r\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
  });

  it('accepts info-string after opening fence', () => {
    const md = '```mermaid {hl_lines="1"}\nflowchart LR\n  A-->B\n```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
  });

  it('populates type field on each block', () => {
    const md = '```mermaid\nflowchart LR\n  A-->B\n```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks[0].type).toBe('flowchart');
  });

  it('sets type to unknown for unclosed fence', () => {
    const md = '```mermaid\nflowchart LR\n  A-->B\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks[0].type).toBe('unknown');
  });

  it('extracts indented fence (inside list item)', () => {
    const md = '- item\n  ```mermaid\n  flowchart LR\n    A-->B\n  ```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].line).toBe(2);
    expect(blocks[0].col).toBe(3);
    expect(blocks[0].body).toBe('  flowchart LR\n    A-->B');
    expect(blocks[0].type).toBe('flowchart');
  });

  it('does not close indented fence on differently-indented backticks', () => {
    // Opening fence has 2-space indent; the only ``` in the file has 0-space indent — never closes
    const md = '  ```mermaid\n  flowchart LR\n    A-->B\n```\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('__UNCLOSED_FENCE__');
  });

  it('treats .mmd file as a single block at line 1', () => {
    const blocks = extractMermaidBlocks(
      'diagram.mmd',
      'flowchart LR\n  A-->B\n',
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].line).toBe(1);
    expect(blocks[0].col).toBe(1);
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
    expect(blocks[0].type).toBe('flowchart');
  });

  it('keeps the line breaks a .mmd file ends with beside the body', () => {
    const tail = (text: string) =>
      extractMermaidBlocks('diagram.mmd', text)[0].trailingNewlines;
    expect(tail('ishikawa\n')).toBe('\n');
    expect(tail('ishikawa\r\n')).toBe('\n');
    expect(tail('ishikawa\n\n')).toBe('\n\n');
    expect(tail('ishikawa\r\n\r\n')).toBe('\n\n');
    expect(tail('ishikawa')).toBeUndefined();
    expect(tail('')).toBeUndefined();
    expect(extractMermaidBlocks('diagram.mmd', 'ishikawa\r\n')[0].body).toBe(
      'ishikawa',
    );
  });

  it('never sets trailingNewlines on a fenced block', () => {
    const [block] = extractMermaidBlocks(
      'test.md',
      '```mermaid\nishikawa\n\n```\n',
    );
    expect(block.body).toBe('ishikawa\n');
    expect(block.trailingNewlines).toBeUndefined();
  });

  it('treats empty .mmd file as a block with empty body', () => {
    const blocks = extractMermaidBlocks('empty.mmd', '');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('');
  });

  it('extracts a tilde fence', () => {
    const md = '~~~mermaid\nflowchart LR\n  A-->B\n~~~\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
    expect(blocks[0].type).toBe('flowchart');
  });

  it('extracts a fence with more than three backticks', () => {
    const md = '````mermaid\nflowchart LR\n  A-->B\n````\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
  });

  it('lets a four-backtick fence wrap a body containing triple backticks', () => {
    const md = '````mermaid\nflowchart LR\n  A-->B\n```\n````\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    // The inner ``` is part of the body, not a closing fence (too short).
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B\n```');
  });

  it('closes a fence with a longer run of the same char', () => {
    const md = '```mermaid\nflowchart LR\n  A-->B\n`````\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
  });

  it('does not close a backtick fence with tildes', () => {
    const md = '```mermaid\nflowchart LR\n  A-->B\n~~~\n';
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('__UNCLOSED_FENCE__');
  });

  it('ignores tilde fences when fences is restricted to backtick', () => {
    const md = '~~~mermaid\nflowchart LR\n  A-->B\n~~~\n';
    const blocks = extractMermaidBlocks('test.md', md, {
      fences: ['backtick'],
    });
    expect(blocks).toHaveLength(0);
  });

  it('ignores backtick fences when fences is restricted to tilde', () => {
    const md = '```mermaid\nflowchart LR\n  A-->B\n```\n';
    const blocks = extractMermaidBlocks('test.md', md, { fences: ['tilde'] });
    expect(blocks).toHaveLength(0);
  });

  it('extracts nothing from markdown when fences is empty', () => {
    const md = '```mermaid\nflowchart LR\n```\n~~~mermaid\ngraph TD\n~~~\n';
    const blocks = extractMermaidBlocks('test.md', md, { fences: [] });
    expect(blocks).toHaveLength(0);
  });

  describe('a mermaid fence inside another fence', () => {
    const inner = '```mermaid\nflowchart LR\n    a --> a\n```';
    const real = '```mermaid\nflowchart LR\n  A-->B\n```\n';

    it('is content of a longer backtick fence', () => {
      const md = `\`\`\`\`\n${inner}\n\`\`\`\`\n`;
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });

    it('is content of a longer backtick fence with an info string', () => {
      const md = `\`\`\`\`text\n${inner}\n\`\`\`\`\n`;
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });

    it('is content of a longer tilde fence', () => {
      const md = '~~~~text\n~~~mermaid\nflowchart LR\n    a --> a\n~~~\n~~~~\n';
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });

    it('is content of a fence of the other char, whatever its length', () => {
      const md = `~~~markdown\n${inner}\n~~~\n`;
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });

    it('is content of an indented outer fence', () => {
      const md =
        '- item\n\n  ````md\n  ```mermaid\n  flowchart LR\n  ```\n  ````\n';
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });

    it('still extracts a diagram after the outer fence closes', () => {
      const md = `\`\`\`\`text\n${inner}\n\`\`\`\`\n\n${real}`;
      const blocks = extractMermaidBlocks('test.md', md);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].line).toBe(8);
      expect(blocks[0].body).toBe('flowchart LR\n  A-->B');
    });

    it('is content of a mermaid fence whose marker is switched off', () => {
      const md = `~~~~mermaid\n${inner}\n~~~~\n`;
      const blocks = extractMermaidBlocks('test.md', md, {
        fences: ['backtick'],
      });
      expect(blocks).toHaveLength(0);
    });

    it('does not take a one-line code span for an opening fence', () => {
      // A backtick fence's info string cannot hold a backtick, so the first
      // line is a paragraph and the diagram below it is real.
      const md = `\`\`\`not a fence\`\`\`\n\n${real}`;
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(1);
    });

    it('closes an outer fence whose closer sits at another indent', () => {
      const md = `  \`\`\`\`text\n${inner}\n\`\`\`\`\n\n${real}`;
      const blocks = extractMermaidBlocks('test.md', md);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].line).toBe(8);
    });

    it('leaves a blockquoted fence alone, nested or not', () => {
      // The extractor does not read fences inside a blockquote at all.
      const md = '> ````text\n> ```mermaid\n> flowchart LR\n> ```\n> ````\n';
      expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
    });
  });
});

describe('a fence left open above a mermaid fence', () => {
  const inner = '```mermaid\nflowchart LR\n  A-->B\n```\n';

  it('is reported at its opener when mermaid fences sit below it', () => {
    const md = `# Doc\n\n  \`\`\`\`text\nsome code\n\n${inner}\n${inner}`;
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      line: 3,
      col: 3,
      body: '__UNCLOSED_FENCE__',
      type: 'unknown',
      hiddenFences: 2,
    });
  });

  it('is reported when the diagram closer ends it instead', () => {
    // The usual forgotten closer: fences of one length cannot nest, so the
    // text block runs to the diagram's own closing fence. The second diagram
    // is outside it and still real.
    const md = `\`\`\`text\nsome output\n\n${inner}\n${inner}`;
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks.map((b) => [b.line, b.hiddenFences, b.body])).toEqual([
      [1, 1, '__UNCLOSED_FENCE__'],
      [9, undefined, 'flowchart LR\n  A-->B'],
    ]);
  });

  it('is reported when the mermaid fence is the longer one', () => {
    const md = '```text\n````mermaid\nflowchart LR\n````\n';
    expect(extractMermaidBlocks('test.md', md)[0].hiddenFences).toBe(1);
  });

  it('is not reported when it is long enough to quote the mermaid fence', () => {
    const md = `\`\`\`\`text\n${inner}\`\`\`\`\n`;
    expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
  });

  it('is not reported when it quotes with the other char', () => {
    const md = `~~~text\n${inner}~~~\n`;
    expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
  });

  it('is left alone when nothing below it is a mermaid fence', () => {
    const md = '```js\nconst a = 1;\n\n```python\nprint(1)\n';
    expect(extractMermaidBlocks('test.md', md)).toHaveLength(0);
  });

  it('counts only the mermaid fences the `fences` option covers', () => {
    const md = `\`\`\`\`text\n~~~mermaid\nflowchart LR\n~~~\n${inner}`;
    const both = extractMermaidBlocks('test.md', md);
    expect(both[0].hiddenFences).toBe(2);
    const tilde = extractMermaidBlocks('test.md', md, { fences: ['tilde'] });
    expect(tilde[0].hiddenFences).toBe(1);
  });

  it('keeps the diagrams above it', () => {
    const md = `${inner}\n~~~~text\n${inner}`;
    const blocks = extractMermaidBlocks('test.md', md);
    expect(blocks.map((b) => [b.line, b.hiddenFences])).toEqual([
      [1, undefined],
      [6, 1],
    ]);
  });

  it('leaves an unclosed mermaid fence as it was', () => {
    const blocks = extractMermaidBlocks(
      'test.md',
      '```mermaid\nflowchart LR\n',
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].body).toBe('__UNCLOSED_FENCE__');
    expect(blocks[0].hiddenFences).toBeUndefined();
  });
});

describe('bodyLineToFileLine', () => {
  const block = (path: string, line: number): Block => ({
    path,
    line,
    col: 1,
    body: '',
    type: 'flowchart',
  });

  it('offsets a fenced body by the opener line', () => {
    // Opener on line 3, so body line 1 is file line 4.
    expect(bodyLineToFileLine(block('a.md', 3), 1)).toBe(4);
    expect(bodyLineToFileLine(block('a.md', 3), 5)).toBe(8);
  });

  it('is the identity for a whole-file `.mmd`', () => {
    for (const bodyLine of [1, 2, 40]) {
      expect(bodyLineToFileLine(block('a.mmd', 1), bodyLine)).toBe(bodyLine);
    }
  });

  it('treats an extension-less path as fenced', () => {
    // remark and textlint fall back to `<stdin>` / `<text>` when the host has
    // no path, and those blocks are always fenced Markdown. Inverting the
    // check to test for `.md` instead would send them off by one here.
    expect(bodyLineToFileLine(block('<stdin>', 3), 1)).toBe(4);
    expect(bodyLineToFileLine(block('<text>', 3), 1)).toBe(4);
  });

  it('anchors a `.mmd` block to its own start line', () => {
    // Only reachable for a hand-built block: the extractor always reports
    // line 1 for whole-file `.mmd`. The offset stays `line - 1`, so body
    // line 1 maps to the block's own start.
    expect(bodyLineToFileLine(block('a.mmd', 7), 1)).toBe(7);
  });
});
