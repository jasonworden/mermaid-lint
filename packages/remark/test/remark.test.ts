import { remark } from 'remark';
import remarkLint from 'remark-lint';
import { describe, expect, it, vi } from 'vitest';
import { makeMermaidProject } from '../../core/test/helpers/mermaid-project.js';

import remarkLintMermaid, { remarkMermaidFix } from '../index.js';

async function lint(markdown: string): Promise<string[]> {
  const file = await remark()
    .use(remarkLint)
    .use(remarkLintMermaid)
    .process(markdown);
  return file.messages.map((m) => m.reason);
}

/**
 * Run the fix transformer and return the serialized document. The fix is only
 * observable on stringify (mirrors `remark --output`), so we round-trip.
 */
async function fix(
  markdown: string,
  options?: Parameters<typeof remarkMermaidFix>[0],
): Promise<string> {
  const file = await remark().use(remarkMermaidFix, options).process(markdown);
  return String(file);
}

async function lintFile(markdown: string) {
  return remark().use(remarkLint).use(remarkLintMermaid).process(markdown);
}

describe('@mermaid-lint/remark', () => {
  it('passes on a valid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    expect(await lint(md)).toEqual([]);
  });

  it('reports an error on an invalid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const msgs = await lint(md);
    expect(msgs.length).toBeGreaterThan(0);
  });

  it('does not report errors on non-mermaid code blocks', async () => {
    const md = '```js\nconsole.log("hello")\n```\n';
    expect(await lint(md)).toEqual([]);
  });

  it('passes on markdown with no code blocks', async () => {
    const md = '# Hello\n\nSome text.\n';
    expect(await lint(md)).toEqual([]);
  });

  it('reports error line number relative to document (not fence body)', async () => {
    // Fence opens at line 3 (1-indexed). Error is in the body.
    // Absolute line = fenceStartLine + error.line
    const md =
      'Line one\n\n```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const file = await lintFile(md);
    expect(file.messages.length).toBeGreaterThan(0);
    const msg = file.messages[0];
    // The fence opens on line 3. Error is on line 2 of body (5 absolute).
    // Absolute line = fenceStartLine (3) + errorBodyLine (2) = 5
    expect(msg.line).toBe(5);
  });

  it('strict mode: reports warn-severity findings as errors', async () => {
    // prefer-flowchart is a warn-severity rule: hidden by default, shown in strict.
    const md = '```mermaid\ngraph LR\n  A --> B\n```\n';
    const fileDefault = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid)
      .process(md);
    expect(fileDefault.messages).toHaveLength(0); // strict=false by default

    const fileStrict = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { strict: true })
      .process(md);
    expect(fileStrict.messages.length).toBeGreaterThan(0);
  });

  // remark shows no rule id, so a mermaid 13 warning's id leads its message.
  it('leads a mermaid warning with its id, mermaid/<CODE>', async () => {
    const file = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { strict: true })
      .process(
        '```mermaid\nflowchart LR\n  A --> B\n  style ghost fill:#cfc\n```\n',
      );
    expect(file.messages.map((m) => [m.line, m.reason])).toEqual([
      [
        4,
        'mermaid/STYLE_UNKNOWN_NODE: Style applied to unknown node "ghost". This may indicate a typo. The node will be created automatically.',
      ],
    ]);
  });

  it('writes a related location into the message, as (line N: ...)', async () => {
    const file = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, {
        strict: true,
        rules: { 'no-experimental': 'off', 'require-acc-title': 'off' },
      })
      .process('```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n');
    expect(file.messages.map((m) => [m.line, m.reason])).toEqual([
      [
        5,
        'mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `set A` repeats an earlier one. Each copy is drawn, and the last size counts; declare each once. (line 3: First declared here: `set A`.)',
      ],
    ]);
  });

  // venn-no-sets is an error and off on mermaid 13, where mermaid's own
  // finding stands in for it at the same severity, so it shows without strict.
  it('reports an error rule mermaid 13 covers without strict', async () => {
    const reasons = await lint('```mermaid\nvenn-beta\n  title T\n```\n');
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(/^mermaid\/VENN_EMPTY: /);
  });

  it('rules: enables an off-by-default rule', async () => {
    // no-orphan-nodes is `off` by default: C is declared but never connected.
    const md = '```mermaid\nflowchart LR\n  A --> B\n  C[Orphan]\n```\n';

    const fileDefault = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid)
      .process(md);
    expect(fileDefault.messages).toHaveLength(0); // off by default

    const fileEnabled = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { rules: { 'no-orphan-nodes': 'error' } })
      .process(md);
    expect(fileEnabled.messages.length).toBeGreaterThan(0);
  });

  it('rules: turns frontmatter-must-be-first on for mermaid 13, at its 12 default too', async () => {
    // mermaid 13 (bundled) reads frontmatter below a comment, so the
    // portability rule is off by default there.
    const md =
      '```mermaid\n%% note\n---\ntitle: T\n---\nflowchart LR\n  A --> B\n```\n';
    const byDefault = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid)
      .process(md);
    expect(byDefault.messages).toHaveLength(0);

    const enabled = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, {
        rules: { 'frontmatter-must-be-first': 'error' },
      })
      .process(md);
    expect(enabled.messages).toHaveLength(1);
    expect(enabled.messages[0].reason).toContain(
      'frontmatter is not the first thing in the diagram',
    );
  });

  it('rules: silences a rule even under strict', async () => {
    // no-self-loop is warn-severity; strict would surface it, but an explicit
    // `off` override wins.
    const md = '```mermaid\nflowchart LR\n  A --> A\n```\n';

    const strict = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { strict: true })
      .process(md);
    expect(strict.messages.length).toBeGreaterThan(0);

    const silenced = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, {
        strict: true,
        rules: { 'no-self-loop': 'off' },
      })
      .process(md);
    expect(silenced.messages).toHaveLength(0);
  });

  it('honors an in-diagram suppression directive', async () => {
    // Control: without the directive, the duplicate id is flagged.
    const control =
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const controlFile = await remark()
      .use(remarkLintMermaid, { strict: true })
      .process(control);
    expect(controlFile.messages.length).toBeGreaterThan(0);
    expect(controlFile.messages.map(String).join('\n')).toContain(
      'declared with label',
    );

    // Same diagram, but the finding is suppressed via directive.
    const md =
      '```mermaid\nflowchart LR\n  A[x] --> B\n%% mermaid-lint-disable-next-line duplicate-ids: upstream\n  A[y] --> C\n```\n';
    const file = await remark()
      .use(remarkLintMermaid, { strict: true })
      .process(md);
    expect(file.messages).toHaveLength(0);
  });

  it('honors a document-level suppression directive', async () => {
    // Control: without the directive, the duplicate id is flagged.
    const control =
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const controlFile = await remark()
      .use(remarkLintMermaid, { strict: true })
      .process(control);
    expect(controlFile.messages.length).toBeGreaterThan(0);
    expect(controlFile.messages.map(String).join('\n')).toContain(
      'declared with label',
    );

    // Same diagram, but a file-level directive suppresses it document-wide.
    const md =
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored docs -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const file = await remark()
      .use(remarkLintMermaid, { strict: true })
      .process(md);
    expect(file.messages).toHaveLength(0);
  });

  it('handles multiple mermaid blocks in one document', async () => {
    const md = [
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      '```mermaid',
      'flowchart LR',
      '  C -->|broken label D',
      '```',
      '',
    ].join('\n');
    const msgs = await lint(md);
    expect(msgs.length).toBe(1); // only the second block is invalid
  });
});

