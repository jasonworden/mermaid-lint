import { describe, expect, it } from 'vitest';
import { fixAndFormat } from '../src/fix-and-format.js';
import { fixText } from '../src/fix.js';
import {
  type FormatChange,
  formatText,
  formatTextWithReport,
} from '../src/format.js';

/** `src` with each of `changes` applied, last first, as an editor would. */
function apply(src: string, changes: FormatChange[]): string {
  const out = src.split('\n');
  for (const c of [...changes].reverse()) {
    out.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...c.lines);
  }
  return out.join('\n');
}

const MESSY_ARROWS = 'flowchart TD\nsubgraph S\nA->B\nend\nB -> C\n';
const md = (body: string, fence = '```') =>
  `# Doc\n\n${fence}mermaid\n${body}${fence}\n`;

const CASES: Array<[string, string, string]> = [
  ['a .mmd file needing both', MESSY_ARROWS, 'flow.mmd'],
  ['a .mmd file needing only fixes', 'flowchart LR\n    A -> B\n', 'f.mmd'],
  [
    'a .mmd file needing only layout',
    'flowchart TD\nsubgraph S\nA\nend\n',
    'f.mmd',
  ],
  ['Markdown needing both', md(MESSY_ARROWS), 'doc.md'],
  [
    'two blocks, prose between',
    `${md(MESSY_ARROWS)}\nText.\n\n${md('sequenceDiagram\nloop L\nA->>B hi\nend\n', '~~~')}`,
    'doc.md',
  ],
  [
    'an unclosed fence after a formatted block',
    `${md(MESSY_ARROWS)}\n\`\`\`mermaid\nflowchart TD\nsubgraph S\nA -> B\nend\n`,
    'doc.md',
  ],
  [
    'an unclosed fence, no final newline',
    'x\n```mermaid\ngraph TD\nA->B',
    'doc.md',
  ],
  [
    'a fix far from the layout change',
    md('flowchart TD\nA -> B\nC --> D\nE --> F\nsubgraph S\nG\nend\n'),
    'doc.md',
  ],
  [
    'blank-line runs dropped next to a fix',
    md('graph TD\nA->B\n\n\n\nC->D\n'),
    'doc.md',
  ],
  ['nothing to do', md('flowchart LR\n    A --> B\n'), 'doc.md'],
  ['no diagram at all', '# Just prose\n', 'doc.md'],
];

describe('fixAndFormat', () => {
  it.each(CASES)('writes formatText(fixText(...)) for %s', (_, src, path) => {
    const report = fixAndFormat(src, { path });

    expect(report.text).toBe(formatText(fixText(src, { path }), { path }));
  });

  it.each(CASES)(
    'gives changes in lines of the input for %s',
    (_, src, path) => {
      const { text, changes } = fixAndFormat(src, { path });

      expect(apply(src, changes)).toBe(text);
      expect(changes.length > 0).toBe(text !== src);
      for (const c of changes) {
        // Trimmed: a run never starts or ends on a line it leaves as it was.
        expect(c.lines[0]).not.toBe(src.split('\n')[c.startLine - 1]);
      }
    },
  );

  it.each([4, 5])(
    'keeps a run per diagram when two blocks change (%i)',
    (n) => {
      // One run over the whole document would rebuild the text too; the runs
      // stay apart, a closing fence added at the end included.
      const src = CASES[n][1];
      const { changes } = fixAndFormat(src, { path: 'doc.md' });

      expect(changes).toHaveLength(2);
    },
  );

  it('counts the closing fence it adds as part of the last run', () => {
    const src = 'x\n```mermaid\ngraph TD\nsubgraph S\nA->B\nend\n';
    const report = fixAndFormat(src, { path: 'doc.md' });

    expect(report.text).toBe(
      'x\n```mermaid\ngraph TD\n    subgraph S\n        A-->B\n    end\n```\n',
    );
    expect(report.changes).toEqual([
      {
        startLine: 4,
        endLine: 6,
        formattedStartLine: 4,
        lines: ['    subgraph S', '        A-->B', '    end', '```'],
      },
    ]);
  });

  it("is the formatter's report when there is nothing to fix", () => {
    const src = md('flowchart TD\nsubgraph S\nA\nend\n');

    expect(fixAndFormat(src, { path: 'doc.md' })).toEqual(
      formatTextWithReport(src, { path: 'doc.md' }),
    );
  });

  it('applies fences and indent to both steps', () => {
    const src = `${md(MESSY_ARROWS)}\n${md(MESSY_ARROWS, '~~~')}`;
    const opts = { path: 'doc.md', fences: ['tilde'] as const, indent: 2 };
    const report = fixAndFormat(src, opts);

    expect(report.text).toBe(formatText(fixText(src, opts), opts));
    // The backtick block is left as it was: neither fixed nor laid out.
    expect(report.text.startsWith(md(MESSY_ARROWS))).toBe(true);
    expect(report.text).toContain(
      '~~~mermaid\nflowchart TD\n  subgraph S\n    A-->B',
    );
  });

  it('lists a block it cannot lay out at its line in the input', () => {
    const src = `${md('graph TD\nA->B\nend\n')}`;
    const report = fixAndFormat(src, { path: 'doc.md' });

    expect(report.text).toBe(md('graph TD\nA-->B\nend\n'));
    expect(report.skipped).toEqual([{ line: 3, reason: 'unbalanced-blocks' }]);
    expect(apply(src, report.changes)).toBe(report.text);
  });
});
