import { describe, expect, it } from 'vitest';
import { FIXABLE_RULE_IDS, fixBlockBody, fixText } from '../src/fix.js';
import { resolveRules } from '../src/rules.js';

describe('fixText', () => {
  describe('unclosed fence', () => {
    it('closes an unclosed mermaid fence', () => {
      const input = 'hello\n```mermaid\nflowchart LR\n  A --> B\n';
      const output = fixText(input);
      expect(output).toBe('hello\n```mermaid\nflowchart LR\n  A --> B\n```\n');
    });

    it('does not modify a properly closed fence', () => {
      const input = '```mermaid\nflowchart LR\n  A --> B\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('handles multiple fences where only last is unclosed', () => {
      const input =
        '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
        '```mermaid\ngraph TD\n  C --> D\n';
      const output = fixText(input);
      expect(output).toBe(
        '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
          '```mermaid\ngraph TD\n  C --> D\n```\n',
      );
    });
  });

  describe('flowchart arrow normalization', () => {
    it('normalizes -> to --> in flowchart blocks', () => {
      const input = '```mermaid\nflowchart LR\n  A -> B\n```\n';
      expect(fixText(input)).toBe('```mermaid\nflowchart LR\n  A --> B\n```\n');
    });

    it('normalizes -> to --> in graph blocks', () => {
      const input = '```mermaid\ngraph TD\n  A -> B -> C\n```\n';
      expect(fixText(input)).toBe(
        '```mermaid\ngraph TD\n  A --> B --> C\n```\n',
      );
    });

    it('does not change ->> in flowchart', () => {
      const input = '```mermaid\nflowchart LR\n  A ->> B\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('does not change --> (already correct)', () => {
      const input = '```mermaid\nflowchart LR\n  A --> B\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('does not normalize -> in sequenceDiagram (valid there)', () => {
      const input = '```mermaid\nsequenceDiagram\n  Alice->Bob: hi\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('does not normalize -> inside quoted labels', () => {
      const input = '```mermaid\nflowchart LR\n  A["a->b"] --> C\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('does not corrupt dotted arrows (-.->)', () => {
      const input = '```mermaid\nflowchart LR\n  A -.-> B\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('does not corrupt dotted arrows with label (-. text .->)', () => {
      const input = '```mermaid\nflowchart LR\n  A -. label .-> B\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('works on .mmd file with path option', () => {
      const input = 'flowchart LR\n  A -> B\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        'flowchart LR\n  A --> B\n',
      );
    });
  });

  describe('sequence diagram missing colon', () => {
    it('does not modify lines that already have colon', () => {
      const input = '```mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n```\n';
      expect(fixText(input)).toBe(input);
    });

    it('inserts colon when missing from ->> message', () => {
      const input =
        '```mermaid\nsequenceDiagram\n  Alice->>Bob hello world\n```\n';
      expect(fixText(input)).toBe(
        '```mermaid\nsequenceDiagram\n  Alice->>Bob: hello world\n```\n',
      );
    });

    it('inserts colon when missing from --> message', () => {
      const input = '```mermaid\nsequenceDiagram\n  Alice-->Bob hello\n```\n';
      expect(fixText(input)).toBe(
        '```mermaid\nsequenceDiagram\n  Alice-->Bob: hello\n```\n',
      );
    });

    it('inserts the colon between participants named in any script', () => {
      for (const [from, to] of [
        ['甲', '乙'],
        ['A世界', 'B世界'],
        ['世界A', '世界B'],
        ['ノード', '노드'],
        ['узел', 'café'],
      ]) {
        expect(
          fixBlockBody(`sequenceDiagram\n  ${from}->>${to} 你好 world`),
          `${from} ${to}`,
        ).toBe(`sequenceDiagram\n  ${from}->>${to}: 你好 world`);
      }
      // The words after an ASCII name were always the message.
      expect(fixBlockBody('sequenceDiagram\n  A->>Bob 你好')).toBe(
        'sequenceDiagram\n  A->>Bob: 你好',
      );
    });

    it('leaves a message to a participant whose name has a blank', () => {
      // mermaid reads `乙 丙` as the participant: the line has its colon.
      for (const line of [
        '  甲->>乙 丙: hi',
        '  A->>B C: hi',
        '  A->>B 你好: hi',
      ]) {
        const body = `sequenceDiagram\n${line}`;
        expect(fixBlockBody(body), line).toBe(body);
      }
    });

    it('puts the colon in place of a fullwidth one', () => {
      for (const [line, fixed] of [
        ['  甲->>乙：你好 朋友', '  甲->>乙: 你好 朋友'],
        ['  甲->>乙：你好', '  甲->>乙: 你好'],
        ['  甲->>乙 ： 你好', '  甲->>乙: 你好'],
        ['  甲-->>+乙 丙：你好', '  甲-->>+乙 丙: 你好'],
        ['  Alice->>Bob：hello there', '  Alice->>Bob: hello there'],
      ]) {
        expect(fixBlockBody(`sequenceDiagram\n${line}`), line).toBe(
          `sequenceDiagram\n${fixed}`,
        );
      }
      // A fullwidth colon in a message that has its colon is text.
      const whole = 'sequenceDiagram\n  甲->>乙: 时间：十点';
      expect(fixBlockBody(whole)).toBe(whole);
    });

    it('reads a long run of blanks after the target once', () => {
      for (const tail of ['', '\uFF1A', ' x', ':']) {
        const line = `  甲->>乙${' '.repeat(50000)}${tail}`;
        const start = performance.now();
        fixBlockBody(`sequenceDiagram\n${line}`);
        expect(performance.now() - start, tail).toBeLessThan(500);
      }
    });

    it('leaves a statement that names an arrow in its text', () => {
      for (const line of [
        '  title 登录 甲->乙 说明',
        '  title Login A->B explained',
        '  loop 重试 甲->乙 直到成功',
        '  opt retry A-xB on failure',
        '  Note over A A->>B is async',
        '  alt 甲-->>乙 成功',
      ]) {
        const body = `sequenceDiagram\n${line}\n  A->>B: hi`;
        expect(fixBlockBody(body), line).toBe(body);
      }
      // A participant whose name only starts like a keyword is still fixed.
      expect(fixBlockBody('sequenceDiagram\n  Andrew->>Bob hello')).toBe(
        'sequenceDiagram\n  Andrew->>Bob: hello',
      );
    });

    it('does not modify non-message lines in sequenceDiagram', () => {
      const input =
        '```mermaid\nsequenceDiagram\n  participant Alice\n' +
        '  Alice->>Bob: hello\n```\n';
      expect(fixText(input)).toBe(input);
    });
  });

  describe('leading YAML frontmatter', () => {
    it('normalizes arrows below frontmatter in a fenced block', () => {
      const input =
        '```mermaid\n---\ntitle: My Diagram\n---\nflowchart LR\n  A -> B\n```\n';
      expect(fixText(input)).toBe(
        '```mermaid\n---\ntitle: My Diagram\n---\nflowchart LR\n  A --> B\n```\n',
      );
    });

    it('normalizes arrows below frontmatter in a .mmd file', () => {
      const input = '---\ntitle: My Diagram\n---\nflowchart LR\n  A -> B\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        '---\ntitle: My Diagram\n---\nflowchart LR\n  A --> B\n',
      );
    });

    it('inserts a missing sequence colon below frontmatter', () => {
      const input =
        '---\ntitle: T\n---\nsequenceDiagram\n  Alice->>Bob hello\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        '---\ntitle: T\n---\nsequenceDiagram\n  Alice->>Bob: hello\n',
      );
    });

    it('leaves arrow-shaped frontmatter values byte-identical', () => {
      const input =
        '---\ntitle: A -> B\ndisplayMode: compact -> wide\n---\n' +
        'flowchart LR\n  A -> B\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        '---\ntitle: A -> B\ndisplayMode: compact -> wide\n---\n' +
          'flowchart LR\n  A --> B\n',
      );
    });

    it('leaves message-shaped frontmatter values byte-identical', () => {
      // A YAML block scalar can hold a line the missing-colon matcher accepts.
      const input =
        '---\ntitle: >\n  Alice->>Bob hello there\n---\n' +
        'sequenceDiagram\n  Alice->>Bob hi\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        '---\ntitle: >\n  Alice->>Bob hello there\n---\n' +
          'sequenceDiagram\n  Alice->>Bob: hi\n',
      );
    });

    it('still skips %% comments below frontmatter', () => {
      const input = '---\ntitle: T\n---\n%% A -> B\nflowchart LR\n  A -> B\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        '---\ntitle: T\n---\n%% A -> B\nflowchart LR\n  A --> B\n',
      );
    });

    it('declines to fix through an unterminated frontmatter block', () => {
      // Mermaid does not read it as frontmatter either, so `---` stays the
      // header and the type is unrecognized — declining beats guessing where
      // the user's YAML ends.
      const input = '---\ntitle: T\nflowchart LR\n  A -> B\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(input);
    });

    it('does not treat a non-leading --- block as frontmatter', () => {
      const input = 'flowchart LR\n  A -> B\n---\ntitle: C -> D\n---\n';
      expect(fixText(input, { path: 'diagram.mmd' })).toBe(
        'flowchart LR\n  A --> B\n---\ntitle: C --> D\n---\n',
      );
    });
  });

  describe('commonmark fences', () => {
    it('normalizes arrows inside a tilde fence', () => {
      const input = '~~~mermaid\nflowchart LR\n  A -> B\n~~~\n';
      expect(fixText(input)).toBe('~~~mermaid\nflowchart LR\n  A --> B\n~~~\n');
    });

    it('normalizes arrows inside a four-backtick fence', () => {
      const input = '````mermaid\nflowchart LR\n  A -> B\n````\n';
      expect(fixText(input)).toBe(
        '````mermaid\nflowchart LR\n  A --> B\n````\n',
      );
    });

    it('closes an unclosed tilde fence with a tilde fence', () => {
      const input = '~~~mermaid\nflowchart LR\n  A --> B\n';
      expect(fixText(input)).toBe('~~~mermaid\nflowchart LR\n  A --> B\n~~~\n');
    });

    it('closes an unclosed four-backtick fence with four backticks', () => {
      const input = '````mermaid\nflowchart LR\n  A --> B\n';
      expect(fixText(input)).toBe(
        '````mermaid\nflowchart LR\n  A --> B\n````\n',
      );
    });

    it('leaves tilde fences untouched when restricted to backtick', () => {
      const input = '~~~mermaid\nflowchart LR\n  A -> B\n~~~\n';
      expect(fixText(input, { fences: ['backtick'] })).toBe(input);
    });
  });

  describe('idempotency', () => {
    it('is idempotent on already-valid diagrams', () => {
      const input = '```mermaid\nflowchart LR\n  A --> B\n```\n';
      expect(fixText(fixText(input))).toBe(fixText(input));
    });
  });
});

