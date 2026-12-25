import { describe, expect, it } from 'vitest';
import { extractEdges } from '../src/edges.js';

/** Split a diagram body string on newlines and pass to extractEdges. */
function edges(body: string) {
  return extractEdges(body.split('\n'));
}

describe('extractEdges', () => {
  // -------------------------------------------------------------------------
  // Basic operators
  // -------------------------------------------------------------------------
  describe('basic operators', () => {
    it('parses --> (arrow)', () => {
      expect(edges('A --> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses --- (undirected, no spaces)', () => {
      expect(edges('A---B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses --- (undirected, with spaces)', () => {
      expect(edges('A --- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses -.-> (dotted arrow)', () => {
      expect(edges('A -.-> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ==> (thick arrow)', () => {
      expect(edges('A ==> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ~~~ (invisible link)', () => {
      expect(edges('A ~~~ B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Edge labels (label captured on Edge)
  // -------------------------------------------------------------------------
  describe('edge labels', () => {
    it('parses -- text --> (inline text on dashed)', () => {
      expect(edges('A -- text --> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'text' },
      ]);
    });

    it('parses -->|label| (pipe label)', () => {
      expect(edges('A -->|label| B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'label' },
      ]);
    });

    it('parses -. text .-> (inline text on dotted)', () => {
      expect(edges('A -. text .-> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'text' },
      ]);
    });

    it('parses == text ==> (inline text on thick)', () => {
      expect(edges('A == text ==> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'text' },
      ]);
    });

    it('parses ---|label| (undirected pipe label)', () => {
      expect(edges('A ---|label| B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'label' },
      ]);
    });

    it('unlabelled edge has label undefined', () => {
      expect(edges('A --> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('multi-node A & B -->|x| C — both edges carry label x', () => {
      expect(edges('A & B -->|x| C')).toEqual([
        { source: 'A', target: 'C', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'x' },
      ]);
    });

    it('chain A -->|x| B -->|y| C — A→B label x, B→C label y', () => {
      expect(edges('A -->|x| B -->|y| C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'y' },
      ]);
    });

    it('inline-text chain A -- x --> B -- y --> C — A→B label x, B→C label y', () => {
      expect(edges('A -- x --> B -- y --> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'y' },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Node shapes on endpoints (ids only, label text ignored)
  // -------------------------------------------------------------------------
  describe('node shapes', () => {
    it('parses A[Start] --> B[End]', () => {
      expect(edges('A[Start] --> B[End]')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses A(Round) --> B((Circle))', () => {
      expect(edges('A(Round) --> B((Circle))')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses A{Rhombus} --> B[[Sub]]', () => {
      expect(edges('A{Rhombus} --> B[[Sub]]')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses A([Stadium]) --> B{{Hexagon}}', () => {
      expect(edges('A([Stadium]) --> B{{Hexagon}}')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Chains (consecutive pairs, &-groups)
  // -------------------------------------------------------------------------
  describe('chains and groups', () => {
    it('A --> B --> C produces A→B and B→C', () => {
      expect(edges('A --> B --> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
      ]);
    });

    it('A --> B & C produces A→B and A→C', () => {
      expect(edges('A --> B & C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
        { source: 'A', target: 'C', line: 1, label: undefined },
      ]);
    });

    it('A & B --> C produces A→C and B→C', () => {
      expect(edges('A & B --> C')).toEqual([
        { source: 'A', target: 'C', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
      ]);
    });

    it('A & B --> C & D produces cartesian product (A→C, A→D, B→C, B→D)', () => {
      expect(edges('A & B --> C & D')).toEqual([
        { source: 'A', target: 'C', line: 1, label: undefined },
        { source: 'A', target: 'D', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
        { source: 'B', target: 'D', line: 1, label: undefined },
      ]);
    });

    it('A & B --> C --> D produces A→C, B→C, C→D', () => {
      expect(edges('A & B --> C --> D')).toEqual([
        { source: 'A', target: 'C', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
        { source: 'C', target: 'D', line: 1, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Traps: false edges must NOT be produced
  // -------------------------------------------------------------------------
  describe('traps — no false edges', () => {
    it('A["a --> b"] --> B produces exactly one edge A→B (quoted label not parsed as operator)', () => {
      expect(edges('A["a --> b"] --> B')).toEqual([
        { source: 'A', target: 'B', line: 1 },
      ]);
    });

    it('A["pipe|inside"] --> B produces one edge A→B (pipe in brackets not a pipe label)', () => {
      expect(edges('A["pipe|inside"] --> B')).toEqual([
        { source: 'A', target: 'B', line: 1 },
      ]);
    });

    it('A[Label] --> B[Other] produces one edge A→B', () => {
      expect(edges('A[Label] --> B[Other]')).toEqual([
        { source: 'A', target: 'B', line: 1 },
      ]);
    });

    it('standalone node declaration A[Start] produces no edges', () => {
      expect(edges('A[Start]')).toEqual([]);
    });

    it('bare id B produces no edges', () => {
      expect(edges('B')).toEqual([]);
    });

    it('flowchart LR (header line) produces no edges', () => {
      expect(edges('flowchart LR')).toEqual([]);
    });

    it('subgraph foo produces no edges', () => {
      expect(edges('subgraph foo')).toEqual([]);
    });

    it('end produces no edges', () => {
      expect(edges('end')).toEqual([]);
    });

    it('direction TB produces no edges', () => {
      expect(edges('direction TB')).toEqual([]);
    });

    it('%% comment line is skipped entirely (even containing -->)', () => {
      expect(edges('%% A --> B')).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Hyphenated / special-char inline labels (regression: labels with - or =)
  // -------------------------------------------------------------------------
  describe('hyphenated and special-char inline labels', () => {
    it('-- start-to-end --> yields A→B (hyphen in dash-inline label)', () => {
      expect(edges('A -- start-to-end --> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'start-to-end' },
      ]);
    });

    it('-- yes-or-no --> yields A→B', () => {
      expect(edges('A -- yes-or-no --> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'yes-or-no' },
      ]);
    });

    it('-- some-text --- yields A→B (hyphen in undirected dash-inline label)', () => {
      expect(edges('A -- some-text --- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'some-text' },
      ]);
    });

    it('== a=b ==> yields A→B (= in thick-inline label)', () => {
      expect(edges('A == a=b ==> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'a=b' },
      ]);
    });

    it('-. a-b .-> yields A→B (hyphen in dotted-inline label)', () => {
      expect(edges('A -. a-b .-> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'a-b' },
      ]);
    });

    it('two-inline-label chain A -- x --> B -- y --> C yields A→B and B→C', () => {
      expect(edges('A -- x --> B -- y --> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'y' },
      ]);
    });

    it('two-hyphen-label chain A -- x-y --> B -- p-q --> C yields A→B and B→C', () => {
      expect(edges('A -- x-y --> B -- p-q --> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x-y' },
        { source: 'B', target: 'C', line: 1, label: 'p-q' },
      ]);
    });

    it('A == B (bare two-char ==) produces no edge (not a valid Mermaid link)', () => {
      expect(edges('A == B')).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Ids outside ASCII: mermaid reads `可见的世界A` as one id, so the edge
  // scanner must (`ID_CHARS`); `\w` reads its ASCII part alone.
  // -------------------------------------------------------------------------
  it('reads no edge in an accTitle or accDescr line', () => {
    expect(
      extractEdges([
        'flowchart TD',
        '  accTitle: A --> A',
        '  accDescr : B --> B',
        '  A --> B',
      ]).map((e) => [e.source, e.target]),
    ).toEqual([['A', 'B']]);
  });

  describe('ids outside ASCII', () => {
    it.each([
      '可见的世界A',
      'A世界',
      '世A界',
      'ノード',
      '노드',
      'узел',
      'café',
      'αβγ',
    ])('reads %s whole at either end of a link', (name) => {
      expect(edges(`${name} --> B`)).toEqual([
        { source: name, target: 'B', line: 1, label: undefined },
      ]);
      expect(edges(`A-->${name}`)).toEqual([
        { source: 'A', target: name, line: 1, label: undefined },
      ]);
      expect(edges(`A -- 钥匙 --> ${name}[全局 + A]`)).toEqual([
        { source: 'A', target: name, line: 1, label: '钥匙' },
      ]);
    });

    it('reads no self-loop between an id and one that ends in it', () => {
      expect(edges('A --> 可见的世界A\nA世界 --> A')).toEqual([
        { source: 'A', target: '可见的世界A', line: 1, label: undefined },
        { source: 'A世界', target: 'A', line: 2, label: undefined },
      ]);
    });

    it('takes a circle or cross head before an id in another script', () => {
      // mermaid: `A --o世界` is a circle-headed link to `世界`.
      expect(edges('A --o世界\nA --x世界')).toEqual([
        { source: 'A', target: '世界', line: 1, label: undefined },
        { source: 'A', target: '世界', line: 2, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Multi-line and line numbers
  // -------------------------------------------------------------------------
  describe('multi-line and line numbers', () => {
    it('assigns correct 1-indexed line numbers across body lines', () => {
      const body = 'flowchart LR\n  A --> B\n  B --> C';
      expect(edges(body)).toEqual([
        { source: 'A', target: 'B', line: 2, label: undefined },
        { source: 'B', target: 'C', line: 3, label: undefined },
      ]);
    });

    it('all edges in a chain on one line share that line number', () => {
      const body = 'flowchart LR\n  A --> B --> C';
      expect(edges(body)).toEqual([
        { source: 'A', target: 'B', line: 2, label: undefined },
        { source: 'B', target: 'C', line: 2, label: undefined },
      ]);
    });

    it('skips %% comment lines and still numbers subsequent lines correctly', () => {
      const body = 'flowchart LR\n%% A --> B\n  A --> B';
      expect(edges(body)).toEqual([
        { source: 'A', target: 'B', line: 3, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Fix 2: Extended/length arrows (3+ dashes, equals, dotted runs)
  // -------------------------------------------------------------------------
  describe('extended-length arrows (Fix 2)', () => {
    it('parses ---> (3 dashes arrow)', () => {
      expect(edges('A ---> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ----> (4 dashes arrow)', () => {
      expect(edges('A ----> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ===> (3 equals arrow)', () => {
      expect(edges('A ===> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ====> (4 equals arrow)', () => {
      expect(edges('A ====> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ---- (4-dash undirected)', () => {
      expect(edges('A ---- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses ==== (4-equals thick undirected)', () => {
      expect(edges('A ==== B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses -..-> (extended dotted arrow)', () => {
      expect(edges('A -..-> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('extended arrow with inline text label', () => {
      expect(edges('A -- label ---> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'label' },
      ]);
    });

    it('extended arrows in a chain', () => {
      expect(edges('A ---> B ----> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Fix 3: Circle/cross/bidirectional arrowheads
  // -------------------------------------------------------------------------
  describe('circle, cross, bidirectional arrowheads (Fix 3)', () => {
    it('parses o--o B (circle both ends)', () => {
      expect(edges('A o--o B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses x--x B (cross both ends)', () => {
      expect(edges('A x--x B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses --o B (circle end only)', () => {
      expect(edges('A --o B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses --x B (cross end only)', () => {
      expect(edges('A --x B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses o-- B (circle start only)', () => {
      expect(edges('A o-- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses x-- B (cross start only)', () => {
      expect(edges('A x-- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses <--> B (bidirectional)', () => {
      expect(edges('A <--> B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('parses <-- B (left arrow)', () => {
      expect(edges('A <-- B')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
      ]);
    });

    it('circle/cross arrowheads in a chain A o--o B x--x C', () => {
      expect(edges('A o--o B x--x C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: undefined },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  // Pipe-label alignment (regression: bare op before pipe-labelled op)
  // -------------------------------------------------------------------------
  describe('pipe-label alignment', () => {
    it('A --> B -->|y| C — A→B label undefined, B→C label y (regression)', () => {
      expect(edges('A --> B -->|y| C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: undefined },
        { source: 'B', target: 'C', line: 1, label: 'y' },
      ]);
    });

    it('A -->|x| B --> C — A→B label x, B→C label undefined', () => {
      expect(edges('A -->|x| B --> C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: undefined },
      ]);
    });

    it('A -->|x| B -->|y| C — A→B label x, B→C label y', () => {
      expect(edges('A -->|x| B -->|y| C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'y' },
      ]);
    });

    it('A & B -->|x| C — both edges carry label x', () => {
      expect(edges('A & B -->|x| C')).toEqual([
        { source: 'A', target: 'C', line: 1, label: 'x' },
        { source: 'B', target: 'C', line: 1, label: 'x' },
      ]);
    });

    it('A["a|b"] --> C — one edge A→C, label undefined (quoted pipe not a label)', () => {
      expect(edges('A["a|b"] --> C')).toEqual([
        { source: 'A', target: 'C', line: 1, label: undefined },
      ]);
    });

    it('A -- t1 --> B -->|t2| C — A→B label t1, B→C label t2 (mixed inline and pipe)', () => {
      expect(edges('A -- t1 --> B -->|t2| C')).toEqual([
        { source: 'A', target: 'B', line: 1, label: 't1' },
        { source: 'B', target: 'C', line: 1, label: 't2' },
      ]);
    });
  });
});
