import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Block } from '../src/extract.js';
import { MermaidSourceError } from '../src/mermaid-source.js';
import { detectDiagramType } from '../src/type-detect.js';
import { mapParserMessageLines } from '../src/validate.js';
// This file pins the legacy mermaid 12 pipeline (merman, jsdom, positions,
// translated messages): these two default to a project on the real mermaid 12.
// The default pipeline, mermaid 13, is in validate13.test.ts.
import { validateBlock, validateWithMermaidJS } from './helpers/legacy.js';
import { makeMermaidProject } from './helpers/mermaid-project.js';

function makeBlock(body: string): Block {
  return {
    path: 'test.md',
    line: 1,
    col: 1,
    body,
    type: detectDiagramType(body),
  };
}

describe('validateBlock', () => {
  it('accepts a valid flowchart', async () => {
    const result = await validateBlock(makeBlock('flowchart LR\n  A --> B'));
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('accepts a valid sequenceDiagram', async () => {
    const result = await validateBlock(
      makeBlock('sequenceDiagram\n  Alice->>Bob: Hello'),
    );
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it('rejects an empty block', async () => {
    const result = await validateBlock(makeBlock(''));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('empty');
    expect(result.warnings).toEqual([]);
  });

  it('rejects the unclosed fence sentinel', async () => {
    const result = await validateBlock(makeBlock('__UNCLOSED_FENCE__'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('unclosed');
    expect(result.warnings).toEqual([]);
  });

  it('names the fence, not mermaid, when an unclosed fence hides diagrams', async () => {
    const one = await validateBlock({
      ...makeBlock('__UNCLOSED_FENCE__'),
      hiddenFences: 1,
    });
    const three = await validateBlock({
      ...makeBlock('__UNCLOSED_FENCE__'),
      hiddenFences: 3,
    });
    expect(one.ok).toBe(false);
    if (one.ok || three.ok) return;
    expect(one.error.structural).toBe(true);
    expect(one.error.message).toBe(
      'this code fence is not closed before the `mermaid` fence below it, so that diagram is part of it: it does not render and is not checked',
    );
    expect(three.error.message).toBe(
      'this code fence is not closed before the 3 `mermaid` fences below it, so those diagrams are part of it: they do not render and are not checked',
    );
  });

  it('rejects invalid mermaid syntax', async () => {
    const result = await validateBlock(
      makeBlock('flowchart LR\n  A -->|broken label B'),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
    expect(result.warnings).toEqual([]);
  });

  it('returns semantic findings on a valid diagram with conflicting node labels', async () => {
    const result = await validateBlock(
      makeBlock('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C'),
    );
    // A semantic error does not flip parse validity — the diagram still renders.
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].rule).toBe('duplicate-ids');
    expect(result.warnings[0].severity).toBe('error');
  });
});

describe('syntax error position', () => {
  /** The body line mermaid.js blames, or `undefined` when it locates nothing. */
  const lineOf = async (body: string): Promise<number | undefined> => {
    const result = await validateWithMermaidJS(body);
    expect(result.ok).toBe(false);
    return result.ok ? undefined : result.error.line;
  };

  // Every body puts its one defect on line 3, so the expected answer is always
  // 3 and a fixture that stops failing is caught by `lineOf`'s own assertion.
  // Why the position is built from several signals: see `runMermaidValidation`.
  describe('jison grammars', () => {
    const CASES: ReadonlyArray<readonly [string, string]> = [
      ['bad arrow', 'flowchart TD\n  A --> B\n  B -> C'],
      ['stray token', 'flowchart TD\n  A --> B\n  @@@@'],
      ['unclosed bracket', 'flowchart TD\n  A --> B\n  A[Start'],
      ['unclosed label pipe', 'flowchart TD\n  A --> B\n  A -->|lbl B'],
      ['missing colon', 'sequenceDiagram\n  A->>B: hi\n  Alice-->>John Hello'],
      ['bad cardinality', 'erDiagram\n  A ||--o{ B : has\n  C }}}} D'],
      ['bad relation', 'classDiagram\n  A <|-- B\n  C ^^^^ D'],
      ['unclosed brace', 'classDiagram\n  A <|-- B\n  class Z {'],
      ['unrecognized text', 'C4Context\n  Person(a, "A")\n  ???(b)'],
      ['unclosed series', 'xychart-beta\n  title "X"\n  bar [1, 2'],
    ];

    it.each(CASES)('blames the defect line for a %s', async (_kind, body) => {
      expect(await lineOf(body)).toBe(3);
    });
  });

  // These parse via Langium rather than jison and throw plain errors carrying
  // no `hash`, so every one of them used to report no position at all and
  // collapsed onto the block's opening fence.
  describe('langium grammars', () => {
    const CASES: ReadonlyArray<readonly [string, string]> = [
      ['pie', 'pie\n  "A" : 40\n  bogus line here'],
      ['packet-beta', 'packet-beta\n  0-15: "A"\n  bogus'],
      ['gitGraph', 'gitGraph\n  commit\n  brunch foo'],
      [
        'architecture-beta',
        'architecture-beta\n  group a(cloud)[A]\n  service b(x)[B] in',
      ],
      ['treemap-beta', 'treemap-beta\n"A"\n  "B": notanumber'],
    ];

    it.each(CASES)('blames the defect line for %s', async (_type, body) => {
      expect(await lineOf(body)).toBe(3);
    });

    it('reports a column for a langium error', async () => {
      // Langium prints `on line N, column C:`; jison prints no column here.
      const result = await validateWithMermaidJS('pie\n  "A" : 40\n  bogus');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.col).toBe(3);
    });
  });

  // An unterminated block construct — the everyday "forgot `end`" — makes jison
  // fail on the EOF token, whose `loc` sits on the line *after* the body. Left
  // alone that points past the diagram: at the closing fence in Markdown, or at
  // a line that does not exist in a `.mmd` file.
  describe('errors at end of input', () => {
    const CASES: ReadonlyArray<readonly [string, string]> = [
      ['flowchart subgraph', 'flowchart TD\n  A --> B\n  subgraph S'],
      ['sequence loop', 'sequenceDiagram\n  A->>B: hi\n  loop every day'],
      ['sequence alt', 'sequenceDiagram\n  A->>B: hi\n  alt is it'],
    ];

    it.each(CASES)(
      'stays inside the body for an unclosed %s',
      async (_kind, body) => {
        expect(await lineOf(body)).toBe(body.split('\n').length);
      },
    );
  });

  // Most jison errors name a token that sits on one line, so `loc.first_line`
  // and `loc.last_line` agree. These are the cases where they diverge, and the
  // two ends stop meaning the same thing — see `jisonPosition`.
  describe('tokens that span a newline', () => {
    // The offending character sits on line 3; `first_line` is line 2, where the
    // whitespace run leading up to it began.
    const WITH_TOKEN: ReadonlyArray<readonly [string, string]> = [
      ['erDiagram', 'erDiagram\n  A ||--o{ B : has\n  @@@@'],
      [
        'erDiagram with another stray token',
        'erDiagram\n  A ||--o{ B : has\n  ####',
      ],
      ['timeline', 'timeline\n  2024 : a\n  ::: bad'],
      ['timeline after a title', 'timeline\n  title T\n  ::: bad'],
      ['journey', 'journey\n  section S\n  ::::'],
    ];

    it.each(WITH_TOKEN)(
      'blames the line the token sits on for %s',
      async (_type, body) => {
        expect(await lineOf(body)).toBe(3);
      },
    );

    it.each(WITH_TOKEN)(
      'agrees with the line mermaid cites for %s',
      async (_type, body) => {
        // A diagnostic printed as `file:2:1: Parse error on line 3` contradicts
        // itself in public. Both numbers are body-relative here, so they must be
        // the same number. `raw` is where mermaid's citations live now; the
        // translated `message` cites nothing, so it cannot contradict anything.
        const result = await validateWithMermaidJS(body);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        const cited = /on line (\d+)/.exec(result.error.raw ?? '');
        expect(cited).not.toBeNull();
        expect(Number(cited?.[1])).toBe(result.error.line);
      },
    );

    // The other half of the divergence: with no token in `hash.text` the lexer
    // ran off the end of an unterminated construct and swallowed every line
    // below it, so `last_line` is where scanning gave up, not where the defect
    // is. `first_line` opens the construct, and stays the answer.
    const UNTERMINATED: ReadonlyArray<readonly [string, string]> = [
      ['bracket', 'flowchart TD\n  A[Start --> B\n  C --> D'],
      ['paren', 'flowchart TD\n  A(Start --> B\n  C --> D'],
      ['brace', 'flowchart TD\n  A{Start --> B\n  C --> D'],
      ['quote', 'flowchart TD\n  A["Start] --> B\n  C --> D'],
    ];

    it.each(UNTERMINATED)(
      'blames the opening line for an unterminated %s',
      async (_kind, body) => {
        expect(await lineOf(body)).toBe(2);
      },
    );
  });

  // mermaid parses a preprocessed copy of the diagram, so anything it strips
  // first — frontmatter, `%%{init}%%` directives, `%%` comments, leading blank
  // lines — shifts every number it reports. That bites this project especially:
  // its own suppression directives are `%%` comments, so a diagram carrying one
  // had misplaced diagnostics. See `parsedLineToBodyLine`.
  describe('bodies mermaid preprocesses', () => {
    const CASES: ReadonlyArray<readonly [string, string]> = [
      ['a leading %% comment', '%% note\nflowchart TD\n  A --> B\n  B -> C'],
      ['an interior %% comment', 'flowchart TD\n%% note\n  A --> B\n  B -> C'],
      ['two %% comments', '%% a\n%% b\nflowchart TD\n  A --> B\n  B -> C'],
      ['frontmatter', '---\ntitle: T\n---\nflowchart TD\n  A --> B\n  B -> C'],
      [
        'a %%{init}%% directive',
        '%%{init: {"theme":"dark"}}%%\nflowchart TD\n  A --> B\n  B -> C',
      ],
      ['a leading blank line', '\nflowchart TD\n  A --> B\n  B -> C'],
      ['a Langium grammar', '%% note\npie\n  "A" : 40\n  bogus here'],
    ];

    // Every body ends with its one defect, so the answer is always the last
    // line however many lines were stripped above it.
    it.each(CASES)('blames the defect line past %s', async (_kind, body) => {
      expect(await lineOf(body)).toBe(body.split('\n').length);
    });

    it('shifts by exactly what mermaid strips, not by a fixed guess', async () => {
      // A drift guard that asks mermaid rather than hardcoding: the same defect,
      // with and without a comment above it, must be blamed one line apart. If
      // upstream changes what it strips, our replication stops agreeing here.
      const without = 'flowchart TD\n  A --> B\n  B -> C';
      const withComment = 'flowchart TD\n%% note\n  A --> B\n  B -> C';
      const bare = await lineOf(without);
      expect(bare).toBe(3);
      expect(await lineOf(withComment)).toBe((bare as number) + 1);
    });

    // The same question for the types mermaid 12 parses with their comments
    // left in (`preserveCommentsWhenParsing` — see `PRESERVES_COMMENTS` in
    // preprocess.ts). Each body ends with its one defect, so the answer is the
    // last line whatever sits above it. If mermaid opts another type in, or
    // one of these out, the matching case is off by the comments it carries.
    it.each([
      ['eventmodeling', 'eventmodeling\n  tf 1 ui A\n  tf 2 cmd B @@@'],
      ['agentflow', 'agentflow TB\n  a["A"] --> b["B"]\n  @@@@'],
    ])(
      'counts comment lines for %s, which mermaid leaves in',
      async (_t, body) => {
        const [header, ...rest] = body.split('\n');
        for (const variant of [
          body,
          `%% note\n${body}`,
          `${header}\n%% note\n${rest.join('\n')}`,
          `\n\n${body}`,
          `---\ntitle: T\n---\n%% note\n${body}`,
          `%%{init: {"theme":"dark"}}%%\n${body}`,
        ]) {
          expect(await lineOf(variant), JSON.stringify(variant)).toBe(
            variant.split('\n').length,
          );
        }
      },
    );

    it.each([
      ['usecase-beta', 'usecase-beta\n  actor A\n  @@@@'],
      ['swimlane-beta', 'swimlane-beta LR\n  a[A] --> b[B]\n  @@@@'],
      ['cynefin-beta', 'cynefin-beta\n  complex\n    "A"\n  @@@@'],
    ])(
      'strips comment lines for %s like every other type',
      async (_t, body) => {
        const [header, ...rest] = body.split('\n');
        for (const variant of [
          body,
          `%% note\n${body}`,
          `${header}\n%% note\n${rest.join('\n')}`,
          `---\ntitle: T\n---\n%% note\n${body}`,
        ]) {
          expect(await lineOf(variant), JSON.stringify(variant)).toBe(
            variant.split('\n').length,
          );
        }
      },
    );
  });

  // jison takes `first_column` from where the *previous* token ended, so it
  // lands on the whitespace before the defect — and sometimes past the end of
  // the line entirely. `hash.text` carries the real token; see `refineColumn`.
  describe('column', () => {
    const colOf = async (body: string): Promise<number | undefined> => {
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      return result.ok ? undefined : result.error.col;
    };

    const CASES: ReadonlyArray<readonly [string, string, number]> = [
      ['bad arrow', 'flowchart TD\n  A --> B\n  B -> C', 5],
      ['indented defect', 'flowchart TD\n  A --> B\n      B -> C', 9],
      ['stray token', 'flowchart TD\n  A --> B\n  @@@@', 3],
      ['er cardinality', 'erDiagram\n  A ||--o{ B : has\n  C }}}} D', 5],
      ['unclosed series', 'xychart-beta\n  title "X"\n  bar [1, 2', 11],
      ['langium column', 'pie\n  "A" : 40\n  bogus', 3],
    ];

    it.each(CASES)('points at the %s', async (_kind, body, want) => {
      expect(await colOf(body)).toBe(want);
    });

    it('never points past the end of the line it lands on', async () => {
      // jison named column 19 on a six-character line, and 11 on a nine — a
      // caret with nowhere to land. Measure against the line the diagnostic
      // actually reports rather than assuming which line that is, so this keeps
      // checking the column against the string it is a column of even if the
      // blamed line moves.
      for (const body of [
        'erDiagram\n  A ||--o{ B : has\n  @@@@',
        'timeline\n  2024 : a\n  ::: bad',
        'classDiagram\n  A <|-- B\n  C ^^^^ D',
      ]) {
        const result = await validateWithMermaidJS(body);
        expect(result.ok).toBe(false);
        if (result.ok) continue;
        const { line, col } = result.error;
        expect(line).toBeDefined();
        expect(col).toBeDefined();
        const blamed = body.split('\n')[(line as number) - 1];
        expect(blamed).toBeDefined();
        expect(col).toBeGreaterThanOrEqual(1);
        expect(col).toBeLessThanOrEqual(blamed.length);
      }
    });
  });

  it('blames the last consumed line when input runs out mid-construct', async () => {
    // radar-beta hits Chevrotain's end-of-input sentinel, which carries no
    // position — mermaid prints a literal `on line ?, column ?`, so neither the
    // offending token nor the prose names a line. The last token the parser did
    // consume is positioned, and it sits on the line holding the unclosed `{`.
    for (const [body, line] of [
      ['radar-beta\n  axis a, b\n  curve x{1, 2', 3],
      ['radar-beta\n  axis a, b\n  curve x{1, 2}\n  curve y{3, 4', 4],
    ] as const) {
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      // mermaid's own prose still says `?`: the position is our inference, not
      // its own — and that prose is now reached through `raw`.
      expect(result.error.raw).toContain('on line ?');
      expect(result.error.line).toBe(line);
      const blamed = body.split('\n')[line - 1];
      expect(result.error.col).toBeGreaterThanOrEqual(1);
      expect(result.error.col).toBeLessThanOrEqual(blamed.length);
    }
  });

  // Some failures are not parse errors at all: the diagram parses, and the
  // module's own post-parse checks reject what it built. Those are thrown as
  // plain `Error`s with no `hash`, no `result` and no cited line — every signal
  // above comes back empty. Re-parsing prefixes of the body finds the line that
  // first provokes the same error; see `bisectedLine`.
  describe('diagram-level checks that carry no position', () => {
    const CASES: ReadonlyArray<readonly [string, string]> = [
      ['mindmap second root', 'mindmap\n  root((A))\n  root((B))'],
      ['gitGraph unknown branch', 'gitGraph\n  commit\n  checkout nope'],
      ['gitGraph self-merge', 'gitGraph\n  commit\n  branch dev\n  merge dev'],
      [
        'gitGraph duplicate branch',
        'gitGraph\n  commit\n  branch dev\n  commit\n  branch dev',
      ],
      ['packet-beta gap', 'packet-beta\n  0-7: "A"\n  0-7: "B"'],
      [
        'architecture-beta missing parent',
        'architecture-beta\n  group g\n  service a(icon)[A] in nope',
      ],
    ];

    // Every body puts its offending construct on its last line.
    it.each(CASES)(
      'blames the offending line for a %s',
      async (_kind, body) => {
        expect(await lineOf(body)).toBe(body.split('\n').length);
      },
    );

    it('blames the second root, not the last line', async () => {
      // The narrowing is real, not an artifact of the defect being last.
      expect(
        await lineOf('mindmap\n  root((A))\n  root((B))\n  root((C))'),
      ).toBe(3);
    });

    it('counts body lines, not the preprocessed copy mermaid parsed', async () => {
      // Bisection slices the body itself, so the line it returns is already
      // body-relative and must not be mapped a second time.
      expect(
        await lineOf('%% note\nmindmap\n  root((A))\n  root((B))\n  root((C))'),
      ).toBe(4);
    });

    it('points the column at the start of the blamed line', async () => {
      // No signal carries a column either, so the caret lands on the line's
      // first non-blank character rather than an invented offset.
      const result = await validateWithMermaidJS(
        'gitGraph\n  commit\n      checkout nope',
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.col).toBe(7);
    });
  });

  describe('module-raised errors with explicit line citations', () => {
    it('blames the cited line rather than falling through to bisection for treeView unexpected indentation', async () => {
      const body = 'treeView-beta\n  root\n  ├── a\n  └── b';
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      // Mermaid cites Line 2; bisection would fall through to line 3.
      expect(result.error.line).toBe(2);
      expect(result.error.raw).toContain(
        'Line 2: Unexpected indentation without box-drawing characters.',
      );
      expect(result.error.message).toContain(
        'Line 2: Unexpected indentation without box-drawing characters.',
      );
    });

    it('blames the cited line for treeView empty node', async () => {
      const body = 'treeView-beta\nroot\n├── a\n└── ';
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.line).toBe(4);
      expect(result.error.raw).toContain('Line 4: Empty node');
    });

    it('maps treeView citations across preprocessed comments', async () => {
      const body = '%% comment\ntreeView-beta\n  root\n  ├── a\n  └── b';
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.line).toBe(3);
      expect(result.error.raw).toContain('Line 3: Unexpected indentation');
    });

    // usecase-beta (mermaid 12) ends every failure with `at line N, column M
    // [start,end)`. The citation gives the column bisection never could.
    it('reads the line and column usecase-beta cites at the end of its message', async () => {
      const result = await validateWithMermaidJS(
        'usecase-beta\n  actor A\n  usecase "open',
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.line).toBe(3);
      expect(result.error.col).toBe(11);
      expect(result.error.raw).toContain(' at line 3, column 11 [');
    });

    it('maps usecase-beta citations across preprocessed comments and frontmatter', async () => {
      const body =
        '---\ntitle: T\n---\n%% note\nusecase-beta\n  actor A\n  @@@@';
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      // mermaid counted three lines: the frontmatter and the comment are gone.
      expect(result.error.line).toBe(7);
      expect(result.error.raw).toContain(' at line 7, column 3 [');
    });

    it('locates a usecase-beta conflict at the repeat, not the first declaration', async () => {
      const result = await validateWithMermaidJS(
        '---\ntitle: T\n---\nusecase-beta\n  "Reset password"\n  Reset_password("Other")',
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.line).toBe(6);
      expect(result.error.col).toBe(3);
      expect(result.error.message).toBe(result.error.raw);
      expect(result.error.raw).toBe(
        'Generated ID \'Reset_password\' collides with another declaration at line 6, column 3 [34,48); previous declaration at line 5, column 4 [16,30) (label "Reset password")',
      );
    });

    // eventmodeling's duplicate-frame check (mermaid 12.1) cites the repeat in
    // the text it parsed: comments kept, frontmatter gone.
    it('maps the line in an eventmodeling duplicate-frame error', async () => {
      const body =
        '---\ntitle: T\n---\n%% note\neventmodeling\n  tf 1 ui A\n  %% and\n  tf 1 ui B';
      const result = await validateWithMermaidJS(body);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.line).toBe(8);
      expect(result.error.raw).toBe(
        'Duplicate event modeling frame ID "1" on line 8',
      );
      expect(result.error.message).toBe(result.error.raw);
    });
  });

  it('reports no position when mermaid locates none', async () => {
    // An unrecognized type is located by nothing at all: no `hash`, no
    // `result`, and a message that is the user's own body echoed back.
    const result = await validateWithMermaidJS('notADiagram\n  a\n  b');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.line).toBeUndefined();
  });

  it('does not mine a position out of an echoed diagram body', async () => {
    // An unrecognized type makes mermaid quote the whole body back. Any number
    // in there is the user's own text, not a citation.
    const result = await validateWithMermaidJS(
      'notADiagram\n  Parse error on line 9: whatever',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.raw).toContain('No diagram type detected');
      // And the echoed body is not mined for a position by the translation
      // either: the citation the user typed stays theirs.
      expect(result.error.line).toBeUndefined();
    }
  });
});