describe('@mermaid-lint/remark — autofix (remarkMermaidFix)', () => {
  const NOTE =
    '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A:hello\n```\n';
  const INIT =
    '```mermaid\n%%{INIT: {"theme": "forest"}}%%\nflowchart LR\n  A --> B\n```\n';

  it('applies a rule-backed fix where the lint rule would report it', async () => {
    // An error-severity rule reports without `strict`; a warning needs it.
    expect(await fix(NOTE)).toContain('note left of A: hello');
    expect(await fix(INIT, { strict: true })).toContain('%%{init:');
  });

  it("applies a mermaid-12-only rule's fix with the lint rule's `mermaid` alone", async () => {
    const md =
      '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00\n```\n';
    expect(await fix(md, { strict: true })).toContain('color: f00');
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'quadrantChart',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      expect(await fix(md, { strict: true, mermaid: 'project' })).toContain(
        'color: #f00',
      );
    } finally {
      cwd.mockRestore();
    }
  });

  it('leaves a rule-backed fix alone where the lint rule would not report', async () => {
    expect(await fix(INIT)).toContain('%%{INIT:');
    expect(
      await fix(INIT, {
        strict: true,
        rules: { 'keyword-case-ignored': 'off' },
      }),
    ).toContain('%%{INIT:');
    expect(
      await fix(NOTE, { rules: { 'state-truncated-text': 'off' } }),
    ).toContain('note left of A:hello');
    const suppressed = NOTE.replace(
      '  note left',
      '  %% mermaid-lint-disable-next-line state-truncated-text: meant\n  note left',
    );
    expect(await fix(suppressed)).toContain('note left of A:hello');
    // A file-scope directive holds it back too.
    expect(
      await fix(
        `<!-- mermaid-lint-disable-file state-truncated-text: meant -->\n\n${NOTE}`,
      ),
    ).toContain('note left of A:hello');
  });

  it('normalizes -> to --> in a flowchart block', async () => {
    const out = await fix('```mermaid\nflowchart LR\n  A -> B\n```\n');
    expect(out).toContain('A --> B');
    expect(out).not.toContain('A -> B');
  });

  it('normalizes -> to --> in a graph block', async () => {
    const out = await fix('```mermaid\ngraph LR\n  A -> B\n```\n');
    expect(out).toContain('A --> B');
  });

  it('inserts a missing sequence-message colon', async () => {
    const out = await fix(
      '```mermaid\nsequenceDiagram\n  Alice->>Bob hi\n```\n',
    );
    expect(out).toContain('Alice->>Bob: hi');
  });

  it('fixes multiple arrows in one block', async () => {
    const out = await fix(
      '```mermaid\nflowchart LR\n  A -> B\n  B -> C\n```\n',
    );
    expect(out).toContain('A --> B');
    expect(out).toContain('B --> C');
    expect(out).not.toContain('A -> B'); // single-arrow form gone
    expect(out).not.toContain('B -> C');
  });

  it('leaves a valid mermaid block unchanged', async () => {
    const out = await fix('```mermaid\nflowchart LR\n  A --> B\n```\n');
    expect(out).toContain('A --> B');
    expect(out).not.toContain('--->'); // no double-application
  });

  it('does not touch non-mermaid code blocks', async () => {
    const out = await fix('```js\nconst x = a -> b\n```\n');
    expect(out).toContain('a -> b'); // untouched
  });

  it('does not mechanically fix an unfixable / semantic-only issue', async () => {
    // A broken label has no mechanical fix; the body should round-trip as-is.
    const out = await fix(
      '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n',
    );
    expect(out).toContain('A -->|broken label B');
  });

  it('is idempotent — running twice equals running once', async () => {
    const md = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const once = await fix(md);
    const twice = await fix(once);
    expect(twice).toBe(once);
  });

  it('preserves surrounding markdown structure', async () => {
    const md = [
      '# Title',
      '',
      'Some prose.',
      '',
      '```mermaid',
      'flowchart LR',
      '  A -> B',
      '```',
      '',
      '- list item',
      '',
    ].join('\n');
    const out = await fix(md);
    expect(out).toContain('# Title');
    expect(out).toContain('Some prose.');
    // remark-stringify normalizes bullet markers (`-` → `*`) under --output;
    // that reflow is inherent to remark, so assert content survives, not syntax.
    expect(out).toContain('list item');
    expect(out).toContain('A --> B');
  });

  it('fixes a mermaid fence nested in a list item', async () => {
    const md = [
      '- step one',
      '',
      '  ```mermaid',
      '  flowchart LR',
      '    A -> B',
      '  ```',
      '',
    ].join('\n');
    const out = await fix(md);
    expect(out).toContain('A --> B');
  });

  it('reporting and fixing compose in one pipeline', async () => {
    const md = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const file = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid)
      .use(remarkMermaidFix)
      .process(md);
    expect(String(file)).toContain('A --> B');
  });

  it('leaves a diagram of an unhandled type untouched', async () => {
    // Arrow/colon fixes only apply to flowchart/graph/sequence; an `->` inside
    // another diagram type must round-trip unchanged.
    const out = await fix('```mermaid\npie title T\n  "A" -> 1\n```\n');
    expect(out).toContain('"A" -> 1');
    expect(out).not.toContain('-->');
  });
});