describe('fixBlockBody', () => {
  it('normalizes flowchart arrows in a raw body', () => {
    expect(fixBlockBody('flowchart LR\n  A -> B')).toBe(
      'flowchart LR\n  A --> B',
    );
  });

  it('normalizes graph arrows in a raw body', () => {
    expect(fixBlockBody('graph TD\n  A -> B -> C')).toBe(
      'graph TD\n  A --> B --> C',
    );
  });

  it('inserts a missing sequence-message colon', () => {
    expect(fixBlockBody('sequenceDiagram\n  Alice->>Bob hello')).toBe(
      'sequenceDiagram\n  Alice->>Bob: hello',
    );
  });

  it('returns the body unchanged when nothing matches', () => {
    const body = 'flowchart LR\n  A --> B';
    expect(fixBlockBody(body)).toBe(body);
  });

  it('does not touch -> in a sequenceDiagram (valid there)', () => {
    const body = 'sequenceDiagram\n  Alice->Bob: hi';
    expect(fixBlockBody(body)).toBe(body);
  });

  it('preserves the line count so callers can map fixes line-by-line', () => {
    const body = 'flowchart LR\n  A -> B\n  C -> D';
    const fixed = fixBlockBody(body);
    expect(fixed.split('\n')).toHaveLength(body.split('\n').length);
    expect(fixed).toBe('flowchart LR\n  A --> B\n  C --> D');
  });

  it('preserves leading indentation on fixed lines', () => {
    expect(fixBlockBody('flowchart LR\n      A -> B')).toBe(
      'flowchart LR\n      A --> B',
    );
  });

  it('fixes below frontmatter and leaves the frontmatter byte-identical', () => {
    expect(
      fixBlockBody('---\ntitle: A -> B\n---\nflowchart LR\n  A -> B'),
    ).toBe('---\ntitle: A -> B\n---\nflowchart LR\n  A --> B');
  });

  it('preserves the line count on a frontmatter-prefixed body', () => {
    const body = '---\ntitle: A -> B\n---\nflowchart LR\n  A -> B\n  C -> D';
    const fixed = fixBlockBody(body);
    expect(fixed.split('\n')).toHaveLength(body.split('\n').length);
  });

  it('does not add a closing fence (no fence-level work)', () => {
    // A bare body never grows the way fixText would when closing a fence.
    const body = 'flowchart LR\n  A -> B';
    expect(fixBlockBody(body).split('\n')).toHaveLength(2);
  });
});

