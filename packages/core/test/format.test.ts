import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FMT_OFF_DIRECTIVE,
  FORMAT_SKIP_REASONS,
  formatBlockBody,
  formatText,
  formatTextWithReport,
} from '../src/format.js';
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
    [
      'a class body closed mid-line',
      lines('classDiagram', 'class A {', '+x }'),
    ],
    ['a stray class brace', lines('classDiagram', 'class A', '}')],
    ['a block closed mid-line', lines('block-beta', 'block', 'a end')],
    ['a block opened mid-line', lines('block-beta', 'a block', 'b', 'end')],
  ])('returns the body unchanged for %s', (_name, input) => {
    expect(formatBlockBody(input)).toBe(input);
  });

  it.each([
    ['kanban', lines('kanban', '  Todo', '    t1[Write docs]')],
    ['mindmap', lines('mindmap', '  root', '    child')],
    ['treeView-beta', lines('treeView-beta', '    "root"', '        "src"')],
    ['timeline', lines('timeline', '  title Day  ', '', '', '  2024 : a  ')],
    ['ishikawa', lines('ishikawa', '  Effect  ', '', '', '    Cause  ')],
    ['misplaced frontmatter', lines('', '---', 'title: x', '---', 'graph TD')],
  ])('passes %s through untouched', (_name, input) => {
    expect(formatBlockBody(input)).toBe(input);
  });

  it.each([
    ['an index', 'linkStyle 0 stroke:#f00  '],
    ['default', 'linkStyle default stroke:#f00\t'],
  ])('keeps the trailing whitespace of a linkStyle with %s', (_, stmt) => {
    const input = lines('flowchart TD', 'A --> B', stmt);
    expect(formatBlockBody(input)).toBe(
      lines('flowchart TD', '    A --> B', `    ${stmt}`),
    );
  });

  // mermaid reads trailing whitespace after a subgraph header: `subgraph S `
  // gets a generated id rather than S, and `subgraph S [T] ` fails to parse.
  it.each([
    ['a bare id', 'subgraph S  '],
    ['a tab', 'subgraph S\t'],
    ['a quoted title', 'subgraph "S" '],
    ['an id and title', 'subgraph S [T]  '],
  ])(
    'keeps the trailing whitespace of a subgraph header with %s',
    (_, header) => {
      const input = lines(
        'flowchart TD',
        `  ${header}`,
        'A  ',
        'end',
        'B --> S',
      );
      expect(formatBlockBody(input)).toBe(
        lines(
          'flowchart TD',
          `    ${header}`,
          '        A',
          '    end',
          '    B --> S',
        ),
      );
    },
  );

  it('indents class bodies and namespaces by braces', () => {
    const input = lines(
      'classDiagram',
      'namespace Zoo {',
      'class Animal {',
      '      <<abstract>>',
      '+String name',
      '}',
      '  class Duck { +swim() }',
      '}',
      'Animal <|-- Duck',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'classDiagram',
        '    namespace Zoo {',
        '        class Animal {',
        '            <<abstract>>',
        '            +String name',
        '        }',
        '        class Duck { +swim() }',
        '    }',
        '    Animal <|-- Duck',
      ),
    );
  });

  it('keeps the trailing whitespace of a class style line', () => {
    const input = lines('classDiagram', 'class A  ', '  style A fill:#f00  ');
    expect(formatBlockBody(input)).toBe(
      lines('classDiagram', '    class A', '    style A fill:#f00  '),
    );
  });

  it('indents block-beta blocks by nesting', () => {
    const input = lines(
      'block-beta',
      'columns 3',
      'block:group:2',
      'a["the end"] b',
      '      block',
      'c',
      'end',
      'end',
      'blockArrow<["x"]>(right)',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'block-beta',
        '    columns 3',
        '    block:group:2',
        '        a["the end"] b',
        '        block',
        '            c',
        '        end',
        '    end',
        '    blockArrow<["x"]>(right)',
      ),
    );
  });

  it('indents ER entity bodies and keeps the tail of classDef and style', () => {
    const input = lines(
      'erDiagram',
      'CUSTOMER {',
      '  string name PK "the  name"  ',
      '}',
      '  A { string x }',
      'classDef big fill:#f9f  ',
      '   style A fill:#ccc ',
      'class A big  ',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'erDiagram',
        '    CUSTOMER {',
        '        string name PK "the  name"',
        '    }',
        '    A { string x }',
        '    classDef big fill:#f9f  ',
        '    style A fill:#ccc ',
        '    class A big',
      ),
    );
  });

  it('indents C4 boundaries and keeps the tail of a title', () => {
    const input = lines(
      'C4Context',
      'title System  Context  ',
      'Enterprise_Boundary(b0, "Bank") {',
      'System_Boundary(b1, "Inner"){',
      '      System(a, "A")  ',
      '}',
      '}',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'C4Context',
        '    title System  Context  ',
        '    Enterprise_Boundary(b0, "Bank") {',
        '        System_Boundary(b1, "Inner"){',
        '            System(a, "A")',
        '        }',
        '    }',
      ),
    );
  });

  it('indents requirement and element bodies', () => {
    const input = lines(
      'requirementDiagram',
      'requirement r {',
      'id: 1',
      '      text: the  text  ',
      '}',
      '  element e {',
      'type: t',
      '}',
      'e - satisfies -> r',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'requirementDiagram',
        '    requirement r {',
        '        id: 1',
        '        text: the  text',
        '    }',
        '    element e {',
        '        type: t',
        '    }',
        '    e - satisfies -> r',
      ),
    );
  });

  it.each([
    ['pie', lines('pie showData  ', '  title Pets ', '', '', '  "Dogs" : 3\t')],
    ['gitGraph', lines('gitGraph  ', '  commit  ', '', '', '    branch b  ')],
    [
      'quadrantChart',
      lines('quadrantChart', '  title T  ', '', '', '  A: [0.1, 0.2]  '),
    ],
    ['xychart', lines('xychart', '  title "T"  ', '', '', '  bar [1, 2]  ')],
    [
      'xychart-beta',
      lines('xychart-beta', '  x-axis [a]  ', '', '', '  line [1]  '),
    ],
    ['sankey', lines('sankey', 'A,B,10  ', '', '', 'B,C,5\t')],
    ['sankey-beta', lines('sankey-beta', 'A,B,10  ', '', '', 'B,C,5 ')],
    ['packet', lines('packet', '  0-7: "a"  ', '', '', '  8-15: "b"  ')],
    ['packet-beta', lines('packet-beta', '0-7: "a"  ', '', '', '+8: "b"  ')],
    [
      'architecture-beta',
      lines(
        'architecture-beta',
        '  service a(server)[A]  ',
        '',
        '',
        'a:L -- R:a ',
      ),
    ],
    [
      'radar-beta',
      lines('radar-beta', '  axis a, b, c  ', '', '', '  curve x{1, 2, 3} '),
    ],
    [
      'gantt',
      lines('gantt', '  A task :a1, 2014-01-01, 3d  ', '', '', '  B :2d\t'),
    ],
    [
      'journey',
      lines('journey', '  Make tea: 5: Me  ', '', '', '    Sit: 3: Me '),
    ],
  ])('trims and collapses %s without re-indenting', (_name, input) => {
    const lines = input.split('\n');
    expect(formatBlockBody(input)).toBe(
      [lines[0], lines[1], '', lines[4]].map((l) => l.trimEnd()).join('\n'),
    );
  });

  it('drops blank lines at either end of a type it does not re-indent', () => {
    expect(formatBlockBody(lines('', '  ', 'pie', '"a" : 1', '', '\t'))).toBe(
      lines('pie', '"a" : 1'),
    );
  });

  it('keeps the indentation of a type it does not re-indent, even if mixed', () => {
    const input = lines('gitGraph', 'commit', '\t  branch b', '        commit');
    expect(formatBlockBody(input)).toBe(input);
  });

  // gantt and journey read these keywords' arguments to the end of the line,
  // trailing whitespace and all, into the render.
  it.each([
    'title A Gantt Diagram  ',
    'TITLE upper  ',
    'section Section ',
    'dateFormat YYYY-MM-DD ',
    'axisFormat %m/%d  ',
    'tickInterval 1week ',
    'includes 2014-01-02 ',
    'excludes weekends\t',
    'todayMarker off  ',
    'accDescription text ',
  ])('keeps the trailing whitespace of gantt %j', (stmt) => {
    const input = lines('gantt', `  ${stmt}`, '  A task :a1, 2014-01-01, 3d  ');
    expect(formatBlockBody(input)).toBe(
      lines('gantt', `  ${stmt}`, '  A task :a1, 2014-01-01, 3d'),
    );
  });

  it.each(['title My working day  ', 'section Go to work\t'])(
    'keeps the trailing whitespace of journey %j',
    (stmt) => {
      const input = lines('journey', stmt, '  Make tea: 5: Me  ');
      expect(formatBlockBody(input)).toBe(
        lines('journey', stmt, '  Make tea: 5: Me'),
      );
    },
  );

  it('leaves a multi-line quoted field alone in a type it does not re-indent', () => {
    const input = lines('sankey-beta', '"multi  ', 'line  ",B,10  ', 'B,C,5  ');
    expect(formatBlockBody(input)).toBe(
      lines('sankey-beta', '"multi  ', 'line  ",B,10  ', 'B,C,5'),
    );
  });

  it('keeps frontmatter and honors the off directive in a type it does not re-indent', () => {
    expect(
      formatBlockBody(lines('---', 'title: t  ', '---', 'pie  ', '"a" : 1  ')),
    ).toBe(lines('---', 'title: t  ', '---', 'pie', '"a" : 1'));
    const off = lines('pie  ', '%% mermaid-lint-fmt: off', '"a" : 1  ');
    expect(formatBlockBody(off)).toBe(off);
    expect(formatTextWithReport(off, { path: 'a.mmd' }).skipped).toEqual([
      { line: 1, reason: 'disabled' },
    ]);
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
describe('formatTextWithReport', () => {
  const md = (...body: string[]) =>
    lines('# Doc', '', '```mermaid', ...body, '```', '');

  it.each([
    ['an end with nothing open', ['flowchart TD', 'A --> B', 'end']],
    ['a subgraph never closed', ['flowchart TD', 'subgraph S', 'A']],
    ['an else outside alt', ['sequenceDiagram', 'else x', 'A->>B: m']],
    ['a state note never ended', ['stateDiagram-v2', 'note left of A', 'x']],
  ])('reports unbalanced-blocks for %s', (_name, body) => {
    const src = md(...body);
    expect(formatTextWithReport(src)).toMatchObject({
      text: src,
      skipped: [{ line: 3, reason: 'unbalanced-blocks' }],
      changes: [],
    });
  });

  it('reports inline-block for a block-beta end sharing a line', () => {
    const src = md('block-beta', 'block', 'a end');
    expect(formatTextWithReport(src)).toMatchObject({
      text: src,
      skipped: [{ line: 3, reason: 'inline-block' }],
      changes: [],
    });
  });

  describe('the mermaid-lint-fmt: off directive', () => {
    it('leaves a fenced diagram byte for byte and reports it disabled', () => {
      const src = lines(
        '```mermaid',
        'flowchart TD',
        '%% mermaid-lint-fmt: off',
        'subgraph S',
        '      A --> B   ',
        'end',
        '',
        '',
        '```',
        '',
        '```mermaid',
        'flowchart TD',
        'subgraph T',
        'C --> D',
        'end',
        '```',
        '',
      );
      const report = formatTextWithReport(src);
      expect(report.skipped).toEqual([{ line: 1, reason: 'disabled' }]);
      expect(report.diagrams).toBe(2);
      expect(report.formatted).toBe(1);
      expect(report.text.split('\n').slice(0, 9)).toEqual(
        src.split('\n').slice(0, 9),
      );
      expect(report.text).toContain('    subgraph T\n        C --> D\n    end');
    });

    it('applies to a .mmd file, wherever the line sits', () => {
      const src =
        'sequenceDiagram\nloop x\nA->>B: m\nend\n%% mermaid-lint-fmt: off -- hand-tuned\n';
      expect(formatTextWithReport(src, { path: 'a.mmd' })).toMatchObject({
        text: src,
        skipped: [{ line: 1, reason: 'disabled' }],
        formatted: 0,
        changes: [],
      });
    });

    it('wins over a reason the block would otherwise be declined for', () => {
      const src = lines(
        '```mermaid',
        'flowchart TD',
        '%% mermaid-lint-fmt: off',
        'end',
        '```',
      );
      expect(formatTextWithReport(src).skipped).toEqual([
        { line: 1, reason: 'disabled' },
      ]);
    });

    it('is honored by formatBlockBody and formatText', () => {
      const body =
        'flowchart TD\n  %%   mermaid-lint-fmt :off\nsubgraph S\nA\nend';
      expect(formatBlockBody(body)).toBe(body);
      const md = `\`\`\`mermaid\n${body}\n\`\`\`\n`;
      expect(formatText(md)).toBe(md);
    });

    it('is not reported for a type fmt does not lay out', () => {
      const src = lines(
        '```mermaid',
        'mindmap',
        '%% mermaid-lint-fmt: off',
        '  root',
        '```',
      );
      expect(formatTextWithReport(src).skipped).toEqual([]);
    });

    it.each([
      '%% mermaid-lint-fmt: on',
      '%% mermaid-lint-fmt: offset',
      '%% mermaid-lint-fmt',
      'A --> B %% mermaid-lint-fmt: off',
    ])('ignores %j', (line) => {
      const src = lines(
        '```mermaid',
        'flowchart TD',
        line,
        'subgraph S',
        'A',
        'end',
        '```',
      );
      const report = formatTextWithReport(src);
      expect(report.skipped).toEqual([]);
      expect(report.text).toContain('    A');
    });

    it('has a message for the CLI and MCP', () => {
      expect(FORMAT_SKIP_REASONS.disabled).toContain(FMT_OFF_DIRECTIVE);
    });
  });

  it('reports open-string for a stray quote', () => {
    const src = md('sequenceDiagram', 'A->>B: say "hi', 'B->>A: ok');
    expect(formatTextWithReport(src).skipped).toEqual([
      { line: 3, reason: 'open-string' },
    ]);
  });

  it("reports fence-indent for a line without the fence's indentation", () => {
    const src = lines('- item', '  ```mermaid', '  graph TD', 'A-->B', '  ```');
    expect(formatTextWithReport(src)).toMatchObject({
      text: src,
      skipped: [{ line: 2, reason: 'fence-indent' }],
      changes: [],
    });
  });

  it('reports mixed-line-endings in a fenced block and a .mmd file', () => {
    const src = '```mermaid\r\ngraph TD\nA-->B\r\n```\n';
    expect(formatTextWithReport(src)).toMatchObject({
      text: src,
      skipped: [{ line: 1, reason: 'mixed-line-endings' }],
      changes: [],
    });
    const mmd = 'graph TD\r\nA-->B\n';
    expect(formatTextWithReport(mmd, { path: 'a.mmd' })).toMatchObject({
      text: mmd,
      skipped: [{ line: 1, reason: 'mixed-line-endings' }],
      changes: [],
    });
  });

  it('reports unclosed-fence', () => {
    const src = lines('text', '```mermaid', 'graph TD', 'A-->B', '');
    expect(formatTextWithReport(src)).toMatchObject({
      text: src,
      skipped: [{ line: 2, reason: 'unclosed-fence' }],
      changes: [],
    });
  });

  it('reports a .mmd file at line 1', () => {
    const src = 'flowchart TD\nA --> B\nend\n';
    expect(formatTextWithReport(src, { path: 'a.mmd' }).skipped).toEqual([
      { line: 1, reason: 'unbalanced-blocks' },
    ]);
  });

  it('lists skips in document order and still formats the other blocks', () => {
    const src = lines(
      '```mermaid',
      'graph TD',
      'end',
      '```',
      '```mermaid',
      'graph TD',
      'A-->B',
      '```',
      '```mermaid',
      'graph TD',
      'A["x',
      '```',
    );
    const report = formatTextWithReport(src);
    expect(report.skipped).toEqual([
      { line: 1, reason: 'unbalanced-blocks' },
      { line: 9, reason: 'open-string' },
    ]);
    expect(report.text).toBe(formatText(src));
    expect(report.text).toContain('\n    A-->B\n');
  });

  it.each([
    ['an unbalanced pie', md('pie', 'end')],
    ['a mindmap with mixed line endings', '```mermaid\r\nmindmap\n  a\r\n```'],
    ['an unclosed kanban fence', lines('```mermaid', 'kanban', '  Todo')],
    [
      'a timeline lacking the indent',
      lines('  ```mermaid', 'timeline', '  ```'),
    ],
    ['a formatted diagram', md('graph TD', '    A-->B')],
    ['an empty block', md()],
  ])('reports nothing for %s', (_name, src) => {
    expect(formatTextWithReport(src).skipped).toEqual([]);
  });

  it('counts the Mermaid blocks found and the ones it changed', () => {
    const src = lines(
      '```mermaid',
      'graph TD',
      'A-->B',
      '```',
      '```mermaid',
      'graph TD',
      '    A-->B',
      '```',
      '```mermaid',
      'graph TD',
      'end',
      '```',
      '```mermaid',
      'pie',
      '```',
      '```js',
      'x',
      '```',
      '```mermaid',
      'graph TD',
    );
    expect(formatTextWithReport(src)).toMatchObject({
      diagrams: 5,
      formatted: 1,
    });
    expect(formatTextWithReport('# none\n')).toMatchObject({
      diagrams: 0,
      formatted: 0,
    });
    expect(formatTextWithReport(src, { fences: [] })).toMatchObject({
      diagrams: 0,
      formatted: 0,
    });
  });

  it('counts a .mmd file as one diagram', () => {
    const mmd = (text: string) => formatTextWithReport(text, { path: 'a.mmd' });
    expect(mmd('graph TD\nA-->B\n')).toMatchObject({
      diagrams: 1,
      formatted: 1,
    });
    expect(mmd('graph TD\n    A-->B\n')).toMatchObject({
      diagrams: 1,
      formatted: 0,
    });
    expect(mmd('graph TD\nend\n')).toMatchObject({ diagrams: 1, formatted: 0 });
    expect(mmd('')).toMatchObject({ diagrams: 1, formatted: 0 });
  });
});

/** `src` with each of `changes` applied, last first, as an editor would. */
function applyChanges(
  src: string,
  changes: ReturnType<typeof formatTextWithReport>['changes'],
): string {
  const out = src.split('\n');
  for (const c of [...changes].reverse()) {
    out.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...c.lines);
  }
  return out.join('\n');
}

describe('formatTextWithReport changes', () => {
  it('gives one run per changed block, in input lines, as blocks shrink', () => {
    const src = lines(
      '# Doc', //                       1
      '```mermaid', //                  2
      'flowchart TD', //                3
      'subgraph S', //                  4
      '', //                            5
      '', //                            6
      'A-->B', //                       7
      'end', //                         8
      '```', //                         9
      '```mermaid', //                 10
      'graph TD', //                   11
      '    A-->B', //                  12
      '```', //                        13
      '~~~mermaid', //                 14
      'sequenceDiagram', //            15
      'loop x', //                     16
      'A->>B: m', //                   17
      'end', //                        18
      '~~~', //                        19
      '',
    );
    const report = formatTextWithReport(src);
    expect(report.changes).toEqual([
      {
        startLine: 4,
        endLine: 8,
        formattedStartLine: 4,
        lines: ['    subgraph S', '', '        A-->B', '    end'],
      },
      {
        startLine: 16,
        endLine: 18,
        formattedStartLine: 15,
        lines: ['    loop x', '        A->>B: m', '    end'],
      },
    ]);
    expect(applyChanges(src, report.changes)).toBe(report.text);
  });

  it('gives a run with no lines when only blank lines go', () => {
    const src = lines('```mermaid', 'graph TD', '', '', '    A', '```');
    const report = formatTextWithReport(src);
    expect(report.changes).toEqual([
      { startLine: 4, endLine: 4, formattedStartLine: 4, lines: [] },
    ]);
    expect(applyChanges(src, report.changes)).toBe(report.text);
  });

  it('gives one run for a .mmd file, keeping CRLF', () => {
    const src = 'graph TD\r\nsubgraph S\r\nA\r\nend\r\n\r\n\r\n';
    const report = formatTextWithReport(src, { path: 'a.mmd' });
    expect(report.changes).toEqual([
      {
        startLine: 2,
        endLine: 6,
        formattedStartLine: 2,
        lines: ['    subgraph S\r', '        A\r', '    end\r'],
      },
    ]);
    expect(applyChanges(src, report.changes)).toBe(report.text);
  });

  it('is empty when nothing changed or a block was skipped', () => {
    expect(formatTextWithReport('graph TD\n    A\n').changes).toEqual([]);
    expect(
      formatTextWithReport('graph TD\n    A\n', { path: 'a.mmd' }).changes,
    ).toEqual([]);
    expect(
      formatTextWithReport('```mermaid\ngraph TD\nend\n```\n').changes,
    ).toEqual([]);
  });
});

describe('formatter invariants', () => {
  // The parity fixtures, plus fixtures/format: diagrams written to exercise
  // the formatter's own constructs in each type it lays out.
  const fixtures = ['fixtures/parity/valid', 'fixtures/format'].flatMap((d) => {
    const dir = join(import.meta.dirname, d);
    return readdirSync(dir)
      .filter((f) => f.endsWith('.mmd'))
      .map((f) => [f, readFileSync(join(dir, f), 'utf8').replace(/\n+$/, '')]);
  });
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

  it.each(cases)('%s: changes rebuild the formatted text', (_name, body) => {
    const src = `# Doc\n\n\`\`\`mermaid\n${body}\n\`\`\`\n\n~~~mermaid\n${body}\n~~~\n`;
    const report = formatTextWithReport(src);
    expect(applyChanges(src, report.changes)).toBe(report.text);
    const mmd = formatTextWithReport(`${body}\n`, { path: 'a.mmd' });
    expect(applyChanges(`${body}\n`, mmd.changes)).toBe(mmd.text);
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

describe('formatText and a mermaid fence inside another fence', () => {
  it('leaves the quoted diagram alone and lays out the real one after it', () => {
    const quoted = '````text\n```mermaid\nflowchart LR\nA --> B\n```\n````\n';
    const input = `${quoted}\n\`\`\`mermaid\nflowchart LR\nA --> B\n\`\`\`\n`;
    expect(formatText(input)).toBe(
      `${quoted}\n\`\`\`mermaid\nflowchart LR\n    A --> B\n\`\`\`\n`,
    );
  });

  it('leaves a diagram quoted in a tilde fence alone', () => {
    const input = '~~~~md\n```mermaid\nflowchart LR\nA --> B\n```\n~~~~\n';
    expect(formatText(input)).toBe(input);
  });
});
