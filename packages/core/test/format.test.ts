import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatBlockBody, formatText } from '../src/format.js';
import { validateWithMermaidJS } from '../src/validate.js';

const lines = (...ls: string[]) => ls.join('\n');

describe('formatBlockBody', () => {
  it('indents flowchart subgraphs by nesting', () => {
    const input = lines(
      'flowchart TD',
      'A --> B',
      'subgraph outer [Outer]',
      'subgraph inner',
      'x --> y',
      'end',
      '  end',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'flowchart TD',
        '    A --> B',
        '    subgraph outer [Outer]',
        '        subgraph inner',
        '            x --> y',
        '        end',
        '    end',
      ),
    );
  });

  it('indents sequence blocks and keeps branches at the block depth', () => {
    const input = lines(
      'sequenceDiagram',
      'box Aqua Team',
      'participant A',
      'end',
      'alt ok',
      'A->>A: fine',
      'else not ok',
      'loop retry',
      'A->>A: again',
      'end',
      'end',
    );
    expect(formatBlockBody(input, { indent: 2 })).toBe(
      lines(
        'sequenceDiagram',
        '  box Aqua Team',
        '    participant A',
        '  end',
        '  alt ok',
        '    A->>A: fine',
        '  else not ok',
        '    loop retry',
        '      A->>A: again',
        '    end',
        '  end',
      ),
    );
  });

  it('indents state composites by braces', () => {
    const input = lines(
      'stateDiagram-v2',
      '[*] --> Active',
      'state Active {',
      '[*] --> Idle',
      '--',
      'Idle --> Busy',
      '}',
    );
    expect(formatBlockBody(input, { indent: 'tab' })).toBe(
      lines(
        'stateDiagram-v2',
        '\t[*] --> Active',
        '\tstate Active {',
        '\t\t[*] --> Idle',
        '\t\t--',
        '\t\tIdle --> Busy',
        '\t}',
      ),
    );
  });

  it('only touches whitespace: statement text is never rewritten', () => {
    const input = lines(
      'flowchart LR',
      '  A["two  spaces"] --> B[ padded ]   ',
      '  B -->| yes | C( round )',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'flowchart LR',
        '    A["two  spaces"] --> B[ padded ]',
        '    B -->| yes | C( round )',
      ),
    );
  });

  it('collapses blank-line runs and drops blank lines at either end', () => {
    const input = lines('', 'flowchart TD', '', '', '  A --> B', '   ', '');
    expect(formatBlockBody(input)).toBe(
      lines('flowchart TD', '', '    A --> B'),
    );
  });

  it('keeps frontmatter byte for byte, even with a diagram-named key', () => {
    const input = lines(
      '---',
      'title: My  Chart',
      'config:',
      '  flowchart:',
      '    curve: stepBefore',
      '---',
      'flowchart TD',
      'A --> B',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        '---',
        'title: My  Chart',
        'config:',
        '  flowchart:',
        '    curve: stepBefore',
        '---',
        'flowchart TD',
        '    A --> B',
      ),
    );
  });

  it('keeps comments and directives, at the depth they sit in', () => {
    const input = lines(
      '%% leading',
      'flowchart TD',
      '        %% mermaid-lint-disable-next-line duplicate-node-id',
      'A --> B',
      '%%{init: {"theme": "dark"}}%%',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        '%% leading',
        'flowchart TD',
        '    %% mermaid-lint-disable-next-line duplicate-node-id',
        '    A --> B',
        '    %%{init: {"theme": "dark"}}%%',
      ),
    );
  });

  it('leaves multi-line text alone', () => {
    const input = lines(
      'flowchart TD',
      'A["first line',
      '      second line  "] --> B',
      'accDescr {',
      '   indented description',
      '}',
      '   C --> D',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'flowchart TD',
        '    A["first line',
        '      second line  "] --> B',
        '    accDescr {',
        '   indented description',
        '}',
        '    C --> D',
      ),
    );
  });

  it('leaves a multi-line state note alone', () => {
    const input = lines(
      'stateDiagram-v2',
      'note right of A',
      '   keep   this',
      'end note',
      ' A --> B',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'stateDiagram-v2',
        '    note right of A',
        '   keep   this',
        'end note',
        '    A --> B',
      ),
    );
  });

  it.each([
    ['an end with nothing open', lines('flowchart TD', 'A --> B', 'end')],
    ['a subgraph never closed', lines('flowchart TD', 'subgraph S', 'A')],
    ['an else outside alt', lines('sequenceDiagram', 'else x', 'A->>B: m')],
    ['an unclosed string', lines('flowchart TD', 'A["open', 'B --> C')],
  ])('returns the body unchanged for %s', (_name, input) => {
    expect(formatBlockBody(input)).toBe(input);
  });

  it.each([
    ['kanban', lines('kanban', '  Todo', '    t1[Write docs]')],
    ['mindmap', lines('mindmap', '  root', '    child')],
    ['treeView-beta', lines('treeView-beta', '    "root"', '        "src"')],
    ['classDiagram', lines('classDiagram', '   class A', '')],
    ['misplaced frontmatter', lines('', '---', 'title: x', '---', 'graph TD')],
  ])('passes %s through untouched', (_name, input) => {
    expect(formatBlockBody(input)).toBe(input);
  });

  it('treats a single-line subgraph as opening nothing', () => {
    const input = lines('flowchart TD', 'subgraph S; A; end', 'B');
    expect(formatBlockBody(input)).toBe(
      lines('flowchart TD', '    subgraph S; A; end', '    B'),
    );
  });
});