describe('@mermaid-lint/remark — fmt option (report-only)', () => {
  const FORMATTED = '```mermaid\nflowchart LR\n    A --> B\n```\n';
  const UNFORMATTED = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  // A stray `end` unbalances the blocks, so `fmt` declines the diagram.
  const DECLINED = '```mermaid\nflowchart LR\n  A --> B\n  end\n```\n';
  // `%% mermaid-lint-fmt: off` (#279) keeps `fmt` away from the diagram.
  const DISABLED =
    '```mermaid\nflowchart LR\n  %% mermaid-lint-fmt: off\n  A --> B\n```\n';
  const NOT_FORMATTED = /not formatted.*mermaid-lint fmt/;

  async function fmtMessages(markdown: string, fmt: unknown = true) {
    const file = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { fmt } as never)
      .process(markdown);
    return file.messages.filter((m) => NOT_FORMATTED.test(m.reason));
  }

  it('is off by default', async () => {
    expect(await lint(UNFORMATTED)).toEqual([]);
  });

  it('reports nothing for a formatted block', async () => {
    expect(await fmtMessages(FORMATTED)).toEqual([]);
  });

  it('reports an unformatted block once, at its opening fence', async () => {
    const msgs = await fmtMessages(`# Title\n\n${FORMATTED}\n${UNFORMATTED}`);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].line).toBe(8);
    expect(msgs[0].column).toBe(1);
  });

  it('reports nothing for a block fmt declines', async () => {
    expect(await fmtMessages(DECLINED)).toEqual([]);
  });

  it('reports nothing for a block that turns formatting off', async () => {
    expect(await fmtMessages(DISABLED)).toEqual([]);
  });

  it('honors indent', async () => {
    expect(await fmtMessages(UNFORMATTED, { indent: 2 })).toEqual([]);
    expect(await fmtMessages(FORMATTED, { indent: 'tab' })).toHaveLength(1);
  });

  it('rejects an invalid indent', async () => {
    // unified-lint-rule turns the thrown error into a message on the file.
    const file = await remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { fmt: { indent: 0 } })
      .process(FORMATTED);
    expect(file.messages.map((m) => m.reason).join('\n')).toMatch(
      /indent must be a number of spaces from 1 to 8/,
    );
  });

  it('remarkMermaidFix never formats', async () => {
    expect(await fix(UNFORMATTED)).toBe(UNFORMATTED);
  });
});