describe('SEQ_MISSING_COLON_RE (via fixBlockBody)', () => {
  // Regression for the js/polynomial-redos alert: an arrow followed by a long
  // run of spaces and no target used to trigger quadratic backtracking in the
  // missing-colon matcher. A pathological line must still resolve near-instantly.
  it('does not backtrack quadratically on an arrow with a long space run', () => {
    const body = `sequenceDiagram\n0->${' '.repeat(50_000)}`;
    const start = performance.now();
    const out = fixBlockBody(body);
    const elapsedMs = performance.now() - start;
    expect(out).toBe(body); // no colon inserted — there is no message
    expect(elapsedMs).toBeLessThan(500);
  });

  // The matcher supports sequence activation markers (`+`/`-`) between the arrow
  // and the target; the ReDoS fix must preserve that.
  it('inserts a colon when an activation marker follows the arrow', () => {
    expect(fixBlockBody('sequenceDiagram\n  Alice->>+Bob hello')).toBe(
      'sequenceDiagram\n  Alice->>+Bob: hello',
    );
    expect(fixBlockBody('sequenceDiagram\n  Alice->>-Bob bye')).toBe(
      'sequenceDiagram\n  Alice->>-Bob: bye',
    );
  });

  it('inserts a colon for an -x arrow missing its colon', () => {
    expect(fixBlockBody('sequenceDiagram\n  Alice-xBob boom')).toBe(
      'sequenceDiagram\n  Alice-xBob: boom',
    );
  });
});