describe('validateWithMermaidJS', () => {
  it('accepts a valid flowchart', async () => {
    const result = await validateWithMermaidJS('flowchart LR\n  A --> B');
    expect(result.ok).toBe(true);
  });

  it('rejects invalid syntax', async () => {
    const result = await validateWithMermaidJS(
      'flowchart LR\n  A -->|broken label B',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBeTruthy();
  });
});

// `message` is now the translated text and cites no line at all; mermaid's own
// wording moves to `raw`, which is what carries the citations and therefore
// what `mapParserMessageLines` acts on. See `ValidationError`.
describe('translated parser errors', () => {
  it('translates a missing sequence colon and keeps mermaid text in raw', async () => {
    const result = await validateWithMermaidJS(
      'sequenceDiagram\n  Alice->>Bob hello',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('sequence message is missing a colon');
    expect(result.error.suggestion).toBe('  Alice->>Bob: hello');
    expect(result.error.fixable).toBe(true);
    expect(result.error.raw).toContain("Expecting 'TXT'");
    expect(result.error.line).toBe(2);
  });

  it('names the likely diagram type instead of echoing the body', async () => {
    const result = await validateWithMermaidJS('flowchat LR\n  A --> B');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe(
      'unknown diagram type `flowchat`; did you mean `flowchart`?',
    );
    expect(result.error.message).not.toContain('A --> B');
    expect(result.error.raw).toContain('No diagram type detected');
  });

  it('maps the citations in raw and leaves message citing nothing', async () => {
    // The leading `%%` comment is stripped before mermaid counts lines, so the
    // defect on body line 4 is cited as line 3 — a body whose mapping is
    // observable, so "raw was mapped" is a claim with teeth.
    const result = await validateWithMermaidJS(
      '%% note\nflowchart TD\n  A --> B\n  B -> C',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.line).toBe(4);
    expect(result.error.raw).toContain('Parse error on line 4:');
    expect(result.error.message).not.toMatch(/on line \d/);
  });

  it('never runs a suggestion through the citation mapper', async () => {
    // The corrected line quotes the author's own text back, and here that text
    // spells out a citation the mapper would happily rewrite: `on line 2`
    // starts the line, exactly where `mapParserMessageLines` looks. The `%%`
    // comment makes the mapping a visible +1, so a suggestion that had been
    // mapped would read `on line 3` instead.
    const result = await validateWithMermaidJS(
      '%% note\nsequenceDiagram\n  Parse error on line 2->>Bob hello',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.suggestion).toBe(
      '  Parse error on line 2->>Bob: hello',
    );
    // The same +1 that the suggestion must not receive, applied where it belongs.
    expect(result.error.raw).toContain('Parse error on line 3:');
  });
});

describe('validateBlock: types merman accepts without parsing', () => {
  // merman returns MERMAN_OK for these bodies, so the fast path would return
  // early and mermaid.js — the authoritative parser — would never see them.
  // See #153.
  it.each(['agentflow', 'agentflow-beta'])(
    'rejects an %s body with a stray token',
    async (header) => {
      const result = await validateBlock(
        makeBlock(`${header} TB\n  a["A"] --> b["B"]\n  @@@@`),
      );
      expect(result.ok).toBe(false);
      expect(result).toHaveProperty('error.message');
    },
  );

  it('still accepts a valid agentflow diagram', async () => {
    const result = await validateBlock(
      makeBlock('agentflow TB\n  a["A"] --> b["B"]'),
    );
    expect(result.ok).toBe(true);
  });

  it('rejects an eventmodeling body with a stray token', async () => {
    const result = await validateBlock(
      makeBlock('eventmodeling\n  tf 1 ui A\n  @@@@'),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('rejects an eventmodeling frame with a trailing arrow', async () => {
    const result = await validateBlock(
      makeBlock('eventmodeling\n  tf 1 ui A "x" ->> 1'),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('rejects a kanban body with unrecognized text', async () => {
    const result = await validateBlock(makeBlock('kanban\n  @@@@ !!!! ####'));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  // merman 0.12 skips the unrecognized line instead of failing on it.
  it.each(['classDiagram', 'classDiagram-v2'])(
    'rejects a %s body with a line of unrecognized text',
    async (header) => {
      const result = await validateBlock(
        makeBlock(`${header}\n  Animal <|-- Duck\n  @@@@`),
      );
      expect(result.ok).toBe(false);
      expect(result).toHaveProperty('error.message');
    },
  );

  it.each(['block', 'block-beta'])(
    'rejects a %s body with a doubled end',
    async (header) => {
      const result = await validateBlock(
        makeBlock(`${header}\n  a b\n  end end`),
      );
      expect(result.ok).toBe(false);
      expect(result).toHaveProperty('error.message');
    },
  );

  it('rejects a mindmap node of unbalanced shape delimiters', async () => {
    const result = await validateBlock(
      makeBlock('mindmap\n  root\n    A\n    ))(('),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('still accepts a valid class diagram', async () => {
    const result = await validateBlock(
      makeBlock('classDiagram\n  Animal <|-- Duck'),
    );
    expect(result.ok).toBe(true);
  });

  it('still accepts a valid block diagram', async () => {
    const result = await validateBlock(makeBlock('block-beta\n  a b'));
    expect(result.ok).toBe(true);
  });

  it('still accepts a valid mindmap', async () => {
    const result = await validateBlock(makeBlock('mindmap\n  root\n    A'));
    expect(result.ok).toBe(true);
  });

  it('still accepts a valid eventmodeling diagram', async () => {
    const result = await validateBlock(
      makeBlock('eventmodeling\n  tf 1 ui Screen'),
    );
    expect(result.ok).toBe(true);
  });

  it('still accepts a valid kanban diagram', async () => {
    const result = await validateBlock(
      makeBlock('kanban\n  Todo\n    id1[Task]'),
    );
    expect(result.ok).toBe(true);
  });
});

describe('validateBlock: flowchart directions merman does not check', () => {
  // merman accepts any direction token; mermaid's grammar accepts only a fixed
  // set, case-sensitively. Taking the fast path on merman's verdict means a
  // diagram that cannot render reports no syntax error at all. See #153.
  it('rejects an unrecognized flowchart direction', async () => {
    const result = await validateBlock(makeBlock('flowchart ZZZZ\n  A --> B'));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('rejects a lowercase flowchart direction', async () => {
    const result = await validateBlock(makeBlock('flowchart lr\n  A --> B'));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('rejects an unrecognized graph direction', async () => {
    const result = await validateBlock(makeBlock('graph td\n  A --> B'));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it.each(['TB', 'TD', 'BT', 'RL', 'LR', 'v', '^', '<', '>'])(
    'still accepts the %s direction',
    async (dir) => {
      const result = await validateBlock(
        makeBlock(`flowchart ${dir}\n  A --> B`),
      );
      expect(result.ok).toBe(true);
    },
  );

  it('still accepts a flowchart with no direction', async () => {
    const result = await validateBlock(makeBlock('flowchart\n  A --> B'));
    expect(result.ok).toBe(true);
  });
});

describe('validateBlock: shapes merman accepts that mermaid rejects', () => {
  // These types parse properly in merman apart from one recognizable shape, so
  // the shape is checked for and the type keeps its fast path.
  it('rejects a treeView body that repeats its header', async () => {
    const result = await validateBlock(
      makeBlock('treeView-beta\ntreeView-beta\nsrc/\n├── index.ts'),
    );
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  it('still accepts a valid treeView diagram', async () => {
    const result = await validateBlock(
      makeBlock('treeView-beta\nsrc/\n├── index.ts'),
    );
    expect(result.ok).toBe(true);
  });

  it.each(['flowchart', 'graph'])(
    'rejects a %s subgraph title that never closes its bracket',
    async (header) => {
      const result = await validateBlock(
        makeBlock(`${header} TD\n  subgraph one[Group A\n    A --> B\n  end`),
      );
      expect(result.ok).toBe(false);
      expect(result).toHaveProperty('error.message');
    },
  );

  it('rejects a subgraph title that closes its quote but not its bracket', async () => {
    const result = await validateBlock(
      makeBlock('flowchart TD\n  subgraph one["T"\n    A --> B\n  end'),
    );
    expect(result.ok).toBe(false);
  });

  it.each([
    ['a bracketed title', 'subgraph one [Title]'],
    ['a quoted title containing brackets', 'subgraph "My [x] title"'],
    ['no title', 'subgraph one'],
  ])('still accepts a subgraph with %s', async (_name, line) => {
    const result = await validateBlock(
      makeBlock(`flowchart TD\n  ${line}\n    A --> B\n  end`),
    );
    expect(result.ok).toBe(true);
  });

  // `flowchart-elk` and `swimlane-beta` are mermaid's flowchart grammar under
  // another header, and merman is loose with them in the same places.
  it.each(['flowchart-elk', 'swimlane-beta'])(
    'rejects a %s subgraph title that never closes its bracket',
    async (header) => {
      const result = await validateBlock(
        makeBlock(`${header} LR\n  subgraph one [Group A\n    a[A]\n  end`),
      );
      expect(result.ok).toBe(false);
    },
  );

  // merman reads styling and `click` statements leniently. Each of these is a
  // parse error in mermaid that merman reports as valid.
  it.each([
    ['a classDef with no styles', 'classDef hot'],
    ['a classDef closed before any style', 'classDef hot;'],
    ['a style with no styles', 'style A'],
    ['a linkStyle with no styles', 'linkStyle default'],
    ['a style list left open by a comma', 'style A fill:#f96,'],
    ['a click with an unterminated tooltip', 'click A "https://x.test" "Open'],
    ['a click with an unterminated URL', 'click A href "https://x.test'],
  ])('rejects %s', async (_name, line) => {
    for (const header of ['flowchart', 'graph', 'flowchart-elk']) {
      const result = await validateBlock(
        makeBlock(`${header} LR\n  A --> B\n  ${line}`),
      );
      expect(result.ok, header).toBe(false);
    }
  });

  // mermaid's flowchart and requirement lexers have no token for a
  // parenthesis inside a styling or `class` statement, so a CSS function such
  // as `rgb(...)` is a parse error there. merman accepts it.
  it.each([
    ['a style', 'style B fill:rgb(1,2,3)'],
    ['a classDef', 'classDef hot fill:rgba(255,0,0,0.5)'],
    ['a linkStyle', 'linkStyle 0 stroke:rgb(0,0,0)'],
    ['a style with a stray closing paren', 'style B fill:x)'],
    ['a class name', 'class B ho(t)'],
  ])('rejects a parenthesis in %s', async (_name, line) => {
    for (const header of ['flowchart', 'graph', 'flowchart-elk']) {
      const result = await validateBlock(
        makeBlock(`${header} LR\n  A --> B\n  ${line}`),
      );
      expect(result.ok, header).toBe(false);
      expect(result).toHaveProperty('error.message');
    }
  });

  it('rejects a parenthesis in a swimlane style', async () => {
    const result = await validateBlock(
      makeBlock('swimlane-beta LR\n  A --> B\n  style B fill:rgb(1,2,3)'),
    );
    expect(result.ok).toBe(false);
  });

  it.each([
    ['a style', 'style r fill:rgb(1,2,3)'],
    ['a classDef', 'classDef hot fill:rgba(255,0,0,0.5)'],
  ])(
    'rejects a parenthesis in a requirementDiagram %s',
    async (_name, line) => {
      const result = await validateBlock(
        makeBlock(
          `requirementDiagram\n  requirement r {\n    id: 1\n  }\n  ${line}`,
        ),
      );
      expect(result.ok).toBe(false);
    },
  );

  // The state grammar reads a style value to the end of the line, so the same
  // value is valid there.
  it('still accepts a parenthesis in a stateDiagram classDef', async () => {
    const result = await validateBlock(
      makeBlock('stateDiagram-v2\n  A --> B\n  classDef hot fill:rgb(1,2,3)'),
    );
    expect(result.ok).toBe(true);
  });

  it.each([
    ['a click callback with arguments', 'click B call cb(1,2)'],
    ['a click URL with parentheses', 'click B "https://x.test/a(b)"'],
    ['a parenthesized node label', 'C["rgb(1,2,3)"]'],
  ])('still accepts %s in a flowchart', async (_name, line) => {
    const result = await validateBlock(
      makeBlock(`flowchart LR\n  A --> B\n  ${line}`),
    );
    expect(result.ok).toBe(true);
  });

  it('rejects a styling statement with no styles that follows a `;`', async () => {
    const result = await validateBlock(
      makeBlock('flowchart LR\n  A --> B;classDef hot'),
    );
    expect(result.ok).toBe(false);
  });

  it.each([
    ['a classDef', 'classDef hot fill:#f96,stroke:#333'],
    ['a classDef closed with `;`', 'classDef hot fill:#f96;'],
    ['a style', 'style A fill:#f96'],
    ['a linkStyle', 'linkStyle 0 stroke:#f96'],
    ['a click with a tooltip', 'click A "https://x.test" "Open this"'],
    ['a click callback', 'click A callback "Tooltip"'],
  ])('still accepts %s', async (_name, line) => {
    const result = await validateBlock(
      makeBlock(`flowchart LR\n  A --> B\n  ${line}`),
    );
    expect(result.ok).toBe(true);
  });

  // mermaid's ER lexer has no rule for whitespace after the last style value,
  // nor for a `;` that does not sit hard against it.
  it.each([
    ['a trailing space', 'style CUSTOMER fill:#f9f '],
    ['a trailing tab', 'style CUSTOMER fill:#f9f\t'],
    ['a space before the closing `;`', 'style CUSTOMER fill:#f9f ;'],
    ['a trailing space on a classDef', 'classDef hot fill:#f9f '],
  ])('rejects an erDiagram style statement with %s', async (_name, line) => {
    const result = await validateBlock(
      makeBlock(`erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ${line}`),
    );
    expect(result.ok).toBe(false);
  });

  it.each([
    ['no trailer', 'style CUSTOMER fill:#f9f,stroke:#333'],
    ['a `;` hard against the value', 'style CUSTOMER fill:#f9f;'],
    ['a CRLF line ending', 'style CUSTOMER fill:#f9f\r'],
  ])(
    'still accepts an erDiagram style statement with %s',
    async (_name, line) => {
      const result = await validateBlock(
        makeBlock(`erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ${line}`),
      );
      expect(result.ok).toBe(true);
    },
  );
});

describe('validateBlock: trailing characters merman trims and mermaid rejects', () => {
  // merman trims a line before reading it. Most of mermaid's grammars do not,
  // so a stray space, tab or comma at the end of a line is a parse error there
  // and a clean bill of health from merman. The bodies are spelled out here
  // because a fixture file loses trailing whitespace to the first editor that
  // trims on save.
  it.each([
    [
      'a space after a requirement `{`',
      'requirementDiagram\n  requirement r { \n    id: 1\n    text: t\n    risk: high\n    verifymethod: test\n  }',
    ],
    [
      'a space after a subgraph title',
      'flowchart LR\n  subgraph one[Title] \n    A --> B\n  end',
    ],
    ['a space after autonumber', 'sequenceDiagram\n  autonumber \n  A->>B: hi'],
    [
      'a tab after a quadrant point',
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  Task A: [0.3, 0.6]\t',
    ],
    [
      'a space after a treeView header',
      'treeView-beta \n  "root"\n    "child"',
    ],
    ['a space after a sankey header', 'sankey-beta \nA,B,10'],
    [
      'a whitespace-only line in a treemap',
      'treemap-beta\n"Root"\n  "A": 5\n    \n  "B": 10',
    ],
    [
      'a comma after a requirement attribute',
      'requirementDiagram\n  requirement r {\n    id: 1,\n    text: t\n    risk: high\n    verifymethod: test\n  }',
    ],
    [
      'a comma after a subgraph id',
      'flowchart LR\n  subgraph Client,\n    UI[Web app]\n  end',
    ],
  ])('rejects %s', async (_name, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error.message');
  });

  // The same check sends these to mermaid.js too, which accepts them: the
  // verdict is unchanged and only the path is slower.
  it.each([
    [
      'a trailing space mermaid tolerates',
      'flowchart LR\n  A --> B \n  B --> C',
    ],
    ['an indented blank line', 'flowchart LR\n  A --> B\n  \n  B --> C'],
    ['CRLF line endings', 'flowchart LR\r\n  A --> B\r\n  B --> C\r\n'],
  ])('still accepts %s', async (_name, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(true);
  });
});

describe('validateBlock: styling and click statements merman reads loosely', () => {
  // `classDef`, `style`, `linkStyle`, `class` and `click` exist in a dozen
  // grammars, and merman accepts malformed ones in all of them.
  it.each([
    ['a bare click', 'flowchart LR\n  A --> B\n  click'],
    [
      'a bare class in a state diagram',
      'stateDiagram-v2\n  [*] --> A\n  class',
    ],
    [
      'a classDef with no styles in a quadrant chart',
      'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]\n  classDef c1',
    ],
    [
      'junk after a class statement',
      'flowchart LR\n  A --> B\n  classDef hot fill:#f96\n  class A hot "x',
    ],
    [
      'a space before the closing `;`',
      'flowchart LR\n  A --> B\n  classDef hot fill:#f96\n  class A hot ;',
    ],
    [
      'a click closed with `;`',
      'flowchart LR\n  A --> B\n  click A "https://x.test" "Open" ;',
    ],
    [
      'a `;` in a requirement diagram statement',
      'requirementDiagram\n  requirement r {\n    id: 1\n    text: t\n    risk: high\n    verifymethod: test\n  }\n  classDef important fill:#f96\n  class r important;',
    ],
    [
      'a `;` closing a C4 title',
      'C4Context\n  title System Context;\n  Person(a, "A")',
    ],
    [
      'punctuation fused to the header of an untrusted type',
      'kanban;\n  Todo\n    id1[Task]\n  @@@@',
    ],
  ])('rejects %s', async (_name, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(false);
  });

  it.each([
    [
      'statements closed with a single `;`',
      'flowchart LR\n  A --> B\n  classDef hot fill:#f96;\n  class A hot;',
    ],
    [
      'a state diagram classDef closed with `;`',
      'stateDiagram-v2\n  [*] --> A\n  classDef movement font-style:italic;\n  class A movement',
    ],
    [
      'a participant that happens to be called `style`',
      'sequenceDiagram\n  style->>Bob: hi',
    ],
  ])('still accepts %s', async (_name, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(true);
  });
});

describe('validateBlock: bodies that always go to mermaid.js', () => {
  // Each of these is a place where merman accepts more than mermaid does, in
  // too many shapes to list, so the whole construct skips the fast path. The
  // broken shapes are invalid parity fixtures; these are the valid ones, which
  // mermaid.js must still accept once it is asked.
  it.each([
    ['a directive', '%%{init: {"theme": "dark"}}%%\nflowchart LR\n  A --> B'],
    ['frontmatter', '---\ntitle: Flow\n---\nflowchart LR\n  A --> B'],
    ['a node data block', 'flowchart LR\n  A@{ shape: rect }\n  A --> B'],
    [
      'a description block',
      'flowchart LR\n  accDescr {\n    Two steps\n  }\n  A --> B',
    ],
    [
      'a click',
      'flowchart LR\n  A --> B\n  click A href "https://example.com"',
    ],
    ['a comment after a statement', 'sequenceDiagram\n  A->>B: hi %% greeting'],
    ['a no-break space in a label', 'flowchart LR\n  A["a\u00a0b"] --> B'],
    ['an id named constructor', 'flowchart LR\n  constructor --> B'],
    ['an empty message', 'sequenceDiagram\n  A->>B:'],
  ])('still accepts a diagram with %s', async (_name, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(true);
  });

  it.each([
    [
      'C4Context',
      'C4Context\n  Person(a, "A")\n  System(b, "B")\n  Rel(a, b, "Uses")',
    ],
    [
      'quadrantChart',
      'quadrantChart\n  x-axis Low --> High\n  y-axis Bad --> Good\n  A: [0.3, 0.6]',
    ],
    ['xychart-beta', 'xychart-beta\n  x-axis [a, b, c]\n  bar [1, 2, 3]'],
    [
      'requirementDiagram',
      'requirementDiagram\n  requirement r {\n    id: 1\n    text: works\n  }',
    ],
    ['treemap-beta', 'treemap-beta\n"A"\n    "B": 1'],
  ])('still accepts a valid %s diagram', async (_type, body) => {
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(true);
  });

  it.each([
    ['a broken click', 'flowchart LR\rA --> B\rclick A call cb\rB --> C'],
    [
      'an unclosed subgraph title',
      'flowchart TD\rsubgraph one[Group A\rA --> B\rend',
    ],
  ])('rejects %s in a body with bare carriage returns', async (_name, body) => {
    // mermaid reads a lone `\r` as a line break; the checks here split on
    // `\n`, so without their own guard they would see one long line.
    const result = await validateBlock(makeBlock(body));
    expect(result.ok).toBe(false);
  });
});

describe('validateBlock: which bodies take the fast path', () => {
  // A stub mermaid of the tested mermaid 12 version that rejects everything. The fast
  // path never asks it, so `ok` says which path a body took: true when
  // merman's verdict was trusted, false when mermaid.js was consulted. Every
  // body below is one merman accepts.
  let stub: { from: 'project'; baseDir: string };
  beforeAll(async () => {
    stub = {
      from: 'project',
      baseDir: await makeMermaidProject({ version: '12.4.1', accept: 'NEVER' }),
    };
  });
  const tookFastPath = async (body: string) =>
    (
      await validateBlock(makeBlock(body), undefined, undefined, {
        mermaid: stub,
      })
    ).ok;

  it.each([
    [
      'a flowchart',
      'flowchart LR\n  A[Start] --> B{Ok?}\n  B -->|yes| C[Done]',
    ],
    [
      'a flowchart with comments and a suppression directive',
      'flowchart LR\n  %% the happy path\n  %% mermaid-lint-disable-next-line no-self-loop\n  A --> A',
    ],
    [
      'a styled flowchart',
      'flowchart LR\n  A --> B\n  classDef hot fill:#f96;\n  class A hot',
    ],
    [
      'plain accessibility lines',
      'flowchart LR\n  accTitle: Checkout\n  accDescr: Two steps\n  A --> B',
    ],
    ['CRLF line endings', 'flowchart LR\r\n  A --> B\r\n  B --> C'],
    [
      'a sequence diagram',
      'sequenceDiagram\n  participant A\n  A->>B: hello\n  B-->>A: hi',
    ],
    [
      'a state diagram',
      'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy: start\n  Busy --> [*]',
    ],
    ['an ER diagram', 'erDiagram\n  CUSTOMER ||--o{ ORDER : places'],
    [
      'a gantt chart',
      'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section A\n  Task :a1, 2024-01-01, 3d',
    ],
    ['a pie chart', 'pie title Pets\n  "Dogs" : 386\n  "Cats" : 85'],
    ['a journey', 'journey\n  title Day\n  section Work\n    Code: 5: Me'],
    ['a timeline', 'timeline\n  title History\n  2020 : Start'],
    ['a git graph', 'gitGraph\n  commit\n  branch dev\n  commit'],
    [
      'a flowchart with every shape, labels and subgraph titles',
      'flowchart LR\n  subgraph one [Group A]\n    A([Start]) --> B[(Store)]\n  end\n  subgraph two ["Group B (new)"]\n    C{Done?} -->|no| D["retry()"]\n  end\n  B --> C',
    ],
    [
      'a flowchart with styled edges',
      'flowchart LR\n  A --> B\n  A --> C\n  style A fill:#f00,stroke:#333\n  linkStyle 0,1 stroke:#f00,stroke-width:2px',
    ],
    [
      'a git graph with ordinary branch names',
      'gitGraph\n  commit\n  branch develop\n  commit\n  branch feature/login\n  commit\n  checkout develop\n  merge feature/login\n  checkout main\n  merge develop tag: "v1.0"',
    ],
    [
      'a state diagram with notes and a class',
      'stateDiagram-v2\n  [*] --> Idle\n  note right of Idle : Ready\n  Idle --> Busy : start\n  note left of Busy\n    Two lines\n    here\n  end note\n  Busy:::hot --> [*]\n  classDef hot fill:red',
    ],
    [
      'a sequence diagram with activations and a lost message',
      'sequenceDiagram\n  A->>+B: hi\n  B-->>-A: bye\n  A-xB: lost',
    ],
    [
      'an ER diagram with attributes',
      'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string id PK\n    string name "full name"\n  }',
    ],
  ])('trusts merman for %s', async (_name, body) => {
    expect(await tookFastPath(body)).toBe(true);
  });

  it.each([
    ['a directive', '%%{init: {"theme": "dark"}}%%\nflowchart LR\n  A --> B'],
    ['frontmatter', '---\ntitle: Flow\n---\nflowchart LR\n  A --> B'],
    ['a node data block', 'flowchart LR\n  A@{ shape: rect }\n  A --> B'],
    ['an empty string', 'sequenceDiagram\n  A->>B: say ""'],
    ['a no-break space', 'flowchart LR\n  A["a\u00a0b"] --> B'],
    ['an id named constructor', 'flowchart LR\n  constructor --> B'],
    [
      'a description block',
      'flowchart LR\n  accDescr {\n    Two steps\n  }\n  A --> B',
    ],
    ['an empty comment', 'flowchart LR\n  %%\n  A --> B'],
    ['a comment after a statement', 'sequenceDiagram\n  A->>B: hi %% greeting'],
    ['a line ending in a colon', 'sequenceDiagram\n  A->>B:'],
    [
      'a click',
      'flowchart LR\n  A --> B\n  click A href "https://example.com"',
    ],
    [
      'a click after a semicolon',
      'flowchart LR\n  A --> B;click A href "https://example.com"',
    ],
    ['a class after a semicolon', 'flowchart LR\n  A --> B;class A hot'],
    ['bare carriage returns', 'flowchart LR\r  A --> B\r  B --> C'],
    // Each body below is valid and trips one of the shape checks for the
    // common types, which are broader than the defects they look for.
    [
      'a linkStyle with a color and a closing semicolon',
      'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00, stroke-width:2px;',
    ],
    ['empty brackets in edge text', 'flowchart LR\n  A[x] -- [] --> B'],
    [
      'a space before a parenthesis in edge text',
      'flowchart LR\n  A -- to (x) --> B',
    ],
    [
      'a comma in a subgraph title',
      'flowchart LR\n  subgraph s [One, two]\n    A\n  end',
    ],
    ['the word call in edge text', 'flowchart LR\n  A -- call --> B'],
    [
      'a keyword among the styles',
      'flowchart LR\n  A --> B\n  linkStyle 0 interpolate basis',
    ],
    [
      'a branch name that starts with a digit',
      'gitGraph\n  commit\n  branch 1.0\n  commit',
    ],
    [
      'a branch name that starts with a keyword',
      'gitGraph\n  commit\n  branch commit-fix\n  commit',
    ],
    [
      'two colons on a state line',
      'stateDiagram-v2\n  A : time 10:30\n  A --> B',
    ],
    ['a floating note', 'stateDiagram-v2\n  note "hello" as N'],
    [
      'a note beside the start state',
      'stateDiagram-v2\n  note right of [*] : x\n  [*] --> A',
    ],
    [
      'a state class named after default',
      'stateDiagram-v2\n  classDef defaults fill:red\n  A',
    ],
    [
      'a minus before an x after an arrowhead in message text',
      'sequenceDiagram\n  A->>B: redirect > -x',
    ],
    [
      'a colon before a digit in an ER diagram',
      'erDiagram\n  accTitle: 2024 schema\n  A ||--o{ B : has',
    ],
    [
      'a gantt task that mentions topAxis',
      'gantt\n  dateFormat YYYY-MM-DD\n  section A\n  Fix topAxis :a1, 2024-01-01, 3d',
    ],
  ])('asks mermaid.js about a body with %s', async (_name, body) => {
    expect(await tookFastPath(body)).toBe(false);
  });

  it.each([
    ['ishikawa', 'ishikawa\nProblem\n  Cause'],
    ['Ishikawa-Beta', 'Ishikawa-Beta\nProblem\n  Cause'],
    [
      'C4Context',
      'C4Context\n  Person(a, "A")\n  System(b, "B")\n  Rel(a, b, "Uses")',
    ],
    [
      'quadrantChart',
      'quadrantChart\n  x-axis Low --> High\n  y-axis Bad --> Good\n  A: [0.3, 0.6]',
    ],
    ['xychart-beta', 'xychart-beta\n  x-axis [a, b, c]\n  bar [1, 2, 3]'],
    [
      'requirementDiagram',
      'requirementDiagram\n  requirement r {\n    id: 1\n    text: works\n  }',
    ],
    ['treemap-beta', 'treemap-beta\n"A"\n    "B": 1'],
    ['radar-beta', 'radar-beta\n  axis A, B, C\n  curve c{1, 2, 3}'],
    ['railroad-beta', 'railroad-beta\nr = terminal("a");'],
    ['wardley-beta', 'wardley-beta\ncomponent A [0.1, 0.2]'],
  ])('asks mermaid.js about every %s diagram', async (_header, body) => {
    expect(await tookFastPath(body)).toBe(false);
  });
});

describe('mapParserMessageLines', () => {
  it('maps leading Line N: citation for treeView errors', () => {
    const msg =
      'Line 2: Unexpected indentation without box-drawing characters. In box-drawing format, use ├── or └── prefixes for indented nodes.';
    expect(mapParserMessageLines(msg, (n) => n + 7)).toBe(
      'Line 9: Unexpected indentation without box-drawing characters. In box-drawing format, use ├── or └── prefixes for indented nodes.',
    );
  });

  it('maps leading Line N: citation for treeView empty node errors', () => {
    const msg =
      'Line 4: Empty node — expected a filename or directory name after the box-drawing prefix';
    expect(mapParserMessageLines(msg, (n) => n + 5)).toBe(
      'Line 9: Empty node — expected a filename or directory name after the box-drawing prefix',
    );
  });

  it('preserves leading horizontal whitespace on module citations', () => {
    const msg = '  Line 2: Unexpected indentation';
    expect(mapParserMessageLines(msg, (n) => n + 3)).toBe(
      '  Line 5: Unexpected indentation',
    );
  });

  it('does not rewrite arbitrary mid-message occurrences of Line N:', () => {
    const msg = 'some unrelated prose Line 12: filename';
    expect(mapParserMessageLines(msg, (n) => n + 7)).toBe(
      'some unrelated prose Line 12: filename',
    );
  });

  it('does not rewrite user-authored Line N: content on later lines', () => {
    const msg = 'Some error header\nLine 12: user-authored content';
    expect(mapParserMessageLines(msg, (n) => n + 7)).toBe(
      'Some error header\nLine 12: user-authored content',
    );
  });

  it('does not match when preceded by a newline', () => {
    const msg = '\nLine 2: Unexpected indentation';
    expect(mapParserMessageLines(msg, (n) => n + 7)).toBe(
      '\nLine 2: Unexpected indentation',
    );
  });

  it('maps the trailing citation usecase-beta ends its errors with', () => {
    const msg =
      'Error parsing usecase diagram: Redundant input, expecting EOF but found: @ at line 3, column 3 [25,26)';
    expect(mapParserMessageLines(msg, (n) => n + 7)).toBe(
      'Error parsing usecase diagram: Redundant input, expecting EOF but found: @ at line 10, column 3 [25,26)',
    );
  });

  it('maps only the citation that ends a usecase-beta message', () => {
    // The text before it echoes the author's own tokens, and a use case may
    // well be named "at line 2, column 9 [1,2)".
    const msg =
      "Error parsing usecase diagram: Expecting token of type --> END <-- but found --> 'x at line 2, column 9 [1,2) y' <-- at line 5, column 1 [40,41)";
    expect(mapParserMessageLines(msg, (n) => n + 10)).toBe(
      "Error parsing usecase diagram: Expecting token of type --> END <-- but found --> 'x at line 2, column 9 [1,2) y' <-- at line 15, column 1 [40,41)",
    );
  });

  it('maps both citations in a usecase-beta declaration conflict', () => {
    const msg =
      "ID 'User' has conflicting labels at line 3, column 9 [39,43); previous declaration at line 2, column 9 [21,25)";
    expect(mapParserMessageLines(msg, (n) => n + 4)).toBe(
      "ID 'User' has conflicting labels at line 7, column 9 [39,43); previous declaration at line 6, column 9 [21,25)",
    );
  });

  it('maps a usecase-beta conflict whose ids were generated from labels', () => {
    const msg =
      'Generated ID \'A_b\' collides with another declaration at line 3, column 3 [1,2) (label "A b"); previous declaration at line 2, column 4 [3,4) (label "A-b")';
    expect(mapParserMessageLines(msg, (n) => n + 4)).toBe(
      'Generated ID \'A_b\' collides with another declaration at line 7, column 3 [1,2) (label "A b"); previous declaration at line 6, column 4 [3,4) (label "A-b")',
    );
  });

  it('maps the line in an eventmodeling duplicate-frame error', () => {
    const msg = 'Duplicate event modeling frame ID "1" on line 3';
    expect(mapParserMessageLines(msg, (n) => n + 4)).toBe(
      'Duplicate event modeling frame ID "1" on line 7',
    );
  });

  it('does not rewrite `on line N` in any other module sentence', () => {
    const msg = 'Something else went wrong on line 3';
    expect(mapParserMessageLines(msg, (n) => n + 4)).toBe(msg);
  });
});

describe('caller-supplied mermaid source', () => {
  const project = (baseDir: string) => ({ from: 'project', baseDir }) as const;

  it('project mermaid can accept what the tested 12 rejects', async () => {
    const src = project(
      await makeMermaidProject({ version: '12.9.0', accept: 'A-->' }),
    );
    expect(
      await validateWithMermaidJS('graph TD\n  A-->', { mermaid: src }),
    ).toEqual({ ok: true });
    expect((await validateWithMermaidJS('graph TD\n  A-->')).ok).toBe(false);
  });

  it('project mermaid can reject what the tested 12 and merman accept', async () => {
    const src = project(
      await makeMermaidProject({ version: '12.9.0', accept: 'NEVER' }),
    );
    const result = await validateBlock(
      makeBlock('graph TD\n  A-->B'),
      undefined,
      undefined,
      { mermaid: src },
    );
    expect(result.ok).toBe(false);
  });

  it('the tested mermaid 12 version keeps the fast path', async () => {
    const src = project(
      await makeMermaidProject({ version: '12.4.1', accept: 'NEVER' }),
    );
    const result = await validateBlock(
      makeBlock('graph TD\n  A-->B'),
      undefined,
      undefined,
      { mermaid: src },
    );
    expect(result.ok).toBe(true);
  });

  it('leaves structural checks to run without loading mermaid', async () => {
    const missing = project(join(tmpdir(), 'mermaid-lint-no-such-project'));
    const result = await validateBlock(makeBlock('   '), undefined, undefined, {
      mermaid: missing,
    });
    expect(result.ok).toBe(false);
  });

  it('propagates a MermaidSourceError', async () => {
    const missing = project(join(tmpdir(), 'mermaid-lint-no-such-project'));
    await expect(
      validateBlock(makeBlock('graph TD\n  A-->B'), undefined, undefined, {
        mermaid: missing,
      }),
    ).rejects.toBeInstanceOf(MermaidSourceError);
  });
});