describe('@mermaid-lint/remark — mermaid option', () => {
  const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  async function lintWith(mermaid: unknown): Promise<string[]> {
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'NEVER',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const file = await remark()
        .use(remarkLint)
        .use(remarkLintMermaid, { mermaid } as never)
        .process(md);
      return file.messages.map((m) => m.reason);
    } finally {
      cwd.mockRestore();
    }
  }

  it('validates with the project mermaid when set to "project"', async () => {
    expect((await lintWith('project')).length).toBeGreaterThan(0);
  });
  it('stays on the bundled mermaid when unset or "bundled"', async () => {
    expect(await lintWith(undefined)).toEqual([]);
    expect(await lintWith('bundled')).toEqual([]);
  });
  it('rejects an invalid value rather than falling back to bundled', async () => {
    expect((await lintWith('Project')).join('\n')).toContain(
      'remark-lint:mermaid: mermaid must be "bundled" or "project", got: "Project"',
    );
  });
});

describe('a fence left open above a mermaid fence', () => {
  const open =
    '# Doc\n\n```text\nsome output\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';

  it('is reported at that fence', async () => {
    const file = await lintFile(open);
    expect(file.messages).toHaveLength(1);
    expect(file.messages[0].reason).toContain('is not closed before');
    expect(file.messages[0].line).toBe(3);
  });

  it('is reported when the fence never closes at all', async () => {
    const md = '````text\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const msgs = await lint(md);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toContain('is not closed before');
  });

  it('is not reported for a fence that quotes the diagram properly', async () => {
    const md = '````text\n```mermaid\nflowchart LR\n  a --> a\n```\n````\n';
    expect(await lint(md)).toEqual([]);
  });

  it('is not reported where remark sees no code block', async () => {
    // Core's line scanner takes the ``` inside the comment for a fence;
    // remark knows it is a comment, and the diagram below it is real.
    const md =
      '<!--\n```text\n-->\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    expect(await lint(md)).toEqual([]);
  });
});

describe('@mermaid-lint/remark — render option', () => {
  const GANTT =
    '# Plan\n\n```mermaid\ngantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n```\n';
  async function lintWith(render: unknown) {
    return remark()
      .use(remarkLint)
      .use(remarkLintMermaid, { render } as never)
      .process(GANTT);
  }

  it('is off by default: a gantt task with no start passes', async () => {
    expect((await lintWith(undefined)).messages).toEqual([]);
  });
  it('reports what a render finds when set', async () => {
    const { messages } = await lintWith(true);
    expect(messages).toHaveLength(1);
    expect(messages[0].line).toBe(7);
    expect(messages[0].reason).toContain('has no start');
  });
  it('rejects a value that is not a boolean', async () => {
    expect(
      (await lintWith('yes')).messages.map((m) => m.reason).join('\n'),
    ).toContain(
      'remark-lint:mermaid: render must be true or false, got: "yes"',
    );
  });
});