describe('fixText and a mermaid fence inside another fence', () => {
  it('leaves the quoted diagram alone and fixes the real one after it', () => {
    const quoted = '````text\n```mermaid\nflowchart LR\n  A -> B\n```\n````\n';
    const input = `${quoted}\n\`\`\`mermaid\nflowchart LR\n  A -> B\n\`\`\`\n`;
    expect(fixText(input)).toBe(
      `${quoted}\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n`,
    );
  });

  it('leaves a diagram quoted in a tilde fence alone', () => {
    const input = '~~~~md\n```mermaid\nflowchart LR\n  A -> B\n```\n~~~~\n';
    expect(fixText(input)).toBe(input);
  });
});

describe('state note colon (via fixBlockBody)', () => {
  it('puts a space after a state note colon, keeping the line count', () => {
    const body =
      'stateDiagram-v2\n  A --> B\n  note left of A:hello\n  note right of B:x';
    const fixed = fixBlockBody(body);
    expect(fixed).toBe(
      'stateDiagram-v2\n  A --> B\n  note left of A: hello\n  note right of B: x',
    );
    expect(fixed.split('\n')).toHaveLength(body.split('\n').length);
    expect(fixBlockBody(fixed)).toBe(fixed);
  });

  it('keeps CRLF, comments, frontmatter and other types as they are', () => {
    expect(fixBlockBody('stateDiagram\r\n  note left of A:hi\r\n')).toBe(
      'stateDiagram\r\n  note left of A: hi\r\n',
    );
    for (const body of [
      'stateDiagram-v2\n  %% note left of A:hi',
      'stateDiagram-v2\n  state "d" as A : x : y',
      'flowchart LR\n  note left of A:hi',
    ]) {
      expect(fixBlockBody(body)).toBe(body);
    }
    expect(
      fixBlockBody(
        '---\ntitle: note left of A:x\n---\nstateDiagram-v2\n  note left of A:hi',
      ),
    ).toBe(
      '---\ntitle: note left of A:x\n---\nstateDiagram-v2\n  note left of A: hi',
    );
  });
});

