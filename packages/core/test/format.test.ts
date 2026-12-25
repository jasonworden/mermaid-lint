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
      '  A["two  spaces"] --> B[ padded ]',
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
    ['venn-beta', lines('venn-beta', '  set A', '    text t1')],
    ['eventmodeling', lines('eventmodeling', '  tf 01 scn Start', '')],
    ['railroad-beta', lines('railroad-beta', 'a ::= "x"', '    | "y"  ')],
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
      const input = lines('flowchart TD', `  ${header}`, 'A', 'end', 'B --> S');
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

  // The flowchart lexer reads a style list's whitespace with the line break
  // in it: `fill:#f00, ` runs on into the next line, where `fill:#f00,` ends
  // the statement and fails to parse. So every flowchart line keeps its tail.
  it.each([
    ['flowchart-elk LR', 'classDef c fill:#f00, ', 'class A c'],
    ['swimlane-beta', 'classDef c fill:#f00, ', 'class A c'],
    ['swimlane-beta', 'style A fill:#f00, ', 'A --> B'],
    ['flowchart LR', 'classDef c fill:#f00, ', 'class A c'],
    ['graph TD', 'style A fill:#f00,\t', 'A --> B'],
  ])(
    'keeps the tail of a %s style list continued on the next line',
    (header, stmt, last) => {
      const input = lines(
        header,
        '  A',
        `  ${stmt}`,
        '  stroke:#0f0',
        `  ${last}`,
      );
      expect(formatBlockBody(input)).toBe(
        lines(header, '    A', `    ${stmt}`, '    stroke:#0f0', `    ${last}`),
      );
    },
  );

  it.each([
    'flowchart-elk LR\n  A\n  classDef c fill:#f00, \n  stroke:#0f0\n  class A c',
    'swimlane-beta\n  a\n  style a fill:#f00, \n  stroke:#0f0',
    'flowchart LR\n  A --> B\n  classDef c fill:#f00, \n  stroke:#0f0',
  ])('keeps %j valid', async (input) => {
    expect((await validateWithMermaidJS(input)).ok).toBe(true);
    expect((await validateWithMermaidJS(formatBlockBody(input))).ok).toBe(true);
  });

  it('keeps the tail of every flowchart line', () => {
    const input = lines('flowchart TD', 'A --> B  ', '  click A cb\t', 'B');
    expect(formatBlockBody(input)).toBe(
      lines('flowchart TD', '    A --> B  ', '    click A cb\t', '    B'),
    );
  });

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

  // Text that runs on into the next line is a region: its lines keep their
  // indentation, which is part of the text mermaid reads.
  it.each([
    ['classDiagram\n  class `Animal \n      Class!`\n  A', 2],
    ['classDiagram\n  class Square~ \n      Shape~\n  A', 2],
    ['classDiagram\n  class A\n  click A call cb \n      ()', 3],
    ['flowchart LR\n  A\n  click A call cb \n      ()', 3],
    ['flowchart LR\n  subgraph S[foo \n      bar]\n  A\n  end', 2],
    ['flowchart LR\n  subgraph click \n      me\n  A\n  end', 2],
    ['pie\n  "<b class=" \n      x">A</b>":1', 2],
    ['flowchart LR\n  A[a\n      b]\n  B', 2],
    ['flowchart TB\n  A@{\n      label: x\n  }', 2],
    ['flowchart LR\n  A\n  click A\n      cb', 3],
    ['flowchart LR\n  A\n  style A fill:red click ""\n      x', 3],
    ['flowchart LR\n  subgraph 1click me\n      A\n  end', 2],
    ['flowchart LR\n  subgraph Front end\n      A\n  end', 2],
    ['usecase-beta\n  A <<\n      Human>>', 2],
    // A `click` the lexer reads on past its line keeps the rest as written.
    ['flowchart LR\n  A\n  click\n    A call c\n%% c\nb()', 5],
    ['flowchart LR\n  A\n  click A call f(a\n    b)\n C', 4],
    ['flowchart TD\n  subgraph click\n    me\n \nend', 3],
    ['flowchart LR\n  subgraph Handle click\n    events\n    A\n  end', 3],
    ['agentflow-beta TB\n  flow "First" click\n    A\n  B\n  end', 3],
    ['agentflow-beta TB\n  flow "\n    First" click A\n  B\n  end', 3],
    ['gantt\n  a : a1, 2014-01-01, 3d\n  click\n    a1 call cb(\n  "x")', 4],
    // A directive left open after text, inside a YAML block.
    ['pie\n"A":---\nx: y\n-%%{init:\n  {}}%%--\n1', 3],
    ['radar-beta\n---\nx\n--%%{\n  init:{}}%%-\naxis A', 3],
    // A directive spanning lines inside an accDescr block.
    [
      'swimlane-beta\nsubgraph S\n  accDescr {\n  a\n  %%{init:\n    {}}%%\n  b\n  }\nend',
      6,
    ],
    // An HTML tag left open, even in a comment.
    ['gitGraph\n  %% <b\n  commit msg:"class="\n    x">M</b>"', 3],
    ['quadrantChart\n  title <a\n  "b="\n    c">d": [0.1, 0.2]', 3],
    // A keyword with no argument ending a line after other text.
    ['gantt title\n      T', 1],
    ['gantt\n  ti%%{init: {}}%%tle\n      T', 2],
    ['gantt\n  weekday monday title\n      T', 2],
    ['gantt\n  accDescr { style:#x } ti;tle\n      T', 2],
    ['journey\n  accDescr {\n    a\n  }title\n      T', 4],
    ['timeline TD title\n      T', 1],
    // A Markdown string runs to its closing backtick and quote.
    ['usecase\n  actor R("`*R*` \n  ")\nL("x")\n  R --> L', 3],
  ])('keeps the text of %j that runs on past a line', (input, line) => {
    expect(formatBlockBody(input).split('\n')[line]).toBe(
      input.split('\n')[line],
    );
  });

  // mermaid 13 accepts each of these keywords without `-beta` too; the two
  // spellings name one type, so they get one layout.
  it.each([
    ['swimlane', ' LR\nsubgraph S\na --> b  \nend'],
    ['block', '\ncolumns 2\nblock:g\na b\nend'],
    ['cynefin', '\ncomplex\n"Probe"  \nclear\n"Do"'],
    ['agentflow', ' TB\nflow F\nA --> B\nend'],
    ['usecase', '\nactor U\nU --> Login  '],
    ['wardley', '\ntitle T  \ncomponent A [0.1, 0.2]'],
    ['packet', '\n0-7: "a"  \n\n\n8-15: "b"'],
    ['architecture', '\ngroup g(cloud)[G]\nservice a(server)[A] in g  '],
    ['radar', '\naxis A, B, C\ncurve c{1, 2, 3}  '],
    ['xychart', '\nx-axis [a, b]\n\n\nline [1, 2]'],
    ['sankey', '\n\nA,B,1\n\n\nB,C,2'],
  ])('lays out %s and its -beta spelling alike', async (keyword, rest) => {
    const plain = `${keyword}${rest}`;
    const beta = `${keyword}-beta${rest}`;
    expect((await validateWithMermaidJS(plain)).ok).toBe(true);
    expect(formatBlockBody(plain)).toBe(
      formatBlockBody(beta).replace(`${keyword}-beta`, keyword),
    );
    expect(formatBlockBody(beta)).not.toBe(beta);
  });

  // Each of these changes what mermaid reads once the line moves.
  it.each([
    ['flowchart LR\nA\n  style A direction TB', 2],
    ['agentflow-beta TB\n  connector C["direction LR"]', 1],
    ['sankey\n   \na,b,1', 1],
    ['gantt\ntitle T\n \n\t%%{ }%%', 2],
    ['xychart\nx-axis A; line [1]\n %%\ntitle Q1', 2],
  ])('keeps that line of %j as written', (input, line) => {
    expect(formatBlockBody(input).split('\n')[line]).toBe(
      input.split('\n')[line],
    );
  });

  it('keeps the trailing whitespace of every class line', () => {
    const input = lines('classDiagram', 'class A  ', '  style A fill:#f00  ');
    expect(formatBlockBody(input)).toBe(
      lines('classDiagram', '    class A  ', '    style A fill:#f00  '),
    );
  });

  // In these lexers a blank before a line break lets a statement run on into
  // the next line, where the line break alone ends it; trimming the blank
  // fails a valid diagram, and in sequence it can make an invalid one parse.
  it.each([
    'stateDiagram-v2\n  A --> \n  B',
    'stateDiagram-v2\n  A --> B : \n  label next',
    'stateDiagram-v2\n  A : \n  desc',
    'stateDiagram-v2\n  [*] --> \n  A',
    'stateDiagram-v2\n  note right of A : \n  text',
    'stateDiagram\n  A -->\t\n  B',
    'classDiagram\n  A --> B : \n  label',
    'erDiagram\n  A ||--|| B : \n  label',
    'erDiagram\n  A\n  classDef c fill:#f00, \n  stroke:#0f0',
    'sequenceDiagram\n  A->> \n  B: hi',
    'sequenceDiagram\n  Note over \n  A: hi',
    'sequenceDiagram\n  title \n  T',
    'sequenceDiagram\n  participant A@{ "type" : "database" } \n  A->>A: m',
    'requirementDiagram\n  requirement r {\n  id: \n  1\n  }',
    'requirementDiagram\n  element e {\n  type: t\n  }\n  requirement r {\n  id: 1\n  }\n  e - \n  satisfies -> r',
    'usecase-beta\n  %% \n  comment\n  A',
    'gitGraph\n  %%{}%% \n  commit',
    'zenuml\n  if(x \n    is big) {\n    A->B: m\n  }',
  ])('keeps the tail and the verdict of %j', async (input) => {
    const out = formatBlockBody(input);
    const tails = (t: string) =>
      t.split('\n').map((l) => /[ \t]*$/.exec(l)?.[0]);
    expect(tails(out)).toEqual(tails(input));
    expect((await validateWithMermaidJS(out)).ok).toBe(
      (await validateWithMermaidJS(input)).ok,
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

  it('indents ER entity bodies and keeps every tail', () => {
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
        '        string name PK "the  name"  ',
        '    }',
        '    A { string x }',
        '    classDef big fill:#f9f  ',
        '    style A fill:#ccc ',
        '    class A big  ',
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

  it('indents requirement and element bodies and keeps every tail', () => {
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
        '        text: the  text  ',
        '    }',
        '    element e {',
        '        type: t',
        '    }',
        '    e - satisfies -> r',
      ),
    );
  });

  it.each([
    [
      'pie',
      lines('pie showData  ', '  title Pets ', '', '', '  "Dogs" : 3\t'),
      lines('pie showData', '    title Pets', '', '    "Dogs" : 3'),
    ],
    [
      'gitGraph',
      lines('gitGraph  ', '  commit  ', '', '', '    branch b  '),
      lines('gitGraph', '    commit', '', '    branch b'),
    ],
    [
      'packet',
      lines('packet', '  0-7: "a"  ', '', '', '  8-15: "b"  '),
      lines('packet', '    0-7: "a"', '', '    8-15: "b"'),
    ],
    [
      'packet-beta',
      lines('packet-beta', '0-7: "a"  ', '', '', '+8: "b"  '),
      lines('packet-beta', '    0-7: "a"', '', '    +8: "b"'),
    ],
    [
      'architecture-beta',
      lines(
        'architecture-beta',
        'service a(server)[A]  ',
        '',
        '',
        'a:L -- R:a ',
      ),
      lines(
        'architecture-beta',
        '    service a(server)[A]',
        '',
        '    a:L -- R:a',
      ),
    ],
    [
      'radar-beta',
      lines('radar-beta', '  axis a, b, c  ', '', '', '  curve x{1, 2, 3} '),
      lines('radar-beta', '    axis a, b, c', '', '    curve x{1, 2, 3}'),
    ],
    ['info', lines('info', 'showInfo  '), lines('info', '    showInfo')],
    [
      'wardley-beta',
      lines('wardley-beta', 'title Map ', 'component A [0.4, 0.6]  '),
      lines('wardley-beta', '    title Map', '    component A [0.4, 0.6]'),
    ],
    [
      'usecase-beta',
      lines('usecase-beta', 'actor User  ', '', '', 'User --> Login'),
      lines('usecase-beta', '    actor User', '', '    User --> Login'),
    ],
    [
      'swimlane-beta',
      lines('swimlane-beta', 'subgraph A', 'a --> b', 'end'),
      lines('swimlane-beta', '    subgraph A', '        a --> b', '    end'),
    ],
  ])('indents %s one level under its header and trims', (_name, input, out) => {
    expect(formatBlockBody(input)).toBe(out);
  });

  // These lexers read trailing whitespace in too many places to list (a
  // gantt task `A : `, a quadrant point `A:::c `, an xychart `line `), so
  // every line keeps its tail; xychart keeps its blank-line runs whole too.
  it.each([
    [
      'gantt',
      lines('gantt', '  A task :a1, 2014-01-01, 3d  ', '', '', '  B :2d\t'),
      lines('gantt', '    A task :a1, 2014-01-01, 3d  ', '', '    B :2d\t'),
    ],
    [
      'journey',
      lines('journey', '  Make tea: 5: Me  ', '', '', '    Sit: 3: Me '),
      lines('journey', '    Make tea: 5: Me  ', '', '    Sit: 3: Me '),
    ],
    [
      'quadrantChart',
      lines('quadrantChart', '  title T  ', '', '', '  A: [0.1, 0.2]  '),
      lines('quadrantChart', '    title T  ', '', '    A: [0.1, 0.2]  '),
    ],
    [
      'xychart',
      lines('xychart', '  title "T"  ', '', '', '  bar [1, 2]  '),
      lines('xychart', '    title "T"  ', '', '', '    bar [1, 2]  '),
    ],
    [
      'xychart-beta',
      lines('xychart-beta', 'x-axis [a]  ', '', '', 'line [1]  '),
      lines('xychart-beta', '    x-axis [a]  ', '', '', '    line [1]  '),
    ],
    [
      'timeline',
      lines('timeline', '  title Day  ', '', '', '  2024 : a  '),
      lines('timeline', '    title Day  ', '', '    2024 : a  '),
    ],
    [
      'agentflow-beta',
      lines('agentflow-beta LR', 'flow f ', 'a --> b  ', 'end'),
      lines('agentflow-beta LR', '    flow f ', '        a --> b  ', '    end'),
    ],
  ])('indents %s and keeps every tail', (_name, input, out) => {
    expect(formatBlockBody(input)).toBe(out);
  });

  it('only trims sankey and collapses its blank lines', () => {
    const input = lines('sankey', 'A,B,10  ', '', '', '\t  B,C,5\t');
    expect(formatBlockBody(input)).toBe(
      lines('sankey', 'A,B,10  ', '', '\t  B,C,5\t'),
    );
    expect(
      formatBlockBody(lines('', '  ', 'sankey-beta', 'A,B,1', '', '')),
    ).toBe(lines('sankey-beta', 'A,B,1'));
  });

  it('indents gantt, journey and timeline sections one step deeper', () => {
    expect(
      formatBlockBody(
        lines(
          'gantt',
          'dateFormat YYYY-MM-DD',
          'section Design',
          'Spec :a1, 2024-01-01, 3d',
          '%% note',
          'section Build',
          'Code :after a1, 5d',
        ),
      ),
    ).toBe(
      lines(
        'gantt',
        '    dateFormat YYYY-MM-DD',
        '    section Design',
        '        Spec :a1, 2024-01-01, 3d',
        '        %% note',
        '    section Build',
        '        Code :after a1, 5d',
      ),
    );
    expect(
      formatBlockBody(
        lines('journey', 'title Day', 'section Work', 'Make tea: 5: Me'),
      ),
    ).toBe(
      lines(
        'journey',
        '    title Day',
        '    section Work',
        '        Make tea: 5: Me',
      ),
    );
    expect(
      formatBlockBody(
        lines(
          'timeline',
          'title History',
          '2002 : LinkedIn',
          'section Later',
          '2004 : Facebook',
          ': Google',
        ),
      ),
    ).toBe(
      lines(
        'timeline',
        '    title History',
        '    2002 : LinkedIn',
        '    section Later',
        '        2004 : Facebook',
        '            : Google',
      ),
    );
  });

  it('indents cynefin domain items one step deeper, transitions not', () => {
    expect(
      formatBlockBody(
        lines(
          'cynefin-beta',
          'complex',
          '"Probe"',
          "'Run a spike'",
          'clear --> chaotic : "Complacency"',
          'chaotic',
          '"Act"',
        ),
      ),
    ).toBe(
      lines(
        'cynefin-beta',
        '    complex',
        '        "Probe"',
        "        'Run a spike'",
        '    clear --> chaotic : "Complacency"',
        '    chaotic',
        '        "Act"',
      ),
    );
  });

  it('indents blocks by nesting in wardley, usecase, agentflow and zenuml', () => {
    expect(
      formatBlockBody(
        lines(
          'wardley',
          'pipeline DB {',
          'component "SQL" [0.5]',
          '}',
          'A -> DB',
        ),
      ),
    ).toBe(
      lines(
        'wardley',
        '    pipeline DB {',
        '        component "SQL" [0.5]',
        '    }',
        '    A -> DB',
      ),
    );
    expect(
      formatBlockBody(
        lines(
          'usecase',
          'systemBoundary Shop',
          'Pay("Pay")',
          'end',
          'A --> Pay',
        ),
      ),
    ).toBe(
      lines(
        'usecase',
        '    systemBoundary Shop',
        '        Pay("Pay")',
        '    end',
        '    A --> Pay',
      ),
    );
    expect(
      formatBlockBody(
        lines(
          'agentflow LR',
          'flow outer',
          'flow inner',
          'a',
          'end',
          'end',
          'global',
          'g',
          'end',
        ),
      ),
    ).toBe(
      lines(
        'agentflow LR',
        '    flow outer',
        '        flow inner',
        '            a',
        '        end',
        '    end',
        '    global',
        '        g',
        '    end',
      ),
    );
    expect(
      formatBlockBody(
        lines(
          'zenuml',
          'if(x) {',
          'A->B: m',
          '} else {',
          'B.n() {',
          'C.o()',
          '}',
          '}',
          'opt { A->B: inline }',
        ),
      ),
    ).toBe(
      lines(
        'zenuml',
        '    if(x) {',
        '        A->B: m',
        '    } else {',
        '        B.n() {',
        '            C.o()',
        '        }',
        '    }',
        '    opt { A->B: inline }',
      ),
    );
  });

  it.each([
    ['a multi-line string', lines('pie', '"multi', '   line" : 1', '"b" : 2')],
    [
      'a single-quoted string',
      lines('packet', "0-7: 'multi", "  line'", '8-15: "b"'),
    ],
    ['a radar list', lines('radar-beta', 'curve a{', '   1,', '     2', '}')],
    ['a usecase JSON body', lines('usecase', 'json P@{', '  "a": 1', '}')],
    ['agentflow metadata', lines('agentflow', 'a@{', '  shape: tool', ' }')],
    ['a zenuml block comment', lines('zenuml', '/* a', '   b */', 'A->B: m')],
    [
      'an xychart array',
      lines('xychart', 'x-axis [a,', '      b]', 'bar [1, 2]'),
    ],
  ])('keeps the lines of %s as written', (_name, input) => {
    const [header, first, ...rest] = input.split('\n');
    const out = formatBlockBody(input).split('\n');
    expect(out[0]).toBe(header);
    expect(out[1]).toBe(`    ${first}`);
    // The lines the open construct carries over stay byte for byte.
    expect(out.slice(2, 2 + rest.length - 1)).toEqual(rest.slice(0, -1));
  });

  it.each([
    [
      'a bare gantt section',
      lines('gantt', 'section', '   Spec :a1, 2024-01-01, 1d'),
      lines('gantt', '    section', '   Spec :a1, 2024-01-01, 1d'),
    ],
    [
      'a bare title before a comment',
      lines('journey', 'title', '%% c', '  Day'),
      lines('journey', '    title', '%% c', '  Day'),
    ],
    [
      'a timeline event with no text',
      lines('timeline', '2004 :', '  : b'),
      lines('timeline', '    2004 :', '  : b'),
    ],
    [
      'a gantt call with arguments over lines',
      lines('gantt', 'a : id1, 2024-01-01, 1d', 'click id1 call f(1,', '2)'),
      lines(
        'gantt',
        '    a : id1, 2024-01-01, 1d',
        '    click id1 call f(1,',
        '2)',
      ),
    ],
    [
      'an edge label over lines',
      lines('flowchart TB', 'A -- first', 'second --> B'),
      lines('flowchart TB', '    A -- first', 'second --> B'),
    ],
    [
      'a pipe label over lines',
      lines('agentflow-beta TB', 'A-->|first', 'second|B'),
      lines('agentflow-beta TB', '    A-->|first', 'second|B'),
    ],
    [
      'a statement ending in a directive',
      lines('pie', '"a" : 1%%{init: {}}%%', ' "b" : 2'),
      lines('pie', '    "a" : 1%%{init: {}}%%', ' "b" : 2'),
    ],
  ])('keeps the line after %s as written', (_name, input, out) => {
    expect(formatBlockBody(input)).toBe(out);
  });

  // A keyword ending a line reads the next line only when it starts a
  // statement. As the last word of another statement's text (a section
  // named `Section`, a title ending in `title`) it is that text, so the
  // next line is laid out as usual, wherever it was indented.
  it('lays out every gantt task under a section named Section alike', () => {
    const input = lines(
      'gantt',
      '  title A Gantt chart',
      '  dateFormat YYYY-MM-DD',
      '  section Section',
      '    A task: a1, 2026-01-01, 30d',
      '    Another task: after a1, 20d',
    );
    expect(formatBlockBody(input)).toBe(
      lines(
        'gantt',
        '    title A Gantt chart',
        '    dateFormat YYYY-MM-DD',
        '    section Section',
        '        A task: a1, 2026-01-01, 30d',
        '        Another task: after a1, 20d',
      ),
    );
  });

  it.each([
    ['a gantt section named Section', 'gantt', 'section Section', 'T :1d'],
    ['a gantt section ending in title', 'gantt', 'section Ti title', 'T :1d'],
    ['a gantt title ending in title', 'gantt', 'title Plan title', 'T :1d'],
    [
      'a gantt accTitle ending in section',
      'gantt',
      'accTitle: A section',
      'T :1d',
    ],
    [
      'a gantt todayMarker ending in title',
      'gantt',
      'todayMarker x title',
      'T :1d',
    ],
    [
      'a journey section named Section',
      'journey',
      'section Section',
      'A: 5: Me',
    ],
    [
      'a journey title ending in section',
      'journey',
      'title My section',
      'A: 5: Me',
    ],
    [
      'a timeline section named Section',
      'timeline',
      'section Section',
      '2004 : a',
    ],
    [
      'a timeline event ending in title',
      'timeline',
      '2003 : b title',
      '2004 : a',
    ],
    ['a timeline period ending in title', 'timeline', '2003 title', '2004 : a'],
  ])('lays out the line after %s as usual', (_name, header, line, next) => {
    const flush = lines(header, line, next);
    const out = formatBlockBody(flush);
    expect(out.split('\n')[2]).toMatch(/^ {4,8}\S/);
    for (const indent of ['  ', '    ', '\t', '      ']) {
      expect(formatBlockBody(lines(header, line, `${indent}${next}`))).toBe(
        out,
      );
    }
  });

  it('keeps the lines of a hidden --- block in the rule-lexer types', () => {
    const input = lines('pie', '---', 'title: Hidden', '---', '"A" : 1');
    expect(formatBlockBody(input)).toBe(
      lines('pie', '---', '    title: Hidden', '---', '    "A" : 1'),
    );
  });

  it('keeps an indented accessibility line that says direction', () => {
    const input = lines('flowchart TB', 'accDescr: x direction LR', 'A');
    expect(formatBlockBody(input)).toBe(
      lines('flowchart TB', 'accDescr: x direction LR', '    A'),
    );
  });

  it('owns only spaces and tabs: other whitespace stays', () => {
    const input = lines('usecase-beta', 'A', 'note for A \u3000note\u00a0 ');
    expect(formatBlockBody(input)).toBe(
      lines('usecase-beta', '    A', '    note for A \u3000note\u00a0'),
    );
  });

  it('declines a body with a line break mermaid reads that split does not', () => {
    for (const ch of ['\u2028', '\u2029', '\u0085', '\v', '\f', '\r']) {
      const input = lines('pie', `"a" : 1${ch}"b" : 2`, '  "c" : 3');
      expect(formatBlockBody(input)).toBe(input);
      expect(formatTextWithReport(input, { path: 'a.mmd' }).skipped).toEqual([
        { line: 1, reason: 'other-line-break' },
      ]);
    }
  });

  it('formats a body whose other line breaks are all inside strings', () => {
    for (const ch of ['\u2028', '\u2029', '\u0085', '\v', '\f', '\r']) {
      const input = lines('flowchart LR', `A["x${ch}y"] --> B`, 'B --> C');
      expect(formatBlockBody(input)).toBe(
        lines('flowchart LR', `    A["x${ch}y"] --> B`, '    B --> C'),
      );
    }
  });

  it('re-indents a flowchart line with an odd number of | outside a label', () => {
    expect(formatBlockBody(lines('flowchart LR', 'A[a|b] --> B', 'B'))).toBe(
      lines('flowchart LR', '    A[a|b] --> B', '    B'),
    );
  });

  it("declines a body that indenting would push past mermaid's maxTextSize", () => {
    const slices = Array.from({ length: 4000 }, (_, i) => `"s${i}" : 1`);
    const input = lines('pie', ...slices);
    expect(input.length).toBeLessThanOrEqual(50_000);
    expect(formatBlockBody(input)).toBe(input);
    expect(formatTextWithReport(input, { path: 'a.mmd' }).skipped).toEqual([
      { line: 1, reason: 'too-long' },
    ]);
    // A body already past the limit is laid out: mermaid rejects it either way.
    const long = lines('pie', ...slices, ...slices);
    expect(formatBlockBody(long)).not.toBe(long);
  });

  it('keeps frontmatter and honors the off directive in a newly indented type', () => {
    expect(
      formatBlockBody(lines('---', 'title: t  ', '---', 'pie  ', '"a" : 1  ')),
    ).toBe(lines('---', 'title: t  ', '---', 'pie', '    "a" : 1'));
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

describe('formatBlockBody and ids outside ASCII', () => {
  // `fmt` moves white space only; a name in another script, or a keyword
  // run on into one (`end世界` is a state, not an `end`), is left as written.
  it.each([
    [
      'flowchart TD\nsubgraph 组\n甲 --> 乙\nsubgraph 内\n丙 -.钥匙.-> 丁\nend\nend\n可见的世界A[全局 + A 自己那层]',
      'flowchart TD\n    subgraph 组\n        甲 --> 乙\n        subgraph 内\n            丙 -.钥匙.-> 丁\n        end\n    end\n    可见的世界A[全局 + A 自己那层]',
    ],
    [
      'stateDiagram-v2\nstate 复合 {\n甲 --> 乙\n}\nend世界 --> 乙',
      'stateDiagram-v2\n    state 复合 {\n        甲 --> 乙\n    }\n    end世界 --> 乙',
    ],
    [
      'sequenceDiagram\nloop 每天\n甲->>乙: 你好\nend\nузел->>café: 再见',
      'sequenceDiagram\n    loop 每天\n        甲->>乙: 你好\n    end\n    узел->>café: 再见',
    ],
    [
      'classDiagram\nclass ノード {\n+跑()\n}\nノード <|-- 노드',
      'classDiagram\n    class ノード {\n        +跑()\n    }\n    ノード <|-- 노드',
    ],
    [
      'erDiagram\n甲 {\nstring 名\n}\n甲 ||--o{ 乙 : has',
      'erDiagram\n    甲 {\n        string 名\n    }\n    甲 ||--o{ 乙 : has',
    ],
  ])('indents %j and keeps every name', async (input, want) => {
    expect(await validateWithMermaidJS(input)).toEqual({ ok: true });
    const out = formatBlockBody(input);
    expect(out).toBe(want);
    expect(await validateWithMermaidJS(out)).toEqual({ ok: true });
    expect(formatBlockBody(out)).toBe(out);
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

  it('lays out the newly indented types in a list-item fence and with CRLF', () => {
    const src = lines(
      '- Plan:',
      '',
      '  ```mermaid',
      '  gantt',
      '  section Build',
      '  Code :a1, 2024-01-01, 3d  ',
      '',
      '',
      '  Test :after a1, 1d',
      '  ```',
      '',
    );
    expect(formatText(src)).toBe(
      lines(
        '- Plan:',
        '',
        '  ```mermaid',
        '  gantt',
        '      section Build',
        '          Code :a1, 2024-01-01, 3d  ',
        '',
        '          Test :after a1, 1d',
        '  ```',
        '',
      ),
    );
    const crlf = '```mermaid\r\ntimeline\r\nsection S\r\n2004 : a\r\n```\r\n';
    expect(formatText(crlf)).toBe(
      '```mermaid\r\ntimeline\r\n    section S\r\n        2004 : a\r\n```\r\n',
    );
    expect(
      formatText('zenuml\r\nif(x) {\r\nA->B: m\r\n}\r\n', { path: 'a.mmd' }),
    ).toBe('zenuml\r\n    if(x) {\r\n        A->B: m\r\n    }\r\n');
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
    ['a mindmap lacking the indent', lines('  ```mermaid', 'mindmap', '  ```')],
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

  // The layout is the formatter's own: reindenting the input, flush, two
  // spaces deeper or staggered, gives one formatted text, and formatting it
  // again changes nothing. Text the formatter keeps as written is the
  // exception, so a fixture holding some is left out, with what it holds.
  const KEPT_AS_WRITTEN: Record<string, string> = {
    'flowchart-data-block-null.mmd': 'the YAML of an `@{ … }` metadata block',
    'flowchart-frontmatter-bad-config.mmd': 'front matter',
    'gantt-directive-bad-init.mmd': 'a gantt `%%{ … }%%` directive line',
    'block-nested.mmd': 'a quoted label continued over lines',
    'class-members.mmd': 'an `accDescr { … }` block',
    'pie-show-data.mmd': 'an `accDescr { … }` block',
  };
  const reindented = fixtures
    .filter(([f]) => !(f in KEPT_AS_WRITTEN))
    .map(([f, body]) => {
      const ls = body.split('\n').map((l) => l.trimStart());
      const at = (indent: (i: number) => string) =>
        ls.map((l, i) => (i === 0 ? l : indent(i) + l)).join('\n');
      return [f, at(() => ''), at(() => '  '), at((i) => '  '.repeat(i % 4))];
    });

  it.each(reindented)(
    '%s: the layout does not depend on the input indentation',
    (_name, ...variants) => {
      const outs = variants.map((v) => formatBlockBody(v));
      // A type whose indentation the formatter leaves alone keeps each.
      if (outs.every((out, i) => out === variants[i])) return;
      expect(outs[1]).toBe(outs[0]);
      expect(outs[2]).toBe(outs[0]);
      expect(formatBlockBody(outs[0])).toBe(outs[0]);
    },
  );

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
