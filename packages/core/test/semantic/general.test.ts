import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMermaidBlocks } from '../../src/extract.js';
import { fixBlockBody } from '../../src/fix.js';
import { locateHeader } from '../../src/header.js';
import type { ResolvedRules } from '../../src/rules.js';
import { RULE_DEFAULTS, RULE_METADATA, resolveRules } from '../../src/rules.js';
import { checkSemantics } from '../../src/semantic/index.js';
import {
  alone,
  block,
  only,
  superlinearGrowth,
  timeGrowth,
} from './helpers.js';

describe('prefer-flowchart rule', () => {
  it('flags the legacy `graph` keyword (warn)', () => {
    const b = block('graph LR\n  A --> B', 'graph');
    const warnings = only(b, 'prefer-flowchart');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
    expect(warnings[0].message).toContain('flowchart');
  });

  it('does not flag `flowchart`', () => {
    const b = block('flowchart LR\n  A --> B', 'flowchart');
    expect(only(b, 'prefer-flowchart')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram prefer-flowchart', () => {
    const b = block(
      'graph LR\n  %% mermaid-lint-disable-diagram prefer-flowchart: legacy suppression test\n  A --> B',
      'graph',
    );
    expect(only(b, 'prefer-flowchart')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = block('graph LR\n  A --> B', 'graph');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'prefer-flowchart': 'off',
    };
    expect(only(b, 'prefer-flowchart', rules)).toEqual([]);
  });
});

describe('require-direction rule', () => {
  it('flags a flowchart with no direction (warn)', () => {
    const b = block('flowchart\n  A --> B', 'flowchart');
    const warnings = only(b, 'require-direction');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('TD');
  });

  it('does not flag a flowchart with an explicit direction', () => {
    for (const dir of ['TB', 'TD', 'BT', 'RL', 'LR']) {
      const b = block(`flowchart ${dir}\n  A --> B`, 'flowchart');
      expect(only(b, 'require-direction')).toEqual([]);
    }
  });

  it('flags a directionless graph too', () => {
    const b = block('graph\n  A --> B', 'graph');
    expect(only(b, 'require-direction')).toHaveLength(1);
  });

  it('ignores leading comment lines when finding the keyword', () => {
    const b = block('%% a title\nflowchart LR\n  A --> B', 'flowchart');
    expect(only(b, 'require-direction')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram require-direction', () => {
    const b = block(
      'flowchart\n  %% mermaid-lint-disable-diagram require-direction: legacy suppression test\n  A --> B',
      'flowchart',
    );
    expect(only(b, 'require-direction')).toEqual([]);
  });
});

describe('no-experimental rule', () => {
  it('flags a *-beta diagram type (warn)', () => {
    const b = block('xychart-beta\n  title "x"', 'xychart-beta');
    const warnings = only(b, 'no-experimental');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('xychart-beta');
  });

  it('does not flag a stable diagram type', () => {
    const b = block('flowchart LR\n  A --> B', 'flowchart');
    expect(only(b, 'no-experimental')).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram no-experimental', () => {
    const b = block(
      'sankey-beta\n%% mermaid-lint-disable-diagram no-experimental: legacy suppression test\nA,B,1',
      'sankey-beta',
    );
    expect(only(b, 'no-experimental')).toEqual([]);
  });

  it('returns [] when configured off', () => {
    const b = block('packet-beta\n  0-7: "x"', 'packet-beta');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'no-experimental': 'off',
    };
    expect(only(b, 'no-experimental', rules)).toEqual([]);
  });
});

// mermaid reads frontmatter that only comments or blank lines precede, and
// draws the diagram with its title and config. (A rule reported it while
// mermaid 12, which did not, was supported: `frontmatter-must-be-first`.)
describe('frontmatter below a comment or blank line', () => {
  function fenced(...body: string[]): Block {
    const [b] = extractMermaidBlocks(
      'test.md',
      ['```mermaid', ...body, '```'].join('\n'),
    );
    return b;
  }

  it('reports nothing for the placement itself', () => {
    const comment = fenced(
      '%% a note',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A --> B',
    );
    const blank = fenced(
      '',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A --> B',
    );
    for (const b of [comment, blank]) {
      expect(b.type).toBe('---');
      expect(checkSemantics(b, resolveRules())).toEqual([]);
    }
  });

  // The diagram below such a block is an ordinary one, so its own type's
  // rules check it, at their usual lines.
  it("runs the diagram type's rules below it", () => {
    const b = fenced(
      '%% a note',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A[Start] --> B',
      '  A[Begin] --> C',
    );
    expect(b.type).toBe('---');
    const findings = only(b, 'duplicate-ids');
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(7);
  });

  it('keeps a suppression directive above it', () => {
    const b = fenced(
      '%% mermaid-lint-disable duplicate-ids: legacy labels',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A[Start] --> B',
      '  A[Begin] --> C',
    );
    expect(only(b, 'duplicate-ids')).toEqual([]);
  });
});

describe('click-target-not-found rule', () => {
  // Off by default (false-positive risk: mermaid resolves a click href
  // against the rendered page URL, not the source file on disk — see the
  // rationale beside `RULE_METADATA['click-target-not-found']`). Every test
  // below that exercises the rule's actual matching/skip logic opts it on
  // explicitly, the same pattern the other rules' "returns [] when
  // configured off" tests use, just inverted: this rule needs an explicit
  // *on* override to be exercised at all.
  const WARN_ON: ResolvedRules = {
    ...RULE_DEFAULTS,
    'click-target-not-found': 'warn',
  };

  // Every `click`-line test below writes its `body` to a real temp file and
  // builds the matching `Block` in one step, so the diagram source appears
  // exactly once per test instead of twice (as a file-write argument and
  // again as a separately typed `body` field). `extraFiles` writes sibling
  // files into the same temp dir first, for tests whose target must resolve.
  function clickBlock(
    body: string,
    type = 'flowchart',
    extraFiles: Record<string, string> = {},
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-click-target-'));
    for (const [name, content] of Object.entries(extraFiles)) {
      writeFileSync(join(dir, name), content);
    }
    const path = join(dir, 'diagram.mmd');
    writeFileSync(path, body);
    return { path, line: 1, col: 1, type, body };
  }

  it('flags a click target that does not resolve to a real file (warn)', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "./missing.md"');
    const warnings = only(b, 'click-target-not-found', WARN_ON);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(3);
    expect(warnings[0].message).toContain('./missing.md');
  });

  it('defaults to off, so a broken target produces no findings without an explicit override', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "./missing.md"');
    // No `rules` argument: `only()` falls back to `RULE_DEFAULTS`, which is
    // exactly the config a real run uses unless the user opts in.
    expect(only(b, 'click-target-not-found')).toEqual([]);
  });

  it('does not flag a click target that resolves to a real file', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A "./architecture.md"',
      'flowchart',
      { 'architecture.md': '# Architecture\n' },
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('supports the `href` keyword form', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A href "./missing.md"',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toHaveLength(1);
  });

  it('ignores a trailing tooltip and _blank after the target', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A "./missing.md" "tooltip" _blank',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toHaveLength(1);
  });

  it('does not flag a bare callback (no href target)', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A myCallback');
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not flag `call callback(...)` even with a tooltip string', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A call myCallback() "tooltip"',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not flag a scheme-prefixed target (remote URL, mailto:)', () => {
    for (const target of ['https://example.com/docs', 'mailto:a@example.com']) {
      const b = clickBlock(`flowchart LR\n  A --> B\n  click A "${target}"`);
      expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
    }
  });

  it('does not flag a Windows drive letter target', () => {
    // Unlike the other URI_SCHEME_RE cases above, this one is not a real
    // scheme — it's the regex's deliberate side effect (see the comment on
    // URI_SCHEME_RE) of treating `C:` the same way it treats `http:`.
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "C:/docs/x.md"');
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not flag an absolute path', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "/docs/foo.md"');
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not flag a pure same-page anchor', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "#some-heading"');
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('ignores the anchor and checks only the file part', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A "./architecture.md#some-heading"',
      'flowchart',
      { 'architecture.md': '# Architecture\n' },
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('flags a missing file even with an anchor appended', () => {
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  click A "./missing.md#some-heading"',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toHaveLength(1);
  });

  it('applies to gantt diagrams', () => {
    const b = clickBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n  click a1 "./missing.md"',
      'gantt',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toHaveLength(1);
  });

  it('does not match a `call cb(a:b)` line at all, on a gantt click line', () => {
    // This does not exercise URI_SCHEME_RE — CLICK_HREF_RE itself never
    // matches a `call cb(...)` line (no quoted string in href position), so
    // the colon inside `cb(after x, foo)` never reaches the scheme check.
    // See "does not flag a Windows drive letter target" above for a case
    // that actually exercises URI_SCHEME_RE.
    const b = clickBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n  click a1 call cb(after x, foo)',
      'gantt',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not apply outside flowchart/graph/gantt, even with a broken-looking click line', () => {
    // `appliesTo` gates on diagram type before the line scan ever runs — a
    // pie chart never has real `click` syntax, but this proves the gate
    // itself (not just "no click line present") is what suppresses it.
    const b = clickBlock(
      'pie\n  title T\n  click A "./missing.md"\n  "A" : 10',
      'pie',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('ignores a %% comment line even when it looks like a broken click', () => {
    // Proves the `%%`-comment skip is load-bearing: without it, this line
    // would match CLICK_HREF_RE and report a finding for a target that is
    // commented out, not live diagram content.
    const b = clickBlock(
      'flowchart LR\n  A --> B\n  %% click A "./missing.md"',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('does not flag when the containing file does not exist on disk (e.g. stdin)', () => {
    // The shared `block()` helper stubs path: 'test.mmd', which does not
    // exist relative to the test runner's cwd — this is also what a `<stdin>`
    // CLI run looks like. There is no real directory to resolve a relative
    // target against, so the rule must decline rather than flag every target.
    const b = block(
      'flowchart LR\n  A --> B\n  click A "./definitely-missing.md"',
      'flowchart',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('is suppressed by %% mermaid-lint-disable-diagram click-target-not-found', () => {
    const b = clickBlock(
      'flowchart LR\n  %% mermaid-lint-disable-diagram click-target-not-found: legacy suppression test\n  A --> B\n  click A "./missing.md"',
    );
    expect(only(b, 'click-target-not-found', WARN_ON)).toEqual([]);
  });

  it('returns [] when explicitly configured off, same as the default', () => {
    const b = clickBlock('flowchart LR\n  A --> B\n  click A "./missing.md"');
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'click-target-not-found': 'off',
    };
    expect(only(b, 'click-target-not-found', rules)).toEqual([]);
  });

  it('is exercised through extractMermaidBlocks on a real fenced-Markdown file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-click-target-'));
    const mdPath = join(dir, 'doc.md');
    const md = [
      '# Doc',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '  click A "./missing.md"',
      '```',
      '',
    ].join('\n');
    writeFileSync(mdPath, md);
    const [b] = extractMermaidBlocks(mdPath, md);
    const warnings = only(b, 'click-target-not-found', WARN_ON);
    expect(warnings).toHaveLength(1);
  });
});

describe('direction-text-drops-line rule', () => {
  const rule = 'direction-text-drops-line';
  // A block typed by its header, as `detectDiagramType` types it.
  const typed = (body: string, type?: string) =>
    block(body, type ?? body.split(/\s/)[0]);
  const lines = (body: string, type?: string) =>
    only(typed(body, type), rule).map((w) => w.line);

  it('reports a flowchart label, edge label or trailing comment holding `direction LR` (error)', () => {
    const b = block(
      'flowchart TB\n  A["Set direction LR"] --> B\n  B -->|direction TD| C\n  C --> D %% direction RL\n  D --> E',
    );
    const w = only(b, rule);
    expect(w.map((x) => [x.line, x.severity])).toEqual([
      [2, 'error'],
      [3, 'error'],
      [4, 'error'],
    ]);
    expect(w[0].message).toContain('"direction LR"');
    expect(w[0].message).toContain('drops the whole line');
    expect(w[0].message).not.toContain('lays out');
    expect(w[2].message).toContain('Put the comment on a line of its own');
  });

  it('reads the text unbounded and case-sensitive, as the lexer does', () => {
    expect(
      lines(
        'flowchart TB\n  A["mydirection LRX"] --> B\n  C["Direction LR"] --> D\n  E["DIRECTION LR"] --> F\n  G["direction: LR"] --> H\n  I["directionLR"] --> J\n  K["direction\tBT"] --> L',
      ),
    ).toEqual([2, 7]);
  });

  it('reads the state and ER text in any case, as their lexers do', () => {
    expect(
      lines(
        'stateDiagram-v2\n  X : going direction lr\n  Y : going Direction LR text\n  Direction LR text\n  Direction LR\n  Z : dir lr',
      ),
    ).toEqual([2, 3, 4]);
    const [w] = only(
      typed('stateDiagram-v2\n  X : going Direction lr text'),
      rule,
    );
    expect(w.message).toContain('"Direction lr"');
    expect(w.message).toContain('lays out the diagram LR');
    expect(
      lines('erDiagram\n  C ||--o{ D : "Direction LR here"\n  E ||--|| F : ok'),
    ).toEqual([2]);
    expect(
      lines(
        'classDiagram\n  class A["go Direction LR"]\n  A --> B : direction lr',
      ),
    ).toEqual([]);
  });

  it("reads an ER line after a crow's foot, which opens no entity block", () => {
    for (const rel of ['||--o{', '|{..||', '}o--||', '}|--|{']) {
      expect(
        lines(
          `erDiagram\n  A ${rel} B : places\n  C ||--|| D : "see direction LR"`,
        ),
        rel,
      ).toEqual([3]);
    }
    // An entity block is still skipped, to its `}`.
    expect(
      lines(
        'erDiagram\n  A ||--o{ B : places\n  B {\n    string name "direction LR"\n  }\n  C ||--|| D : "x direction LR"',
      ),
    ).toEqual([6]);
  });

  it('names the direction the lexer tries first when a line holds two', () => {
    const [w] = only(
      typed('classDiagram\n  A --> B : direction LR then direction TB'),
      rule,
    );
    expect(w.message).toContain('lays out the diagram TB');
  });

  it('says a class, state or ER diagram is laid out in that direction', () => {
    for (const body of [
      'classDiagram\n  A --> B : set direction LR now',
      'stateDiagram-v2\n  A --> B : set direction LR',
      'erDiagram\n  A ||--o{ B : "direction LR"',
    ]) {
      const [w] = only(typed(body), rule);
      expect(w.line, body).toBe(2);
      expect(w.message, body).toContain('lays out the diagram LR');
    }
  });

  it('names the subgraph, flow or composite state a stray direction lays out', () => {
    const [sub] = only(
      typed('flowchart TB\n  subgraph S\n    A["direction LR"] --> B\n  end'),
      rule,
    );
    expect(sub.message).toContain('lays out the enclosing subgraph LR');
    const [flow] = only(
      typed(
        'agentflow TB\n  flow f["F"]\n    a["direction LR"] --> b["B"]\n  end',
        'agentflow',
      ),
      rule,
    );
    expect(flow.message).toContain('lays out the enclosing flow LR');
    const [state] = only(
      typed('stateDiagram-v2\n  state X {\n    A --> B : direction LR\n  }'),
      rule,
    );
    expect(state.message).toContain(
      'lays out the enclosing composite state LR',
    );
    // After the container closes, the diagram's own direction again.
    expect(
      only(
        typed(
          'flowchart TB\n  subgraph S\n    A\n  end\n  B["direction LR"] --> C',
        ),
        rule,
      )[0].message,
    ).not.toContain('lays out');
  });

  it('reports what follows a direction statement on its line', () => {
    const [w] = only(
      typed('flowchart TB\n  A --> B\n  direction LR; B --> C'),
      rule,
    );
    expect(w.line).toBe(3);
    expect(w.message).toContain('drops the rest of it');
  });

  it('leaves direction statements, comments and text in another lexer state alone', () => {
    for (const body of [
      'flowchart TB\n  subgraph S\n    direction LR\n    A --> B\n  end',
      'classDiagram\n  direction LR;\n  A --> B',
      'stateDiagram-v2\n  direction LR %% wide\n  A --> B',
      'flowchart TB\n  %% direction LR\n  A --> B',
      'flowchart TB\n  accDescr {\n    direction LR here\n  }\n  A --> B',
      'flowchart TB\n  A["x\n  direction LR"] --> B',
      'classDiagram\n  class A {\n    +direction LR\n  }\n  A --> B',
      'classDiagram\n  namespace N {\n    class A["direction LR"]\n  }',
      'stateDiagram-v2\n  A --> B\n  note left of A\n    direction LR here\n  end note',
      'erDiagram\n  A {\n    string direction LR\n  }',
      // Types whose lexer no longer reads it, or never did.
      'C4Context\n  Person(a, "direction LR")',
      'sequenceDiagram\n  A->>B: direction LR',
      'block-beta\n  a["direction LR"] b',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('skips frontmatter and reads CRLF lines', () => {
    expect(
      lines(
        '---\ntitle: direction LR\n---\nflowchart TB\n  A --> B',
        'flowchart',
      ),
    ).toEqual([]);
    expect(
      lines(
        'flowchart TB\r\n  A["direction LR"] --> B\r\n  B --> C',
        'flowchart',
      ),
    ).toEqual([2]);
    expect(
      lines('flowchart TB\r\n  direction LR\r\n  A --> B', 'flowchart'),
    ).toEqual([]);
  });

  it('accepts the fixed form', () => {
    expect(lines('flowchart TB\n  A["Set direction: LR"] --> B')).toEqual([]);
  });
});

describe('trailing-comment-drawn rule', () => {
  const rule = 'trailing-comment-drawn';
  const typed = (body: string, type?: string) =>
    block(body, type ?? body.split(/\s/)[0]);
  const lines = (body: string, type?: string) =>
    only(typed(body, type), rule).map((w) => w.line);

  it('reports a comment mermaid draws as part of the statement (warn)', () => {
    const w = only(
      typed('sequenceDiagram\n  A->>B: hi %% retried\n  B->>A: yo'),
      rule,
    );
    expect(w.map((x) => [x.line, x.severity])).toEqual([[2, 'warn']]);
    expect(w[0].message).toContain('mermaid draws `%% retried`');
  });

  it('reads each type its own way', () => {
    const cases: [string, number[]][] = [
      [
        'sequenceDiagram\n  participant A as Alice %% c\n  actor B %% c\n  title T %% c\n  A->>B: hi\n  activate A\n  loop daily %% c\n  Note over A: n %% c\n  end %% c\n  autonumber %% c\n  rect rgb(0,0,255) %% c\n  end',
        [2, 3, 4, 7, 8],
      ],
      [
        'classDiagram\n  Animal : +int x %% c\n  class A {\n    +int y %% c\n  }\n  A --> B : uses %% c\n  A <|-- C %% c\n  classDef hot fill:#f00 %% c',
        [2, 4, 6],
      ],
      [
        'stateDiagram-v2\n  A --> B %% c\n  A --> C : go %% c\n  A : desc %% c\n  note left of A : n %% c\n  state "D" as D %% c\n  classDef hot fill:#f00 %% c',
        [3, 4, 5],
      ],
      [
        'mindmap\n  root\n    A %% c\n    B[Square] %% c\n    ::icon(fa fa-book) %% c',
        [3],
      ],
      ['kanban\n  Todo %% c\n    t1[A] %% c\n    t2 %% c', [2, 4]],
      [
        'journey\n  title Day %% c\n  section S %% c\n    Wake: 5: Me %% c',
        [2, 3, 4],
      ],
      ['timeline\n  title T %% c\n  2020 : A %% c\n       : B %% c', [2, 3, 4]],
      ['ishikawa-beta\n  Problem %% c\n    Cause A %% c', [2, 3]],
      [
        'block-beta\n  columns 2 %% c\n  a["A"] %% c\n  classDef hot fill:#f00 %% c',
        [2, 3],
      ],
      [
        'gantt\n  title G %% c\n  dateFormat YYYY-MM-DD\n  axisFormat %d %% c\n  excludes weekends %% c\n  section S %% c\n  T1 : 2024-01-01, 3d %% c',
        [2, 6],
      ],
      [
        'quadrantChart\n  title Q %% c\n  x-axis Low --> High %% c\n  P1: [0.3, 0.5] %% c',
        [2],
      ],
      ['C4Context\n  title Sys %% c\n  Person(a, "A")', [2]],
      [
        'requirementDiagram\n  requirement r {\n  id: 1 %% c\n  text: t %% c\n  }',
        [3, 4],
      ],
      ['zenuml\n  A->B: hi %% c\n  B->A: yo', [2]],
    ];
    for (const [body, expected] of cases) {
      expect(lines(body), body).toEqual(expected);
    }
  });

  it('says a class relation with no label joins the next line', () => {
    const w = only(
      typed('classDiagram\n  Animal <|-- Duck %% ducks\n  Cat : +int age'),
      rule,
    );
    expect(w.map((x) => x.line)).toEqual([2]);
    expect(w[0].message).toContain('draws a class "DuckCat" in place of Duck');
    // At the end, or above a blank line (which mermaid rejects), it is not.
    expect(lines('classDiagram\n  Animal <|-- Duck %% ducks')).toEqual([]);
    expect(
      lines('classDiagram\n  Animal <|-- Duck %% ducks\n\n  Cat : +int age'),
    ).toEqual([]);
  });

  it('leaves a %% run straight on from text, and a gantt axisFormat, alone', () => {
    for (const body of [
      'gantt\n  dateFormat YYYY-MM-DD\n  axisFormat %d%%\n  section S\n  T :a, 2024-01-01, 3d',
      'gantt\n  title Load at 50%% done\n  section 100%%',
      'sequenceDiagram\n  A->>B: see https://x.io/a%%20b\n  A->>B: see x.io/q?a=%%41',
      'sequenceDiagram\n  A->>B: 50%% done',
      'sequenceDiagram\n  loop every 100%%\n  A->>B: x\n  end',
      'stateDiagram-v2\n  A : 50%% done',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
    // A later %% after a blank is still a comment written as one.
    expect(lines('sequenceDiagram\n  A->>B: 50%% done %% c')).toEqual([2]);
    const [w] = only(typed('sequenceDiagram\n  A->>B: hi %% c'), rule);
    expect(w.message).toContain(
      '`%%` starts a comment only on a line of its own. If it is a comment, move it to the line above.',
    );
  });

  it('leaves own-line comments, quoted %% and other types alone', () => {
    for (const body of [
      'sequenceDiagram\n  %% a comment\n  A->>B: hi',
      'sequenceDiagram\n  A->>B: "50%% done"',
      'pie\n  "A" : 1 %% c',
      'gitGraph\n  commit id: "a" %% c',
      'flowchart LR\n  A --> B',
      'sequenceDiagram\n  %%{init: {"theme": "dark"}}%%\n  A->>B: hi',
    ]) {
      expect(lines(body), body).toEqual([]);
    }
  });

  it('accepts the fixed form, CRLF and frontmatter', () => {
    expect(
      lines('sequenceDiagram\n  %% retried\n  A->>B: hi\n  B->>A: yo'),
    ).toEqual([]);
    expect(lines('sequenceDiagram\r\n  A->>B: hi %% c\r\n  B->>A: yo')).toEqual(
      [2],
    );
    expect(
      lines(
        '---\ntitle: x %% y\n---\nsequenceDiagram\n  A->>B: hi %% c',
        'sequenceDiagram',
      ),
    ).toEqual([5]);
  });
});

describe('keyword-case-ignored rule', () => {
  const rule = 'keyword-case-ignored';
  const find = (body: string, type: string) => only(block(body, type), rule);

  it('reports each word mermaid reads in one case only (warn)', () => {
    const cases: [string, string, [number, string][]][] = [
      [
        '%%{INIT: {"theme": "forest"}}%%\nflowchart LR\n  A --> B',
        'flowchart',
        [[1, 'it ignores `INIT` and the whole directive with it']],
      ],
      [
        '%%{ Initialize : {"theme": "forest"}}%%\nsequenceDiagram\n  A->>B: hi',
        'sequenceDiagram',
        [[1, 'ignores `Initialize`']],
      ],
      [
        'xychart Horizontal\n  x-axis [a, b]\n  bar [1, 2]',
        'xychart',
        [[1, 'it ignores `Horizontal`, and draws the chart vertical']],
      ],
      [
        'xychart-beta HORIZONTAL\n  bar [1, 2]',
        'xychart-beta',
        [[1, 'ignores `HORIZONTAL`']],
      ],
      [
        'C4Context\n  Person(a, "A", $BgColor="#f00", $link="x")\n  UpdateElementStyle(a, $FONTCOLOR="red")',
        'C4Context',
        [
          [2, 'it ignores `BgColor`, so it does not set `bgColor`'],
          [3, 'ignores `FONTCOLOR`'],
        ],
      ],
      [
        'venn-beta\n  set A\n  style A Fill: #f00, STROKE-WIDTH: 2px, color: red',
        'venn-beta',
        [
          [3, 'it ignores `Fill`, so it does not draw that style'],
          [3, 'ignores `STROKE-WIDTH`'],
        ],
      ],
    ];
    for (const [body, type, expected] of cases) {
      const w = find(body, type);
      expect(
        w.map((x) => [x.line, x.severity]),
        body,
      ).toEqual(expected.map(([l]) => [l, 'warn']));
      expected.forEach(([, text], k) => {
        expect(w[k].message, body).toContain(text);
      });
    }
  });

  it('leaves the right case, quoted text and other types alone', () => {
    const clean: [string, string][] = [
      ['%%{init: {"theme": "forest"}}%%\nflowchart LR\n  A --> B', 'flowchart'],
      ['%%{initialize: {}}%%\nflowchart LR\n  A --> B', 'flowchart'],
      ['xychart horizontal\n  bar [1, 2]', 'xychart'],
      ['xychart Vertical\n  bar [1, 2]', 'xychart'],
      ['C4Context\n  Person(a, "$BgColor=x", $bgColor="#f00")', 'C4Context'],
      ['C4Context\n  Person(a, "A", $Custom="x")', 'C4Context'],
      ['venn-beta\n  set A["Fill: x"]\n  style A fill: #f00', 'venn-beta'],
      ['flowchart LR\n  A\n  style A Fill:#f00', 'flowchart'],
      ['sequenceDiagram\n  A->>B: xychart Horizontal', 'sequenceDiagram'],
      ['flowchart LR\n  A["%%{INIT: x}%%"]', 'flowchart'],
    ];
    for (const [body, type] of clean) {
      expect(find(body, type), body).toEqual([]);
    }
  });

  it('reads CRLF and frontmatter', () => {
    expect(
      find('xychart Horizontal\r\n  bar [1, 2]\r\n', 'xychart').map(
        (x) => x.line,
      ),
    ).toEqual([1]);
    expect(
      find(
        '---\ntitle: "%%{INIT: x}%%"\n---\n%%{INIT: {}}%%\nflowchart LR\n  A',
        'flowchart',
      ).map((x) => x.line),
    ).toEqual([4]);
  });
});

describe('the rules and fixes for dropped or misread text on long lines', () => {
  // Each regex these rules and `fixBlockBody` run is linear: a 50,000
  // character line of word characters, blanks or separators, with no match
  // at the end, takes well under a second.
  const run = 50_000;
  const words = 'a'.repeat(run);
  const blanks = ' '.repeat(run);
  const lines = [
    words,
    `${words} x`,
    `style A ${words}`,
    `style A ${'a-'.repeat(run / 2)} x`,
    `Person(a, "A", $${words} x)`,
    `excludes ${words} %%`,
    `direction LR${blanks}x`,
    `end${blanks}x`,
    `note left of A:${words}`,
    `state "d" as A : ${words}`,
    `A <|-- ${words} %% c`,
    `${'-- '.repeat(run / 3)}%% c`,
    `accDescr {${blanks}x`,
    `%%{${words}`,
    `xychart ${words}`,
    `link A: ${words}`,
    `link${blanks}x`,
    `link A: ${blanks}x`,
    `subgraph${blanks}x`,
    `${'a & '.repeat(run / 4)}-`,
    `${'a:::b'.repeat(run / 5)} x`,
    `${blanks}:::x`,
    `note left of ${words} x`,
    `note left of${blanks}x`,
    `class ${words}${blanks}`,
    `cssClass "${words}`,
    `dateFormat${blanks}x`,
    `%%{init: ${'{"a": '.repeat(run / 6)}`,
    `%%{init: {${'"a": 1, '.repeat(run / 8)}}}%%`,
    `accDescr${blanks}x`,
    `title${blanks}x`,
    `direction LR${blanks}`,
    `columns${blanks}x`,
    `x-axis${blanks}x`,
    `curve c{${'a: 1, '.repeat(run / 6)}}`,
    `min${blanks}1`,
    `${' <--'.repeat(run / 4)}`,
    `${'" <-- '.repeat(run / 6)}`,
    `A: [0.3, 0.5] ${'color: f00 '.repeat(run / 11)}`,
    `${'a: ['.repeat(run / 4)}`,
    `classDef${blanks}x`,
  ];
  const types = [
    'flowchart LR',
    'agentflow',
    'classDiagram',
    'stateDiagram-v2',
    'sequenceDiagram',
    'gantt',
    'venn-beta',
    'C4Context',
    'xychart',
    'requirementDiagram',
    'mindmap',
    'quadrantChart',
    'erDiagram',
    'block-beta',
    'pie',
    'radar-beta',
  ];

  // These rules only: some older flowchart rules take about half a second on
  // the `-- -- ...` line by themselves.
  const mine = Object.fromEntries(
    Object.keys(RULE_DEFAULTS).map((id) => [
      id,
      [
        'direction-text-drops-line',
        'unclosed-acc-descr',
        'trailing-comment-drawn',
        'state-truncated-text',
        'state-semicolon',
        'gantt-ignored-exclude',
        'keyword-case-ignored',
        'sequence-link-label-cut',
        'node-in-two-containers',
        'undefined-target',
        'gantt-date-format-replaced',
        'setting-replaced',
        'radar-min-above-max',
        'radar-duplicate-axis',
        'block-labelled-edge-start',
      ].includes(id)
        ? 'warn'
        : 'off',
    ]),
  ) as ResolvedRules;

  it('checks and fixes each in well under a second', () => {
    for (const header of types) {
      for (const line of lines) {
        const body = `${header}\n  ${line}\n  Cat : +int age`;
        // The line again in two containers, for the rules that track them.
        const nested = `${header}\n  subgraph s\n  ${line}\n  end\n  subgraph t\n  ${line}\n  end`;
        const start = performance.now();
        checkSemantics(block(body, header.split(' ')[0]), mine);
        checkSemantics(block(nested, header.split(' ')[0]), mine);
        fixBlockBody(body);
        const took = performance.now() - start;
        expect(took, `${header}: ${line.slice(0, 30)}`).toBeLessThan(500);
      }
    }
  });
});

describe('undefined-target rule', () => {
  const rule = 'undefined-target';
  const find = (body: string) =>
    only(
      block(body, locateHeader(body.split('\n')).text.split(/\s+/)[0]),
      rule,
    );

  it('reports a class list cut at a space before its comma', () => {
    const say = (body: string) => find(body).map((w) => [w.line, w.message]);
    expect(say('block\n  A B\n  class A ,B hot')).toEqual([
      [
        3,
        '`class` ends its list at the space before a comma, so mermaid takes the rest of the line for the class name and styles none of these blocks. Write the list without that space: `A,B`.',
      ],
    ]);
    for (const line of [
      'class A , B hot',
      'class A,B ,C hot',
      'class A, B ,C hot',
    ]) {
      expect(say(`block\n  A B C\n  ${line}`), line).toHaveLength(1);
    }
    expect(
      say('stateDiagram-v2\n  A --> B\n  CLASS A ,B hot').map(([l]) => l),
    ).toEqual([3]);
    for (const body of [
      'block\n  A B\n  class A,B hot',
      'block\n  A B\n  class A, B hot',
      'stateDiagram-v2\n  A --> B\n  class A, B hot',
      // These read the whole list.
      'erDiagram\n  A ||--o{ B : x\n  class A ,B hot',
    ]) {
      expect(say(body), body).toEqual([]);
    }
  });

  it('stays linear on a long class list', () => {
    for (const unit of [' ', 'a', ',a', ', ', 'a ']) {
      const growth = timeGrowth(
        (n) => `block\n  A B\n  class A${unit.repeat(n)}`,
        (body) => only(block(body, 'block'), rule, alone(rule)),
        5_000,
      );
      expect(growth, unit).toBeLessThan(superlinearGrowth());
    }
  });

  it("reports an ER entity's alias, and an id after a space in a cssClass list", () => {
    const found = (body: string) =>
      only(block(body, body.split('\n')[0]), 'undefined-target').map((w) => [
        w.line,
        w.message,
      ]);
    expect(
      found(
        'erDiagram\n  p[Person]\n  p ||--o{ o : has\n  style Person fill:#f00',
      ),
    ).toEqual([
      [
        4,
        '`style` names no entity "Person", so it is applied to nothing. "Person" is the alias of `p`: name the entity by its id.',
      ],
    ]);
    expect(
      found(
        'erDiagram\n  p["Person"]\n  Person ||--o{ o : has\n  style Person fill:#f00',
      ),
    ).toEqual([]);
    expect(
      found('erDiagram\n  p[Person] {\n    int id\n  }\n  style p fill:#f00'),
    ).toEqual([]);
    expect(
      found('classDiagram\n  class A\n  class B\n  cssClass "A, B" hot'),
    ).toEqual([
      [
        4,
        '`cssClass` names no class " B", so it is applied to nothing. Mermaid reads the space as part of the id: write the list without spaces.',
      ],
    ]);
    // One finding per id, and a long name is cut.
    const long = 'x'.repeat(500);
    const [only1, ...rest] = found(
      `erDiagram\n  "${long}"[P]\n  style P,P,P fill:#f00`,
    );
    expect(rest).toEqual([]);
    expect(String(only1[1]).length).toBeLessThan(250);
    // mermaid trims the list of an ER or state `class`.
    for (const body of [
      'classDiagram\n  class A\n  class B\n  cssClass "A,B" hot',
      'erDiagram\n  A\n  B\n  class A,B hot',
      'agentflow\n  A --> B\n  class L_A_B_0 hot',
    ]) {
      expect(found(body), body).toEqual([]);
    }
  });

  it('reports a state note on no state, which mermaid creates (warn)', () => {
    const w = find('stateDiagram-v2\n  A --> B\n  note left of Bb : typo');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toBe(
      '`note` names no state "Bb": mermaid creates one, so the diagram gains a state "Bb" with the note beside it. Check the spelling, or declare it.',
    );
    expect(
      find(
        'stateDiagram-v2\n  A --> B\n  note right of Bb\n    two\n  end note',
      ).map((x) => x.line),
    ).toEqual([3]);
    expect(
      find('stateDiagram-v2\n  A --> B\n  NOTE LEFT OF Bb:typo'),
    ).toHaveLength(1);
  });

  it('reports an agentflow style on no node, which mermaid creates', () => {
    const w = find('agentflow\n  A["a"] --> B["b"]\n  style C fill:#f00');
    expect(w[0].message).toBe(
      '`style` names no node "C": mermaid creates one, so the diagram gains a node "C". Check the spelling, or declare it.',
    );
    // The node `style` creates is there for a `class`.
    expect(
      find(
        'agentflow\n  A["a"] --> B["b"]\n  style C fill:#f00\n  class C hot\n  classDef hot fill:#00f',
      ).map((x) => x.line),
    ).toEqual([3]);
  });

  it('reports class, click, cssClass, note for, style and quadrant classes', () => {
    const cases: [string, string][] = [
      [
        'flowchart TD\n  A --> B\n  classDef hot fill:#f00\n  class B,C hot',
        '`class` names no node "C", so it is applied to nothing.',
      ],
      [
        'graph TD\n  A --> B\n  click C "https://x.io"',
        '`click` names no node "C", so it is attached to nothing.',
      ],
      [
        'swimlane-beta\n  A --> B\n  click C "https://x.io"',
        '`click` names no node "C"',
      ],
      [
        'agentflow\n  A["a"] --> B["b"]\n  class C hot',
        '`class` names no node "C"',
      ],
      [
        'stateDiagram-v2\n  A --> B\n  style Bb fill:#f00',
        '`style` names no state "Bb", so it is applied to nothing.',
      ],
      [
        'stateDiagram\n  A --> B\n  class Bb hot',
        '`class` names no state "Bb"',
      ],
      [
        'classDiagram\n  class A\n  cssClass "A,C" hot',
        '`cssClass` names no class "C", so it is applied to nothing.',
      ],
      [
        'classDiagram\n  class A\n  click C href "https://x.io"',
        '`click` names no class "C", so it is attached to nothing.',
      ],
      [
        'classDiagram\n  class A\n  link C "https://x.io"',
        '`link` names no class "C"',
      ],
      [
        'classDiagram\n  class A\n  callback C "fn"',
        '`callback` names no class "C"',
      ],
      [
        'classDiagram-v2\n  class A\n  note for Z "hi"',
        '`note for` names no class "Z", so the note is drawn attached to nothing.',
      ],
      [
        'classDiagram\n  class A\n  style Z fill:#f00',
        '`style` names no class "Z"',
      ],
      [
        'erDiagram\n  A ||--o{ B : has\n  style Z fill:#f00',
        '`style` names no entity "Z", so it is applied to nothing.',
      ],
      [
        'erDiagram\n  A ||--o{ B : has\n  CLASS Z hot',
        '`class` names no entity "Z"',
      ],
      [
        'block-beta\n  A B\n  class Typo hot',
        '`class` names no block "Typo", so it is applied to nothing.',
      ],
      ['block\n  A B\n  class Typo hot', '`class` names no block "Typo"'],
      [
        'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  P:::hot: [0.3, 0.5]',
        '`:::hot` names no `classDef hot`, so the point keeps its default style. Check the spelling, or define the class.',
      ],
    ];
    for (const [body, message] of cases) {
      const w = find(body);
      expect(w.length, body).toBe(1);
      expect(w[0].message, body).toContain(message);
      expect(w[0].line, body).toBe(body.split('\n').length);
    }
  });

  it('leaves declared targets, mermaid-warned forms and similar lines alone', () => {
    for (const body of [
      'stateDiagram-v2\n  A --> B\n  note left of B : ok',
      'stateDiagram-v2\n  state "Long" as Bb\n  note left of Bb : ok',
      'stateDiagram-v2\n  A --> B\n  %% note left of Bb : typo',
      'stateDiagram-v2\n  A --> B : note left of Bb',
      'stateDiagram-v2\n  A --> B\n  note left of Bb : x\n  Bb --> A',
      'agentflow\n  A["a"] --> B["b"]\n  style B fill:#f00',
      'flowchart TD\n  A --> B\n  style C fill:#f00',
      'flowchart TD\n  A --> B\n  subgraph S\n    B\n  end\n  click S "https://x.io"',
      'flowchart TD\n  A["class C hot"] --> B',
      'flowchart TD\n  A --> B\n  CLASS C hot',
      'flowchart TD\n  A --> B\n  class C hot\n  C --> A',
      'classDiagram\n  class A~T~\n  click A href "https://x.io"',
      'classDiagram\n  A <|-- B\n  note for B "hi"\n  note "free"',
      'erDiagram\n  "A" ||--o{ B : has\n  style A fill:#f00',
      'block-beta\n  A B\n  style Typo fill:#f00',
      'quadrantChart\n  P:::hot: [0.3, 0.5]\n  CLASSDEF hot color: #f00',
      'quadrantChart\n  P:::hot: [0.3, 0.5]\n  classDef hot color: #f00',
      'sequenceDiagram\n  A->>B: hi\n  note left of C: x',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('describes the forms it checks, and no others', () => {
    const { description } = RULE_METADATA[rule];
    // A block `style` is mermaid 13's to warn about (BLOCK_STYLE_UNKNOWN).
    expect(find('block-beta\n  A B\n  style Typo fill:#f00')).toEqual([]);
    expect(description).not.toMatch(/block `style`\/`class`/);
    expect(description).toContain('a block `class`');
    expect(find('block-beta\n  A B\n  class Typo hot')).toHaveLength(1);
  });

  it('reads an id an arrow is written against, with no blanks', () => {
    for (const body of [
      'flowchart LR\n  A-->B\n  class A foo\n  classDef foo fill:#f00',
      'flowchart LR\n  A---B\n  A-.->C\n  A==>D\n  class A,B,C,D foo',
      'flowchart LR\n  A--text-->B\n  click A "https://x.io"',
      'flowchart LR\n  A--oB\n  A--xC\n  class B,C foo',
      'flowchart LR\n  my-node-->B\n  click my-node "https://x.io"',
      'flowchart LR\n  A-->|yes|B\n  A~~~C\n  class B,C foo',
      'stateDiagram-v2\n  s1-->s2\n  note right of s1 : hi',
      'stateDiagram-v2\n  state Comp {\n    a-->b\n  }\n  note left of a : x',
      'block-beta\n  A-->B\n  class A hot\n  classDef hot fill:#f00',
      'classDiagram\n  Duck--|>Animal\n  note for Duck "quack"',
      'classDiagram\n  Animal<|--Duck\n  style Animal fill:#f00',
      'erDiagram\n  CUSTOMER||--o{ORDER : places\n  style CUSTOMER fill:#f00',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('reads no statement in text mermaid reads as text', () => {
    for (const body of [
      'classDiagram\n  class Page {\n    link url\n    style String\n    click handler\n  }',
      'classDiagram\n  namespace N {\n    class Page {\n      callback cb\n    }\n  }',
      'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER {\n    string id PK\n    class section FK\n  }',
      'stateDiagram-v2\n  A --> B\n  note right of A\n    class Foo is the main entry\n    style choices matter\n  end note',
      'flowchart LR\n  A["First line\n  click here for docs"] --> B',
      'flowchart LR\n  A --> B\n  accDescr {\n    class Nope here\n  }',
      'flowchart LR\n  A --> B\n  class A,B foo\n  class default bar\n  classDef foo fill:#f00',
    ]) {
      expect(find(body), body).toEqual([]);
    }
    // A statement after the text is read again.
    expect(
      find(
        'stateDiagram-v2\n  A --> B\n  note right of A\n    text\n  end note\n  style Typo fill:#f00',
      ).map((x) => x.line),
    ).toEqual([6]);
    expect(
      find(
        'classDiagram\n  class Page {\n    +go()\n  }\n  note for Typo "x"',
      ).map((x) => x.line),
    ).toEqual([5]);
  });

  it('reads CRLF and frontmatter', () => {
    expect(
      find('stateDiagram-v2\r\n  A --> B\r\n  note left of Bb : t\r\n').map(
        (x) => x.line,
      ),
    ).toEqual([3]);
    expect(
      find(
        'stateDiagram-v2\r\n  A --> B\r\n  note left of Bb\r\n  t\r\n  end note',
      ),
    ).toHaveLength(1);
    expect(
      find(
        '---\ntitle: Bb\n---\nstateDiagram-v2\n  A --> B\n  note left of Bb : t',
      ).map((x) => x.line),
    ).toEqual([6]);
  });
});

describe('setting-replaced rule', () => {
  const rule = 'setting-replaced';
  const find = (body: string) =>
    only(
      block(body, locateHeader(body.split('\n')).text.split(/\s+/)[0]),
      rule,
    );

  it('reports a second accTitle, accDescr or title (warn)', () => {
    const w = find('flowchart TD\n  accTitle: One\n  A --> B\n  accTitle: Two');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[4, 'warn']]);
    expect(w[0].message).toBe(
      '`accTitle` is set again (before on line 2): mermaid keeps only the last one, so the earlier one is never read out. Keep one.',
    );
    expect(find('pie\n  title T1\n  "a" : 1\n  title T2')[0].message).toBe(
      '`title` is set again (before on line 2): mermaid keeps only the last one, so the earlier title is not drawn. Keep one.',
    );
    expect(
      find(
        'stateDiagram-v2\n  accDescr {\n    one\n  }\n  A --> B\n  accDescr: two',
      ).map((x) => x.line),
    ).toEqual([6]);
    expect(
      find(
        'sequenceDiagram\n  accDescr {\n    one\n  }\n  A->>B: hi\n  accDescr {\n    two\n  }',
      ).map((x) => x.line),
    ).toEqual([6]);
    expect(find('C4Context\n  title A\n  title B')).toHaveLength(1);
    expect(
      find('xychart-beta\n  title "A"\n  title "B"\n  bar [1]'),
    ).toHaveLength(1);
  });

  it("reads each type's other title forms as mermaid does", () => {
    // A sequence `title: One` draws "One".
    expect(
      find('sequenceDiagram\n  title: One\n  title Two\n  A->>B: hi').map(
        (x) => x.line,
      ),
    ).toEqual([3]);
    expect(
      find('sequenceDiagram\n  title One\n  title: Two\n  A->>B: hi'),
    ).toHaveLength(1);
    expect(
      find('sequenceDiagram\n  title: One\n  title One\n  A->>B: hi'),
    ).toEqual([]);
    // A quadrant `title: One` draws ": One"; `title:One` is a title too.
    const quadrant = (t: string) =>
      `quadrantChart\n  ${t}\n  x-axis L --> H\n  y-axis L --> H\n  P: [0.3, 0.5]`;
    expect(find(quadrant('title:One\n  title Two'))).toHaveLength(1);
    expect(find(quadrant('title One\n  title: Two'))).toHaveLength(1);
    expect(find(quadrant('title: One\n  title: One'))).toEqual([]);
    // A journey's `title: Two` is a task, a timeline's a period: no title.
    expect(
      find('journey\n  title One\n  title: Two\n  section S\n  T: 5: Me'),
    ).toEqual([]);
    expect(find('timeline\n  title One\n  title: Two\n  2020 : a')).toEqual([]);
  });

  it('reports a second direction, columns, axis and axisFormat', () => {
    const cases: [string, number, string][] = [
      [
        'flowchart TD\n  subgraph S\n    direction LR\n    A --> B\n    direction BT\n  end',
        5,
        'the earlier one is ignored for this subgraph',
      ],
      [
        'agentflow\n  flow f1\n    direction LR\n    A --> B\n    direction BT\n  end',
        5,
        'ignored for this flow',
      ],
      [
        'classDiagram\n  direction LR\n  class A\n  direction BT',
        4,
        '`direction` is set again (before on line 2)',
      ],
      [
        'erDiagram\n  direction LR\n  A ||--o{ B : has\n  direction BT',
        4,
        'the earlier one is ignored',
      ],
      [
        'block-beta\n  columns 2\n  A B C\n  columns 3',
        4,
        '`columns` is set again',
      ],
      [
        'block-beta\n  block:g\n    columns 2\n    A B C\n    columns 3\n  end',
        5,
        'ignored for this block',
      ],
      [
        'xychart\n  x-axis [a, b]\n  x-axis [c, d]\n  y-axis 0 --> 10\n  bar [1, 2]',
        3,
        'the earlier axis is not drawn',
      ],
      [
        'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  y-axis Cold --> Hot\n  P: [0.3, 0.5]',
        4,
        '`y-axis` is set again',
      ],
      [
        'gantt\n  dateFormat YYYY-MM-DD\n  axisFormat %d\n  A : 2024-01-01, 3d\n  AXISFORMAT %m',
        5,
        'the earlier format is not used',
      ],
    ];
    for (const [body, line, message] of cases) {
      const w = find(body);
      expect(
        w.map((x) => x.line),
        body,
      ).toEqual([line]);
      expect(w[0].message, body).toContain(message);
    }
  });

  it('reports a key written twice in an init directive', () => {
    const w = find(
      '%%{init: {"theme": "forest", "themeVariables": {"a": 1, "a": 2}, "theme": "dark"}}%%\nflowchart TD\n  A --> B',
    );
    expect(w.map((x) => [x.line, x.message.slice(0, 50)])).toEqual([
      [1, 'the key `a` is written twice in this directive: me'],
      [1, 'the key `theme` is written twice in this directive'],
    ]);
  });

  it('reads `title` in any case where mermaid does', () => {
    for (const [type, row] of [
      ['gantt', 'A: 2024-01-01, 1d'],
      ['sequenceDiagram', 'A->>B: x'],
      ['journey', 'A: 5: Me'],
      ['timeline', '2001 : a'],
      ['quadrantChart', 'A: [0.1, 0.2]'],
      ['xychart', 'bar [1, 2]'],
      ['venn-beta', 'set A'],
    ]) {
      const w = find(`${type}\n  title One\n  TITLE Two\n  ${row}`);
      expect(
        w.map((x) => [x.line, x.message.slice(0, 21)]),
        type,
      ).toEqual([[3, '`title` is set again ']]);
    }
    // A name here, not a title: mermaid reads the keyword in lower case only.
    expect(find('treeView-beta\n  title One\n  TITLE Two\n  a')).toEqual([]);
  });

  it('reports a second evolve target for one wardley component', () => {
    const at = (...rows: string[]) =>
      find(
        ['wardley-beta', 'component X [0.5, 0.3]', ...rows].join('\n  '),
      ).map((w) => [w.line, w.message]);
    expect(at('evolve X 0.6', 'evolve X 0.9')).toEqual([
      [
        4,
        '`evolve X` is set again (before on line 3): mermaid keeps only the last one, so the earlier target is not drawn. Keep one.',
      ],
    ]);
    expect(at('evolve "X" 0.6', 'evolve X 0.9')).toHaveLength(1);
    expect(
      at(
        'anchor Hot Tea [0.9, 0.5]',
        'evolve Hot Tea 0.6',
        'evolve Hot Tea 0.9',
      ),
    ).toHaveLength(1);
    for (const rows of [
      ['evolve X 0.6', 'evolve X 0.60'],
      ['component Y [0.4, 0.4]', 'evolve X 0.6', 'evolve Y 0.9'],
      // Alike as far as a message quotes a name.
      ['1', '2'].flatMap((n) => [
        `component ${'Long name '.repeat(30)}${n} [0.4, 0.4]`,
        `evolve ${'Long name '.repeat(30)}${n} 0.${n}`,
      ]),
      // mermaid warns about each of these itself.
      ['evolve Z 0.6', 'evolve Z 0.9'],
      [
        'pipeline X {',
        '  component F [0.6]',
        '}',
        'evolve F 0.6',
        'evolve F 0.9',
      ],
    ]) {
      expect(at(...rows), rows.join()).toEqual([]);
    }
  });

  it('stays linear on a long evolve or component line', () => {
    for (const head of ['evolve X', 'component X']) {
      const growth = timeGrowth(
        (n) => `wardley-beta\n  ${head}${' '.repeat(n)}!`,
        (body) =>
          only(
            block(body, 'wardley-beta'),
            'setting-replaced',
            alone('setting-replaced'),
          ),
        5_000,
      );
      expect(growth, head).toBeLessThan(superlinearGrowth());
    }
  });

  it('reports the settings each type reads once', () => {
    const cases: [string, number, string][] = [
      [
        'gantt\n  tickInterval 1day\n  TICKINTERVAL 1week',
        3,
        '`tickInterval` is set again',
      ],
      [
        'gantt\n  todayMarker off\n  todayMarker stroke:red',
        3,
        'the earlier marker style is not used',
      ],
      [
        'gantt\n  weekday monday\n  weekday friday',
        3,
        'the earlier day is not used',
      ],
      [
        'gantt\n  weekend friday\n  weekend saturday',
        3,
        '`weekend` is set again',
      ],
      [
        'radar-beta\n  axis a, b\n  ticks 2, ticks 3',
        3,
        '`ticks` is set again',
      ],
      [
        'radar-beta\n  graticule circle\n  min 0, graticule polygon',
        3,
        '`graticule` is set again',
      ],
      [
        'wardley-beta\n  size [1100, 600]\n  size [800, 1000]',
        3,
        'the earlier size is not used',
      ],
      [
        'wardley-beta\n  evolution A -> B\n  evolution C -> D',
        3,
        'the earlier stages are not drawn',
      ],
      [
        'stateDiagram-v2\n  direction LR\n  A --> B\n  direction BT',
        4,
        '`direction` is set again',
      ],
      [
        'stateDiagram-v2\n  state C {\n    direction LR\n    direction TB\n    A --> B\n  }',
        4,
        '`direction` is set again',
      ],
      [
        'requirementDiagram\n  direction LR\n  direction BT',
        3,
        '`direction` is set again',
      ],
      [
        'usecase-beta\n  direction LR\n  direction TB\n  actor A',
        3,
        '`direction` is set again',
      ],
      [
        'erDiagram\n  subgraph S\n    direction LR\n    direction TB\n    A\n  end',
        4,
        '`direction` is set again',
      ],
      ['cynefin-beta\n  title A\n  title B', 3, '`title` is set again'],
      ['zenuml\n  title A\n  title B\n  A.b()', 3, '`title` is set again'],
      [
        'treeView-beta\n  accTitle: A\n  accTitle: B\n  x',
        3,
        '`accTitle` is set again',
      ],
      [
        'railroad-ebnf-beta\n  accDescr: A\n  accDescr: B\n  w = "a";',
        3,
        '`accDescr` is set again',
      ],
      [
        'C4Container\n  accTitle: A\n  accTitle: B\n  Person(a, "A")',
        3,
        '`accTitle` is set again',
      ],
      // An empty text clears the one before it in these.
      [
        'pie\n  accDescr: A\n  accDescr {}\n  "a" : 1',
        3,
        '`accDescr` is set again',
      ],
      [
        'packet\n  accTitle: A\n  accTitle:\n  0-7: "a"',
        3,
        '`accTitle` is set again',
      ],
      // These read the keyword in any case.
      [
        'requirementDiagram\n  accTitle: A\n  ACCTITLE: B',
        3,
        '`accTitle` is set again',
      ],
      // One per diagram, wherever they stand.
      [
        'flowchart TD\n  subgraph S\n    accTitle: A\n    B\n  end\n  accTitle: C',
        6,
        '`accTitle` is set again',
      ],
    ];
    for (const [body, line, message] of cases) {
      const w = find(body);
      expect(
        w.map((x) => x.line),
        body,
      ).toEqual([line]);
      expect(w[0].message, body).toContain(message);
    }
  });

  it('says that a wardley map keeps the first annotations box', () => {
    const w = find(
      'wardley-beta\n  annotations [0.1, 0.2]\n  annotations [0.3, 0.4]\n  annotations [0.1,0.2]',
    );
    expect(w.map((x) => [x.line, x.message])).toEqual([
      [
        3,
        '`annotations` is set again (before on line 2): mermaid keeps only the first one, so this one is ignored. Keep one.',
      ],
    ]);
  });

  it('compares the parts of an axis that mermaid keeps apart', () => {
    const xy = (...axes: string[]) =>
      find(`xychart\n  ${axes.join('\n  ')}\n  bar [1, 2]`).map((x) => [
        x.line,
        /the earlier (?:text|axis)/.exec(x.message)?.[0],
      ]);
    // A title alone replaces the title alone.
    expect(xy('x-axis [a, b]', 'x-axis "T"')).toEqual([]);
    expect(xy('y-axis 0 --> 10', 'y-axis T')).toEqual([]);
    expect(xy('x-axis "T" [a, b]', 'x-axis "U"')).toEqual([
      [3, 'the earlier text'],
    ]);
    // Data replaces the whole axis.
    expect(xy('x-axis "T" [a, b]', 'x-axis [a, b]')).toEqual([
      [3, 'the earlier axis'],
    ]);
    expect(xy('y-axis "a [b] --> c" 0 --> 5', 'y-axis 1 --> 5')).toEqual([
      [3, 'the earlier axis'],
    ]);
    // What a later title left alone can still be replaced.
    expect(xy('x-axis [a, b]', 'x-axis "T"', 'x-axis "T" [c, d]')).toEqual([
      [4, 'the earlier axis'],
    ]);
    const quadrant = (...axes: string[]) =>
      find(`quadrantChart\n  ${axes.join('\n  ')}\n  P: [0.3, 0.5]`).map(
        (x) => x.line,
      );
    expect(quadrant('x-axis L --> R', 'x-axis L')).toEqual([]);
    expect(quadrant('x-axis L', 'x-axis L --> R')).toEqual([]);
    expect(quadrant('x-axis L --> R', 'x-axis M')).toEqual([3]);
    expect(quadrant('x-axis L --> R', 'x-axis L ----> S')).toEqual([3]);
  });

  it('reads the single quotes of an init directive as double ones', () => {
    expect(
      find(
        "%%{init: {'theme': 'dark', 'theme': 'forest'}}%%\nflowchart TD\n  A --> B",
      ).map((x) => x.line),
    ).toEqual([1]);
    expect(
      find('%%{init: {"a": "it\'s", "b": "it\'s"}}%%\nflowchart TD\n  A --> B'),
    ).toEqual([]);
  });

  it('stays linear on a body of accDescr lines', () => {
    for (const row of ['  accDescr\n', '  accDescr {\n', '  accDescr {}\n']) {
      const growth = timeGrowth(
        (n) => `flowchart TD\n${row.repeat(n)}`,
        (body) => find(body),
        2_000,
      );
      expect(growth, row).toBeLessThan(superlinearGrowth());
    }
  });

  it('stays linear on a body of upper-case accDescr blocks', () => {
    const growth = timeGrowth(
      (n) => `stateDiagram-v2\n${'  ACCDESCR {\n'.repeat(n)}`,
      (body) => find(body),
      2_000,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
    // A block's own lines are text, in any case of the keyword.
    expect(
      find(
        'stateDiagram-v2\n  direction LR\n  ACCDESCR {\n    direction TB\n  }\n  A --> B',
      ),
    ).toEqual([]);
  });

  it('leaves one of each, the same text twice and similar lines alone', () => {
    for (const body of [
      // An empty description replaces nothing in these.
      'flowchart TD\n  accDescr: One\n  accDescr {}\n  A --> B',
      'erDiagram\n  accDescr { One }\n  accDescr {\n    %% later\n  }\n  A',
      // The same text in the two forms.
      'pie\n  accDescr: One\n  accDescr {\n    One\n  }\n  "a" : 1',
      // Each scope has a direction of its own.
      'erDiagram\n  direction LR\n  subgraph S\n    direction TB\n    A\n  end',
      'stateDiagram-v2\n  direction LR\n  state C {\n    direction TB\n    A --> B\n  }',
      'stateDiagram-v2\n  state C {\n    direction LR\n    A --> B\n    --\n    direction TB\n    E --> F\n  }',
      'stateDiagram-v2\n  direction LR\n  A --> B\n  note right of A\n    direction TB\n  end note',
      // These add to the ones before them.
      'gantt\n  excludes 2024-01-07\n  excludes 2024-01-08\n  includes 2024-01-07\n  includes 2024-01-08',
      'radar-beta\n  axis a, b, c\n  curve min{1, 2, 3}\n  curve max{1, 2, 3}\n  min 0, max 5',
      'wardley-beta\n  size [1100, 600]\n  size [1100,600]',
      'flowchart TD\n  accTitle: One\n  A --> B',
      'flowchart TD\n  accTitle: One\n  A --> B\n  accTitle: One',
      'pie\n  title T\n  "a" : 1\n  title T',
      'flowchart TD\n  accTitle: One\n  %% accTitle: Two\n  A --> B',
      'flowchart TD\n  A["accTitle: Two"] --> B\n  accTitle: One',
      'flowchart TD\n  accTitle: One\n  A --> B\n  ACCTITLE: Two',
      'stateDiagram-v2\n  title A\n  title B',
      'mindmap\n  root\n    accTitle: a\n    accTitle: b',
      'ishikawa-beta\n  accTitle: a\n  P\n  accTitle: b',
      'flowchart TD\n  direction LR\n  A --> B\n  direction BT',
      'flowchart TD\n  subgraph S\n    direction LR\n  end\n  subgraph T\n    direction BT\n  end',
      'flowchart TD\n  subgraph S\n    direction LR\n    subgraph T\n      direction BT\n    end\n  end',
      'classDiagram\n  direction LR\n  class A {\n    direction BT\n  }',
      'block-beta\n  columns 2\n  block:g\n    columns 3\n  end',
      'xychart\n  x-axis [a, b]\n  y-axis 0 --> 10\n  bar [1, 2]',
      'flowchart TD\n  accDescr {\n    accTitle: x\n    accTitle: y\n  }\n  A --> B',
      '%%{init: {"theme": "forest", "themeVariables": {"theme": "x"}}}%%\nflowchart TD\n  A --> B',
      '%%{init: {"a": ["a", "a"], "b": "a: a"}}%%\nflowchart TD\n  A --> B',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('reads CRLF and frontmatter', () => {
    expect(
      find('pie\r\n  title T1\r\n  "a" : 1\r\n  title T2\r\n').map(
        (x) => x.line,
      ),
    ).toEqual([4]);
    expect(
      find('---\ntitle: x\n---\npie\n  title T1\n  "a" : 1\n  title T2').map(
        (x) => x.line,
      ),
    ).toEqual([7]);
  });
});

describe('blank-text-takes-line rule', () => {
  const rule = 'blank-text-takes-line';
  const find = (body: string) => only(block(body, body.split(/\s/)[0]), rule);
  const time = (body: string) =>
    only(block(body, body.split(/\s/)[0]), rule, alone(rule));
  const at = (body: string) => find(body).map((w) => w.line);

  it('reports a blank accTitle or accDescr, naming the line it takes (error)', () => {
    const w = find('flowchart LR\n  accTitle:\n  A --> B\n  C --> D');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[2, 'error']]);
    expect(w[0].message).toBe(
      '`accTitle:` has no text, so mermaid takes the next statement, on line 3, as its text and does not draw it. Write the text after `accTitle:`, or delete the line.',
    );
    for (const [body, lines] of [
      ['stateDiagram-v2\n  ACCDESCR :  \n\n  %% x\n  A --> B', [2]],
      ['classDiagram\n  class A\n  accDescr:\n  class B', [3]],
      ['C4Dynamic\n  accTitle:\n  Person(a, "A")', [2]],
      ['xychart\n  accTitle:\n  bar [1]\n  bar [2]', [2]],
      // The second one is the first one's text.
      ['erDiagram\n  accTitle:\n  accDescr:\n  A\n  B', [2]],
      ['agentflow-beta TB\n  accTitle:\n%%{init: {}}%%\n  A["x"]', [2]],
    ] as const) {
      expect(at(body), body).toEqual(lines);
    }
  });

  it('reports a bare title with the statement right below it', () => {
    for (const [type, row] of [
      ['sequenceDiagram', 'A->>B: x'],
      ['gantt', 'A: 2024-01-01, 1d'],
      ['journey', 'Tea: 5: Me'],
      ['timeline', '2001: a'],
    ]) {
      expect(at(`${type}\n  title\n  ${row}\n  ${row}`), type).toEqual([2]);
      expect(at(`${type}\n  title\n  %% x\n  ${row}`), type).toEqual([2]);
      expect(at(`${type}\n  title\r\n  ${row}\r\n`), type).toEqual([2]);
      // Mermaid reads these as an empty title, or rejects them.
      expect(at(`${type}\n  title  \n  ${row}`), type).toEqual([]);
      expect(at(`${type}\n  title\n\n  ${row}`), type).toEqual([]);
      expect(at(`${type}\n  title\n%%{init: {}}%%\n  ${row}`)).toEqual([]);
    }
    expect(at('sequenceDiagram\n  title:\n  A->>B: x\n  B->>A: y')).toEqual([
      2,
    ]);
  });

  it('leaves text, a last line and types with an empty text alone', () => {
    for (const body of [
      'flowchart LR\n  accTitle: x\n  accDescr { y }\n  A --> B',
      'flowchart LR\n  A --> B\n  accTitle:\n\n  %% end',
      'pie\n  title\n  accTitle:\n  "a" : 1',
      // An agentflow takes the comment as the text.
      'agentflow-beta TB\n  accTitle:\n  %% x\n  A["x"]',
      'gitGraph\n  accDescr:\n  commit',
      'radar-beta\n  accTitle:\n  title\n  axis a, b',
      'quadrantChart\n  title\n  A: [0.1, 0.2]',
      'flowchart LR\n  ACCTITLE:\n  A --> B',
      'classDiagram\n  class A {\n    title\n  accTitle:\n  }',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });

  it('stays linear on a body of blank texts', () => {
    const growth = timeGrowth(
      (n) => `flowchart TD\n${'  accTitle:\n\n'.repeat(n)}`,
      (body) => time(body),
      2_000,
    );
    expect(growth).toBeLessThan(superlinearGrowth());
  });
});

describe('repeated-option rule', () => {
  const rule = 'repeated-option';
  const find = (body: string) => only(block(body, body.split(/\s/)[0]), rule);
  const time = (body: string) =>
    only(block(body, body.split(/\s/)[0]), rule, alone(rule));
  const keys = (body: string) =>
    find(body).map((w) => [w.line, /^`([^`]+)`/.exec(w.message)?.[1]]);

  it('reports an option written twice in one statement (warn)', () => {
    const w = find(
      'flowchart LR\n  A\n  style A fill:#f00,color:#fff,fill:#0f0',
    );
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toBe(
      '`fill` is written twice in this statement: mermaid keeps only the last one, so the first is ignored. Keep one.',
    );
    for (const [body, expected] of [
      ['classDiagram\n  classDef c fill:#f00, fill:#0f0', [[2, 'fill']]],
      [
        'flowchart LR\n  A --> B\n  linkStyle 0 interpolate basis stroke:red,stroke:blue',
        [[3, 'stroke']],
      ],
      [
        'quadrantChart\n  A: [0.1, 0.2] radius: 5, color: #f00, radius: 9',
        [[2, 'radius']],
      ],
      ['venn-beta\n  set A\n  style A fill:#f00, fill:#0f0', [[3, 'fill']]],
      ['usecase-beta\n  actor U\n  U@{ "type": "a", type: b }', [[3, 'type']]],
      [
        'gitGraph\n  commit id: "a" type: REVERSE id: "b" type: HIGHLIGHT',
        [
          [2, 'id:'],
          [2, 'type:'],
        ],
      ],
      [
        'C4Context\n  Person(a, "A")\n  UpdateElementStyle(a, $bgColor="red", $bgColor="blue")',
        [[3, '$bgColor']],
      ],
      [
        'treeView-beta\n  file :::a icon(x) :::b icon(y)',
        [
          [2, ':::'],
          [2, 'icon(...)'],
        ],
      ],
    ] as const) {
      expect(keys(body), body).toEqual(expected);
    }
  });

  it('reports a requirement field set again: the first is kept', () => {
    const w = find(
      'requirementDiagram\n  requirement r {\n    id: 1\n    Risk: high\n    risk: low\n  }\n  element e {\n    type: a\n    type: b\n  }',
    );
    expect(w.map((x) => [x.line, x.message])).toEqual([
      [
        5,
        '`risk` is set again in this block (before on line 4): mermaid keeps only the first one, so this one is ignored. Keep one.',
      ],
      [
        9,
        '`type` is set again in this block (before on line 8): mermaid keeps only the first one, so this one is ignored. Keep one.',
      ],
    ]);
  });

  it("reports a mindmap node's second class or icon", () => {
    const w = find(
      'mindmap\n  Plans\n    Write\n    :::urgent\n    ::icon(fa fa-book)\n    %% x\n    :::large\n    Read\n    :::large',
    );
    expect(w.map((x) => [x.line, x.message])).toEqual([
      [
        7,
        '`:::` is written again for the same node (before on line 4): mermaid keeps only the last one, so the earlier one is ignored. Keep one, with every class in it.',
      ],
    ]);
  });

  it('leaves the same value twice, options that add up and text alone', () => {
    for (const body of [
      'flowchart LR\n  A\n  style A fill:#f00,fill:#f00,stroke:#000,stroke-width:2px',
      'flowchart LR\n  A\n  style A fill:rgb(1,2,3),stroke:rgb(4,5,6)',
      'gitGraph\n  commit id: "a" tag: "x" tag: "y"',
      'gitGraph\n  commit id: "a" msg: "id: b"',
      'C4Context\n  Person(a, "costs $x=1, $x=2", $sprite="p", $tags="q")',
      'treeView-beta\n  "file :::a" :::b ## see :::c',
      'requirementDiagram\n  requirement r {\n    id: 1\n  }\n  requirement s {\n    id: 2\n  }',
      'mindmap\n  Plans\n    Write\n    :::a\n    ::icon(x)\n    Read\n    :::b\n    ::icon(y)',
      'flowchart LR\n  A["style A fill:#f00,\n  style A fill:#f00,fill:#0f0"]',
      'classDiagram\n  class A {\n    style A fill:#f00,fill:#0f0\n  }',
      'sequenceDiagram\n  style A fill:#f00,fill:#0f0',
    ]) {
      expect(keys(body), body).toEqual([]);
    }
  });

  it('stays linear on long statements', () => {
    for (const [head, part] of [
      ['flowchart LR\n  style A ', 'fill:rgb(1,'],
      ['flowchart LR\n  style A fill:rgb(1', '  '],
      ['requirementDiagram\n  requirement r', '  '],
      ['flowchart LR\n  style A', ' ,A'],
      ['gitGraph\n  commit ', 'id: '],
      ['C4Context\n  Person(a', ', $x='],
      ['treeView-beta\n  a ', 'icon('],
      ['quadrantChart\n  A: ', '[0.1'],
      ['usecase-beta\n  A', '@{ '],
      ['requirementDiagram\n  r ', 'a '],
    ]) {
      const growth = timeGrowth(
        (n) => head + part.repeat(n),
        (body) => time(body),
        2_000,
      );
      expect(growth, head).toBeLessThan(superlinearGrowth());
    }
  });
});

describe('style-replaced rule', () => {
  const rule = 'style-replaced';
  const find = (body: string) => only(block(body, body.split(/\s/)[0]), rule);
  const time = (body: string) =>
    only(block(body, body.split(/\s/)[0]), rule, alone(rule));
  const at = (body: string) => find(body).map((w) => w.line);

  it('reports the properties a later statement drops (warn)', () => {
    const w = find(
      'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00,color:red\n  linkStyle 0 stroke-width:4px',
    );
    expect(w.map((x) => [x.line, x.severity])).toEqual([[4, 'warn']]);
    expect(w[0].message).toBe(
      '`linkStyle 0` is written again (before on line 3): mermaid keeps only the last statement, so `stroke` and `color` from the earlier one are not applied. Put every property in one statement.',
    );
    for (const [body, lines] of [
      [
        'flowchart LR\n  A --> B --> C\n  linkStyle 0,1 stroke:#f00\n  linkStyle 1 color:red',
        [4],
      ],
      [
        'flowchart LR\n  A --> B\n  linkStyle default stroke:#f00\n  linkStyle default color:red',
        [4],
      ],
      [
        'flowchart LR\n  A --> B\n  linkStyle 0 interpolate basis\n  linkStyle 0 color:red',
        [4],
      ],
      ['block\n  A B\n  style A,B fill:#f00\n  style A color:#fff', [4]],
      [
        'stateDiagram-v2\n  A --> B\n  style A fill:#f00\n  style A color:#fff',
        [4],
      ],
      ['quadrantChart\n  classDef c radius: 9\n  classDef c color: #f00', [3]],
      [
        'usecase-beta\n  actor A:::c\n  classDef c fill:#f00\n  classDef c color:#fff',
        [4],
      ],
    ] as const) {
      expect(at(body), body).toEqual(lines);
    }
  });

  it('leaves a full replacement, other targets and merging types alone', () => {
    for (const body of [
      'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00\n  linkStyle 0 stroke:#00f,color:red',
      'flowchart LR\n  A --> B --> C\n  linkStyle default color:red\n  linkStyle 0 stroke:#f00\n  linkStyle 1 color:red',
      // The curve alone changes, the rest stays.
      'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00\n  linkStyle 0 interpolate basis',
      'flowchart LR\n  A\n  style A fill:#f00\n  style A color:#fff\n  classDef c fill:#f00\n  classDef c color:#fff',
      'classDiagram\n  class A\n  style A fill:#f00\n  style A color:#fff',
      'stateDiagram-v2\n  A --> B\n  classDef c fill:#f00\n  classDef c color:#fff',
      'block\n  A\n  classDef c fill:#f00\n  classDef c color:#fff',
    ]) {
      expect(at(body), body).toEqual([]);
    }
  });

  it('stays linear, in time and in what it says', () => {
    const many = (n: number) =>
      `flowchart LR\n  linkStyle ${Array.from({ length: n }, (_, i) => i).join(',')} ${Array.from({ length: n }, (_, i) => `p${i}:1`).join(',')}\n${Array.from({ length: n }, (_, i) => `  linkStyle ${i} a:1\n`).join('')}`;
    const growth = timeGrowth(many, (body) => time(body), 500);
    expect(growth).toBeLessThan(superlinearGrowth());
    const curves = (n: number) =>
      `${many(n).split('\n').slice(0, 2).join('\n')}\n  linkStyle ${Array.from({ length: n }, (_, i) => i).join(',')} interpolate basis\n`;
    expect(timeGrowth(curves, (body) => time(body), 1_000)).toBeLessThan(
      superlinearGrowth(),
    );
    for (const w of find(many(50))) {
      expect(w.message.length).toBeLessThan(400);
    }
  });
});

describe('redeclaration-ignored rule', () => {
  const rule = 'redeclaration-ignored';
  const find = (body: string) => only(block(body, body.split(/\s/)[0]), rule);
  const time = (body: string) =>
    only(block(body, body.split(/\s/)[0]), rule, alone(rule));
  const found = (body: string) => find(body).map((w) => [w.line, w.message]);

  it('reports a second, different name, title or data block (warn)', () => {
    expect(
      find('erDiagram\n  p[Person]\n  p[Human]').map((w) => w.severity),
    ).toEqual(['warn']);
    expect(
      found('erDiagram\n  p[Person]\n  p["Human"] {\n    int id\n  }'),
    ).toEqual([
      [
        3,
        'the entity `p` is given an alias again (before on line 2): mermaid keeps only the first one, so this one is ignored. Keep one.',
      ],
    ]);
    expect(
      found(
        'flowchart LR\n  subgraph S [One]\n    A\n  end\n  subgraph S ["Two"]\n    B\n  end',
      ),
    ).toEqual([
      [
        5,
        'the subgraph `S` is given a title again (before on line 2): mermaid keeps only the first one, so this title is not drawn. Keep one.',
      ],
    ]);
    // The first header's title is its id.
    expect(
      found(
        'flowchart LR\n  subgraph S\n    A\n  end\n  subgraph S [Two]\n    B\n  end',
      ).map(([line]) => line),
    ).toEqual([5]);
    expect(
      found(
        'agentflow-beta TB\n  flow S [One]\n    A["x"]\n  end\n  flow S [Two]\n    B["y"]\n  end',
      ).map(([, message]) => message),
    ).toEqual([
      'the flow `S` is given a title again (before on line 2): mermaid keeps only the last one, so the earlier title is not drawn. Keep one.',
    ]);
    expect(
      found(
        'eventmodeling\ntf 01 evt Bought [[P]]\ndata P {\n  a\n}\ndata P {\n  b\n}',
      ).map(([line, message]) => [line, String(message).slice(0, 44)]),
    ).toEqual([[6, 'the data block `P` is written again (before ']]);
  });

  it('reports a second label for a block', () => {
    expect(found('block\n  A["one"] B\n  A["two"]')).toEqual([
      [
        3,
        'the block `A` is given a label again (before on line 2): mermaid keeps only the last one, so the earlier label is not drawn. Keep one.',
      ],
    ]);
    for (const body of [
      'block-beta\n  A["one"] B\n  A["two"] --> B',
      'block\n  A B["one"]\n  A-->B(("two"))',
      'block\n  block:g["one"]\n    A\n  end\n  g["two"]',
      'block\n  B<["one"]>(right)\n  B<["two"]>(right)',
      'block\n  A["one"] A["two"]',
      // No comment here: mermaid reads the rest of the line.
      'block\n  A["one"] %% A["two"]',
      'block A["one"]\n  A["two"]',
    ]) {
      expect(found(body), body).toHaveLength(1);
    }
  });

  it('reports a second label for a class namespace', () => {
    expect(
      found(
        'classDiagram\n  namespace N["one"] {\n    class X\n  }\n  namespace N["two"] {\n    class Y\n  }',
      ),
    ).toEqual([
      [
        5,
        'the namespace `N` is given a label again (before on line 2): mermaid keeps only the last one, so the earlier label is not drawn. Keep one.',
      ],
    ]);
    for (const body of [
      // `A.B` and a `B` inside `A` are one namespace.
      'classDiagram\n  namespace A {\n    namespace B["one"] {\n      class X\n    }\n  }\n  namespace A.B["two"] {\n    class Y\n  }',
      'classDiagram\n  namespace N["a } b"] {\n    class X {\n      +int a\n    }\n  }\n  namespace N["two"]{\n    class Y\n  }',
      'classDiagram\n  namespace `a b`["one"] { class X }\n  namespace `a b`["two"] { class Y }',
    ]) {
      expect(found(body), body).toHaveLength(1);
    }
  });

  it('stays linear on deep namespaces and a long outer name', () => {
    const nested = (n: number) =>
      `classDiagram\n${'namespace Outer["one"] {\n'.repeat(n)}`;
    const long = (n: number) =>
      `classDiagram\nnamespace ${'a'.repeat(n * 20)} {\n${'namespace N["one"] {\n}\n'.repeat(n)}`;
    for (const body of [nested, long]) {
      const growth = timeGrowth(body, time, 2_000);
      expect(growth, body.name).toBeLessThan(superlinearGrowth());
    }
  });

  it('leaves the same text, a first one and other names alone', () => {
    for (const body of [
      'block\n  A["one"] B\n  A["one"] --> B\n  A --> B',
      'block\n  A[" "] B\n  A["two"]',
      // A label that is the id is none: mermaid keeps the other.
      'block\n  A["one"] B\n  A["A"]',
      'block\n  A["A"] B\n  A["two"]',
      'block\n  A["one"] B["two"]\n  A -- "two" --> B',
      'block\n  A["one"] B\n  %% A["two"]',
      'block\n  A["see A[\'two\'] and\n  A[two] x"] B',
      'classDiagram\n  namespace N["one"] {\n    class X\n  }\n  namespace N["one"] {\n    class Y\n  }\n  namespace N {\n    class Z\n  }',
      'classDiagram\n  namespace A {\n    namespace N["one"] {\n      class X\n    }\n  }\n  namespace N["two"] {\n    class Y\n  }',
      'erDiagram\n  p[Person]\n  p["Person"]\n  o[Order]\n  p ||--o{ o : has',
      'erDiagram\n  p ||--o{ o : has\n  p[Person]',
      'erDiagram\n  p {\n    int id\n  }\n  p[Person]',
      'flowchart LR\n  subgraph S [One]\n    A\n  end\n  subgraph S ["One"]\n    B\n  end\n  subgraph S\n    C\n  end',
      'flowchart LR\n  subgraph S [One]\n    subgraph S [Two]\n      A\n    end\n  end',
      'agentflow-beta TB\n  flow S\n    A["x"]\n  end\n  flow S [Two]\n    B["y"]\n  end',
      'eventmodeling\ndata P {\n}\ndata P {\n  b\n}\ndata P {\n  b\n}',
    ]) {
      expect(found(body), body).toEqual([]);
    }
  });

  it('stays linear on a long run of blanks', () => {
    for (const head of [
      'flowchart LR\n  subgraph S',
      'agentflow-beta TB\n  flow S',
      'eventmodeling\ndata P',
      'erDiagram\n  p',
      'classDiagram\n  namespace N',
      'block\n  A',
    ]) {
      const growth = timeGrowth(
        (n) => `${head}${' '.repeat(n)}!`,
        (body) => time(body),
        5_000,
      );
      expect(growth, head).toBeLessThan(superlinearGrowth());
    }
  });
});