describe('gantt excludes words (via fixBlockBody)', () => {
  it('rewrites the words that mean one day only, keeping the rest', () => {
    const body =
      'gantt\n  dateFormat YYYY-MM-DD\n  excludes weekend, Sat sundays, satruday, 2024-01-05 %% weekend\n  T : 2024-01-04, 4d';
    const fixed = fixBlockBody(body);
    expect(fixed).toBe(
      'gantt\n  dateFormat YYYY-MM-DD\n  excludes weekends, saturday sunday, satruday, 2024-01-05 %% weekend\n  T : 2024-01-04, 4d',
    );
    expect(fixed.split('\n')).toHaveLength(4);
    expect(fixBlockBody(fixed)).toBe(fixed);
  });

  it('leaves CRLF, comments, frontmatter and other types alone', () => {
    expect(fixBlockBody('gantt\r\n  excludes weekend\r\n')).toBe(
      'gantt\r\n  excludes weekends\r\n',
    );
    for (const body of [
      'gantt\n  %% excludes weekend',
      'gantt\n  excludes weekends, friday',
      'flowchart LR\n  excludes weekend',
    ]) {
      expect(fixBlockBody(body)).toBe(body);
    }
    expect(
      fixBlockBody('---\ntitle: excludes weekend\n---\ngantt\n  excludes sun'),
    ).toBe('---\ntitle: excludes weekend\n---\ngantt\n  excludes sunday');
  });
});

describe('keyword case (via fixBlockBody)', () => {
  it('rewrites the case of words mermaid reads in one case only', () => {
    const cases: [string, string][] = [
      [
        '%%{INIT: {"theme": "forest"}}%%\nflowchart LR\n  A --> B',
        '%%{init: {"theme": "forest"}}%%\nflowchart LR\n  A --> B',
      ],
      [
        'xychart Horizontal\r\n  bar [1, 2]\r\n',
        'xychart horizontal\r\n  bar [1, 2]\r\n',
      ],
      [
        'C4Context\n  Person(a, "$BgColor=x", $BgColor="#f00", $Custom="y")',
        'C4Context\n  Person(a, "$BgColor=x", $bgColor="#f00", $Custom="y")',
      ],
      [
        'venn-beta\n  set A["Fill: x"]\n  style A Fill: #f00, Color: red',
        'venn-beta\n  set A["Fill: x"]\n  style A fill: #f00, color: red',
      ],
      [
        '---\ntitle: "%%{INIT: x}%%"\n---\n%%{INIT: {}}%%\nflowchart LR\n  A',
        '---\ntitle: "%%{INIT: x}%%"\n---\n%%{init: {}}%%\nflowchart LR\n  A',
      ],
    ];
    for (const [body, expected] of cases) {
      const fixed = fixBlockBody(body);
      expect(fixed, body).toBe(expected);
      expect(fixed.split('\n')).toHaveLength(body.split('\n').length);
      expect(fixBlockBody(fixed)).toBe(fixed);
    }
    for (const body of [
      'flowchart LR\n  A\n  style A Fill:#f00',
      'xychart Vertical\n  bar [1]',
      '%% %%{INIT: x}%% is a comment\nflowchart LR\n  A',
    ]) {
      expect(fixBlockBody(body), body).toBe(body);
    }
  });
});