describe('formatText', () => {
  it('formats fenced blocks and leaves the rest of the document alone', () => {
    const input = lines(
      '# Title  ',
      '',
      '```mermaid',
      'flowchart TD',
      'A --> B',
      '```',
      '',
      '~~~mermaid',
      'graph LR',
      '  C --> D',
      '~~~',
      '',
      '```js',
      'const  x = 1',
      '```',
      '',
    );
    expect(formatText(input)).toBe(
      lines(
        '# Title  ',
        '',
        '```mermaid',
        'flowchart TD',
        '    A --> B',
        '```',
        '',
        '~~~mermaid',
        'graph LR',
        '    C --> D',
        '~~~',
        '',
        '```js',
        'const  x = 1',
        '```',
        '',
      ),
    );
  });

  it('keeps a nested fence indentation prefix', () => {
    const input = lines(
      '- item',
      '',
      '  ```mermaid',
      '  flowchart TD',
      '  A --> B',
      '',
      '',
      '  ```',
    );
    expect(formatText(input)).toBe(
      lines(
        '- item',
        '',
        '  ```mermaid',
        '  flowchart TD',
        '      A --> B',
        '  ```',
      ),
    );
  });

  it('preserves CRLF line endings', () => {
    const input = '```mermaid\r\nflowchart TD\r\nA --> B\r\n```\r\n';
    expect(formatText(input)).toBe(
      '```mermaid\r\nflowchart TD\r\n    A --> B\r\n```\r\n',
    );
  });

  it('leaves a block with mixed line endings alone', () => {
    const input = '```mermaid\r\nflowchart TD\nA --> B\r\n```\n';
    expect(formatText(input)).toBe(input);
  });

  it('leaves an unclosed fence alone', () => {
    const input = '```mermaid\nflowchart TD\nA --> B\n';
    expect(formatText(input)).toBe(input);
  });

  it('formats a whole .mmd file and keeps one trailing newline', () => {
    expect(formatText('graph TD\nA --> B\n\n\n', { path: 'x.mmd' })).toBe(
      'graph TD\n    A --> B\n',
    );
    expect(formatText('graph TD\r\nA --> B', { path: 'x.mmd' })).toBe(
      'graph TD\r\n    A --> B',
    );
  });

  it('honors the fences option', () => {
    const input = '~~~mermaid\ngraph TD\nA --> B\n~~~\n';
    expect(formatText(input, { fences: ['backtick'] })).toBe(input);
  });
});

/**
 * The guarantees, checked over every valid parity fixture plus messy variants
 * of them: formatting is idempotent, changes nothing but whitespace, and leaves
 * mermaid's verdict where it was.
 */
describe('formatter invariants', () => {
  const dir = join(import.meta.dirname, 'fixtures/parity/valid');
  const fixtures = readdirSync(dir)
    .filter((f) => f.endsWith('.mmd'))
    .map((f) => [f, readFileSync(join(dir, f), 'utf8').replace(/\n+$/, '')]);
  // Scramble the layout: strip or deepen indentation and pad with blanks.
  const messy = fixtures.map(([f, body]) => [
    `${f} (scrambled)`,
    body
      .split('\n')
      .map((l, i) => (i % 2 ? `\t${l.trimStart()}  ` : l.trim()))
      .join('\n\n\n'),
  ]);
  const cases = [...fixtures, ...messy];

  const nonBlank = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

  it.each(cases)('%s: idempotent and whitespace-only', (_name, body) => {
    const once = formatBlockBody(body);
    expect(formatBlockBody(once)).toBe(once);
    expect(nonBlank(once)).toEqual(nonBlank(body));
  });

  // A valid diagram must stay valid. The reverse can happen and is fine:
  // mermaid rejects trailing spaces after some statements (`subgraph X[A]  `
  // is a flowchart parse error), so trimming them can make a diagram parse.
  it.each(cases)(
    '%s: a valid diagram stays valid',
    async (_name, body) => {
      const formatted = formatBlockBody(body);
      if (formatted === body) return;
      if (!(await validateWithMermaidJS(body)).ok) return;
      expect((await validateWithMermaidJS(formatted)).ok).toBe(true);
    },
    30_000,
  );
});

describe('formatText on hostile input', () => {
  it('stays linear on a long run of newlines in a .mmd file', () => {
    const src = `graph TD\n${'\n'.repeat(200_000)}x`;
    const start = performance.now();
    formatText(src, { path: 'x.mmd' });
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