describe('sequence link @ (via fixBlockBody)', () => {
  it('puts in the @, or a blank before it, where the address is plain', () => {
    const cases: [string, string][] = [
      [
        'link A: Docs https://example.com',
        'link A: Docs @ https://example.com',
      ],
      ['link A: Run book /docs/run', 'link A: Run book @ /docs/run'],
      ['LINK A: Docs@https://example.com', 'LINK A: Docs @https://example.com'],
    ];
    for (const [line, expected] of cases) {
      const body = `sequenceDiagram\n  participant A\n  ${line}`;
      const fixed = fixBlockBody(body);
      expect(fixed, line).toBe(
        `sequenceDiagram\n  participant A\n  ${expected}`,
      );
      expect(fixBlockBody(fixed)).toBe(fixed);
    }
    for (const line of [
      'link A: https://example.com',
      'link A: @ https://example.com',
      'link ->> A: see https://example.com',
      'link -) A: Visit@https://example.com',
      'link A: Docs example.com',
      'link A: Docs @ https://example.com',
      '%% link A: Docs https://example.com',
      'links A: {"Docs": "https://example.com"}',
    ]) {
      const body = `sequenceDiagram\n  participant A\n  ${line}`;
      expect(fixBlockBody(body), line).toBe(body);
    }
    expect(
      fixBlockBody('sequenceDiagram\r\n  link A: Docs https://x.io\r\n'),
    ).toBe('sequenceDiagram\r\n  link A: Docs @ https://x.io\r\n');
  });
});

describe('a quadrant color without # (via fixBlockBody)', () => {
  it('is left alone: mermaid reads it', () => {
    // A fix put the `#` in while mermaid 12, which dropped the color, was
    // supported (the removed rule `quadrant-color-without-hash`).
    const body =
      'quadrantChart\n  x-axis Low --> High\n  A: [0.3, 0.5] color: f00';
    expect(fixBlockBody(body)).toBe(body);
    expect(fixText(`${body}\n`, { path: 'a.mmd' })).toBe(`${body}\n`);
  });
});

describe('a pipe label in a block diagram (via fixBlockBody)', () => {
  it.each([
    ['A -->|x| B', 'A -- "x" --> B'],
    ['A -->|two words| B', 'A -- "two words" --> B'],
    ['A-->|"x"|B', 'A-- "x" --> B'],
    ['A ==>|x| B ---|y| C', 'A == "x" ==> B -- "y" --- C'],
    ['A -.->|x| B', 'A -. "x" -.-> B'],
    ['A -->|| B', 'A --> B'],
    ['A["|x|"] -->|x| B %% -->|x|', 'A["|x|"] -- "x" --> B %% -->|x|'],
  ])('rewrites %s', (from, to) => {
    expect(fixBlockBody(`block\n  ${from}`)).toBe(`block\n  ${to}`);
  });

  it('leaves what it cannot mend without a choice, and text', () => {
    for (const body of [
      'block\n  A <-->|x| B',
      'block\n  A x--x B',
      'block\n  A ~~~ B',
      'block\n  accDescr {\n    A -->|x| B\n  }\n  A B',
      'flowchart LR\n  A -->|x| B',
    ]) {
      expect(fixBlockBody(body), body).toBe(body);
    }
  });
});

describe('rule-backed fixes follow their rule', () => {
  const INIT = '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A -> B';
  const NOTE = 'stateDiagram-v2\n  A --> B\n  note left of A:hi';

  it('names the rules with a fix', () => {
    expect([...FIXABLE_RULE_IDS].sort()).toEqual([
      'block-stray-node',
      'gantt-ignored-exclude',
      'keyword-case-ignored',
      'sequence-link-label-cut',
      'state-semicolon',
      'state-truncated-text',
    ]);
  });

  it('applies them under the default rule set when given no options', () => {
    expect(fixBlockBody(INIT)).toBe(
      '%%{init: {"theme":"forest"}}%%\nflowchart LR\n  A --> B',
    );
    expect(fixBlockBody(NOTE)).toBe(
      'stateDiagram-v2\n  A --> B\n  note left of A: hi',
    );
  });

  it('leaves them out for a rule that is off, keeping the syntax fixes', () => {
    const rules = resolveRules({ rules: { 'keyword-case-ignored': 'off' } });
    expect(fixBlockBody(INIT, { rules })).toBe(
      '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B',
    );
    expect(
      fixBlockBody(INIT, { rules: resolveRules({ semantic: false }) }),
    ).toBe('%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B');
    expect(fixText(`\`\`\`mermaid\n${INIT}\n\`\`\`\n`, { rules })).toBe(
      '```mermaid\n%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B\n```\n',
    );
    expect(fixText(`${INIT}\n`, { path: 'a.mmd', rules })).toBe(
      '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B\n',
    );
  });

  it('leaves them out on a line a directive suppresses', () => {
    const nextLine =
      'stateDiagram-v2\n  A --> B\n  %% mermaid-lint-disable-next-line state-truncated-text: meant\n  note left of A:hi\n  note right of B:yo';
    expect(fixBlockBody(nextLine)).toBe(nextLine.replace('B:yo', 'B: yo'));
    const range =
      'stateDiagram-v2\n  %% mermaid-lint-disable state-truncated-text: meant\n  note left of A:hi\n  %% mermaid-lint-enable state-truncated-text\n  note right of B:yo';
    expect(fixBlockBody(range)).toBe(range.replace('B:yo', 'B: yo'));
    // A directive naming another rule holds nothing back.
    const other =
      'stateDiagram-v2\n  %% mermaid-lint-disable-next-line state-self-transition: meant\n  note left of A:hi';
    expect(fixBlockBody(other)).toBe(other.replace('A:hi', 'A: hi'));
    // A Markdown file-scope directive, read by fixText.
    const md = `<!-- mermaid-lint-disable-file state-truncated-text: meant -->\n\n\`\`\`mermaid\n${NOTE}\n\`\`\`\n`;
    expect(fixText(md)).toBe(md);
  });

  it('applies only error-severity rules with errorsOnly', () => {
    expect(fixBlockBody(INIT, { errorsOnly: true })).toBe(
      '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B',
    );
    expect(fixBlockBody(NOTE, { errorsOnly: true })).toBe(
      'stateDiagram-v2\n  A --> B\n  note left of A: hi',
    );
  });

  it('applies the rule-backed fixes alone with syntax off', () => {
    expect(fixBlockBody(INIT, { syntax: false })).toBe(
      '%%{init: {"theme":"forest"}}%%\nflowchart LR\n  A -> B',
    );
  });
});

describe('rule-backed fixes read the type and the lines their rule reads', () => {
  it('reads a keyword without its -beta as the rules do', () => {
    // `venn` is `venn-beta` to the rules, and to their fixes.
    expect(fixBlockBody('venn\n  set A\n  style A Fill:red\n')).toBe(
      'venn\n  set A\n  style A fill:red\n',
    );
  });

  it('leaves a state note with a second colon to the syntax error', () => {
    const body = 'stateDiagram-v2\n  A --> B\n  note right of A:12:30';
    expect(fixBlockBody(body)).toBe(body);
  });

  const host = (inner: string) =>
    `flowchart LR\n  A --> chart\n  mermaid chart {\n${inner}\n  }\n  B -> C\n`;

  it("fixes an embedded diagram with its own type's fixes, at the host's lines", () => {
    expect(
      fixBlockBody(
        host('    stateDiagram-v2\n      X --> Y\n      note left of X:hi'),
      ),
    ).toBe(
      host(
        '    stateDiagram-v2\n      X --> Y\n      note left of X: hi',
      ).replace('B -> C', 'B --> C'),
    );
    // A flowchart inside a state diagram gets the arrow fix.
    expect(
      fixBlockBody(
        'stateDiagram-v2\n  A --> chart\n  mermaid chart {\n    flowchart LR\n      M -> N\n  }\n',
      ),
    ).toBe(
      'stateDiagram-v2\n  A --> chart\n  mermaid chart {\n    flowchart LR\n      M --> N\n  }\n',
    );
  });

  it("never gives an embedded diagram its host's fixes", () => {
    // `P->Q` is a sequence arrow, not a flowchart one.
    const body = host('    sequenceDiagram\n      P->Q: hi');
    expect(fixBlockBody(body)).toBe(body.replace('B -> C', 'B --> C'));
  });

  it('honors a directive inside an embedded diagram, and leaves a folded one alone', () => {
    const suppressed = host(
      '    stateDiagram-v2\n      %% mermaid-lint-disable-next-line state-truncated-text: meant\n      note left of X:hi',
    );
    expect(fixBlockBody(suppressed)).toBe(
      suppressed.replace('B -> C', 'B --> C'),
    );
    const folded = `${host('    stateDiagram-v2\n      note left of X:hi')}  chart@{ view: collapsed }\n`;
    expect(fixBlockBody(folded)).toBe(folded.replace('B -> C', 'B --> C'));
  });
});

describe('state-semicolon fix', () => {
  const fix = (line: string) =>
    fixBlockBody(`stateDiagram-v2\n  A --> B\n  ${line}`)
      .split('\n')
      .slice(2)
      .join('\n')
      .trimStart();

  it('writes the `;` in a text as `#59;`', () => {
    for (const [from, to] of [
      ['A --> B: x; y z', 'A --> B: x#59; y z'],
      ['A : x; y', 'A : x#59; y'],
      ['note right of A: x; y', 'note right of A: x#59; y'],
      ['A --> B: a;b; c', 'A --> B: a#59;b#59; c'],
      ['A --> B: a#59; b; c', 'A --> B: a#59; b#59; c'],
      // A `:` after two words opens no statement.
      ['A --> B: x; as is: y', 'A --> B: x#59; as is: y'],
      // An HTML entity keeps its character.
      ['A --> B: a &amp; b', 'A --> B: a #amp; b'],
      ['A --> B: a &lt;b&gt;', 'A --> B: a #lt;b#gt;'],
      // Both of the note's fixes.
      ['note right of A:x; y', 'note right of A: x#59; y'],
      ['A --> B: x; y\r', 'A --> B: x#59; y\r'],
    ]) {
      expect(fix(from), from).toBe(to);
    }
  });

  it('leaves a `;` that ends a statement, and one before a statement or a comment', () => {
    for (const line of [
      'A --> B: ok;',
      'A --> B;',
      '[*] --> A; A --> B',
      'A --> B: x; C --> D: y',
      'A --> B: x; C --> D',
      'A --> B: x; C : y',
      'A --> B: x; class A hot',
      'A --> B: x; }',
      'A --> B: x; y %% z',
      'A --> B: x; y; C : z',
      // The text could not hold these colons.
      'note right of A: x; as is: y',
      'A --> B: x; as is:: y',
      'A --> B: x; as is:',
      'note right of A\n    x: y; z\n  end note',
      'accDescr {\n    A : a; b\n  }',
    ]) {
      expect(fix(line), line).toBe(line);
    }
    // The one that ends the text stays, for the rule to report.
    expect(fix('A --> B: x; y;')).toBe('A --> B: x#59; y;');
  });

  it('follows its rule', () => {
    const body = 'stateDiagram-v2\n  A --> B: x; y';
    const rules = resolveRules({ rules: { 'state-semicolon': 'off' } });
    expect(fixBlockBody(body, { rules })).toBe(body);
    expect(fixBlockBody(body, { errorsOnly: true })).toBe(
      body.replace('x;', 'x#59;'),
    );
    const held =
      'stateDiagram-v2\n  %% mermaid-lint-disable-next-line state-semicolon: meant\n  A --> B: x; y';
    expect(fixBlockBody(held)).toBe(held);
    expect(fixText(`# T\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`)).toBe(
      `# T\n\n\`\`\`mermaid\n${body.replace('x;', 'x#59;')}\n\`\`\`\n`,
    );
  });
});
