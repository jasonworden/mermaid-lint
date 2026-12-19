import { TextlintKernel } from '@textlint/kernel';
import markdownPlugin from '@textlint/textlint-plugin-markdown';
import { describe, expect, it, vi } from 'vitest';
import { makeMermaidProject } from '../../core/test/helpers/mermaid-project.js';

import rule from '../index.js';

const kernel = new TextlintKernel();

function lint(text: string, options: Record<string, unknown> = {}) {
  return kernel.lintText(text, {
    ext: '.md',
    plugins: [{ pluginId: 'markdown', plugin: markdownPlugin }],
    rules: [{ ruleId: 'mermaid', rule, options }],
  });
}

/** Run the `textlint --fix` equivalent and return the corrected document text. */
async function fix(text: string, options: Record<string, unknown> = {}) {
  const { output } = await kernel.fixText(text, {
    ext: '.md',
    plugins: [{ pluginId: 'markdown', plugin: markdownPlugin }],
    rules: [{ ruleId: 'mermaid', rule, options }],
  });
  return output;
}

describe('@mermaid-lint/textlint', () => {
  it('passes on a valid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(0);
  });

  it('reports an error on an invalid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const { messages } = await lint(md);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0].ruleId).toBe('mermaid');
  });

  it('does not report on non-mermaid code blocks', async () => {
    const md = '```js\nconsole.log("hello")\n```\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(0);
  });

  it('passes on markdown with no code blocks', async () => {
    const md = '# Hello\n\nSome text.\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(0);
  });

  it('reports the error at the correct absolute document line', async () => {
    // Fence opens at line 3; body error is on body line 2 → 3 + 2 = 5.
    const md =
      'Line one\n\n```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const { messages } = await lint(md);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0].line).toBe(5);
  });

  it('reports warn-severity findings only in strict mode', async () => {
    // prefer-flowchart is a warn-severity rule: hidden by default, shown in strict.
    const md = '```mermaid\ngraph LR\n  A --> B\n```\n';
    const lenient = await lint(md);
    expect(lenient.messages).toHaveLength(0);

    const strict = await lint(md, { strict: true });
    expect(strict.messages.length).toBeGreaterThan(0);
  });

  // textlint shows no rule id, so a mermaid 13 warning's id leads its message.
  it('leads a mermaid warning with its id, mermaid/<CODE>', async () => {
    const { messages } = await lint(
      '```mermaid\nflowchart LR\n  A --> B\n  style ghost fill:#cfc\n```\n',
      { strict: true },
    );
    expect(messages.map((m) => [m.line, m.message])).toEqual([
      [
        4,
        'mermaid/STYLE_UNKNOWN_NODE: Style applied to unknown node "ghost". This may indicate a typo. The node will be created automatically.',
      ],
    ]);
  });

  it('writes a related location into the message, as (line N: ...)', async () => {
    const { messages } = await lint(
      '```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n',
      {
        strict: true,
        rules: { 'no-experimental': 'off', 'require-acc-title': 'off' },
      },
    );
    expect(messages.map((m) => [m.line, m.message])).toEqual([
      [
        5,
        'mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `set A` repeats an earlier one. Each copy is drawn, and the last size counts; declare each once. (line 3: First declared here: `set A`.)',
      ],
    ]);
  });

  it('rules: enables an off-by-default rule', async () => {
    // no-orphan-nodes is `off` by default: C is declared but never connected.
    const md = '```mermaid\nflowchart LR\n  A --> B\n  C[Orphan]\n```\n';
    const lenient = await lint(md);
    expect(lenient.messages).toHaveLength(0); // off by default

    const enabled = await lint(md, { rules: { 'no-orphan-nodes': 'error' } });
    expect(enabled.messages.length).toBeGreaterThan(0);
  });

  it('rules: turns frontmatter-must-be-first on for mermaid 13, at its 12 default too', async () => {
    // mermaid 13 (bundled) reads frontmatter below a comment, so the
    // portability rule is off by default there.
    const md =
      '```mermaid\n%% note\n---\ntitle: T\n---\nflowchart LR\n  A --> B\n```\n';
    expect((await lint(md)).messages).toHaveLength(0);
    const enabled = await lint(md, {
      rules: { 'frontmatter-must-be-first': 'error' },
    });
    expect(enabled.messages).toHaveLength(1);
    expect(enabled.messages[0].message).toContain(
      'frontmatter is not the first thing in the diagram',
    );
  });

  it('rules: silences a rule even under strict', async () => {
    // no-self-loop is warn-severity; strict surfaces it, but `off` overrides.
    const md = '```mermaid\nflowchart LR\n  A --> A\n```\n';
    const strict = await lint(md, { strict: true });
    expect(strict.messages.length).toBeGreaterThan(0);

    const silenced = await lint(md, {
      strict: true,
      rules: { 'no-self-loop': 'off' },
    });
    expect(silenced.messages).toHaveLength(0);
  });

  it('honors an in-diagram suppression directive', async () => {
    // Control: without the directive, the duplicate id is flagged.
    const control =
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const { messages: controlMessages } = await lint(control, {
      strict: true,
    });
    expect(controlMessages.length).toBeGreaterThan(0);
    expect(controlMessages.map((m) => m.message).join('\n')).toContain(
      'declared with label',
    );

    // Same diagram, but the finding is suppressed via directive.
    const md =
      '```mermaid\nflowchart LR\n  A[x] --> B\n%% mermaid-lint-disable-next-line duplicate-ids: upstream\n  A[y] --> C\n```\n';
    const { messages } = await lint(md, { strict: true });
    expect(messages).toHaveLength(0);
  });

  it('honors a document-level suppression directive', async () => {
    // Control: without the directive, the duplicate id is flagged.
    const control =
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const { messages: controlMessages } = await lint(control, {
      strict: true,
    });
    expect(controlMessages.length).toBeGreaterThan(0);
    expect(controlMessages.map((m) => m.message).join('\n')).toContain(
      'declared with label',
    );

    // Same diagram, but a file-level directive suppresses it document-wide.
    const md =
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored docs -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const { messages } = await lint(md, { strict: true });
    expect(messages).toHaveLength(0);
  });
});

describe('@mermaid-lint/textlint — autofix (--fix)', () => {
  it('normalizes a flowchart arrow (-> to -->)', async () => {
    const md = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    expect(await fix(md)).toBe('```mermaid\nflowchart LR\n  A --> B\n```\n');
  });

  it('inserts a missing sequence-message colon', async () => {
    const md = '```mermaid\nsequenceDiagram\n  Alice->>Bob hello\n```\n';
    expect(await fix(md)).toBe(
      '```mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n```\n',
    );
  });

  const GANTT =
    '```mermaid\ngantt\n  excludes weekend\n  T : 2024-01-04, 4d\n```\n';
  const INIT =
    '```mermaid\n%%{INIT: {"theme": "forest"}}%%\nflowchart LR\n  A --> B\n```\n';
  const LINK =
    '```mermaid\nsequenceDiagram\n  participant A\n  link A: Docs https://x.io\n```\n';
  const NOTE =
    '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A:hello\n```\n';

  it('applies a rule-backed fix where the rule reports it (strict for a warning)', async () => {
    expect(await fix(GANTT, { strict: true })).toBe(
      GANTT.replace('weekend', 'weekends'),
    );
    expect(await fix(INIT, { strict: true })).toBe(
      INIT.replace('INIT', 'init'),
    );
    expect(await fix(LINK, { strict: true })).toBe(
      LINK.replace('Docs https', 'Docs @ https'),
    );
    // An error-severity rule reports, and fixes, without `strict`.
    expect(await fix(NOTE)).toBe(NOTE.replace('A:hello', 'A: hello'));
  });

  it('leaves a rule-backed fix alone where the rule does not report', async () => {
    // A warning without `strict` is not reported, so not fixed either.
    for (const md of [GANTT, INIT, LINK]) {
      expect(await fix(md), md).toBe(md);
      expect((await lint(md)).messages, md).toEqual([]);
    }
    // A rule turned off.
    expect(
      await fix(INIT, {
        strict: true,
        rules: { 'keyword-case-ignored': 'off' },
      }),
    ).toBe(INIT);
    expect(await fix(NOTE, { rules: { 'state-truncated-text': 'off' } })).toBe(
      NOTE,
    );
    // A suppressed line.
    const suppressed = NOTE.replace(
      '  note left',
      '  %% mermaid-lint-disable-next-line state-truncated-text: meant\n  note left',
    );
    expect(await fix(suppressed)).toBe(suppressed);
    expect((await lint(suppressed)).messages).toEqual([]);
  });

  it('puts the # into a quadrant colour on mermaid 12 only', async () => {
    const md =
      '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00\n```\n';
    // mermaid 13 draws the colour: the rule does not run, so no fix.
    expect(await fix(md, { strict: true })).toBe(md);
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'quadrantChart',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      expect(await fix(md, { strict: true, mermaid: 'project' })).toBe(
        md.replace('f00', '#f00'),
      );
      // A warning, reported (and fixed) only with `strict`.
      expect(await fix(md, { mermaid: 'project' })).toBe(md);
    } finally {
      cwd.mockRestore();
    }
  });

  it('fixes every bad line in one block (multiple arrows)', async () => {
    const md = '```mermaid\nflowchart LR\n  A -> B\n  C -> D\n```\n';
    expect(await fix(md)).toBe(
      '```mermaid\nflowchart LR\n  A --> B\n  C --> D\n```\n',
    );
  });

  it('leaves a valid block untouched', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    expect(await fix(md)).toBe(md);
  });

  it('does not change an unfixable parse error', async () => {
    const md = '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    expect(await fix(md)).toBe(md);
  });

  it('only fixes Mermaid blocks, leaving surrounding Markdown intact', async () => {
    const md =
      '# Title\n\nSome prose with an -> arrow that must not change.\n\n' +
      '```mermaid\nflowchart LR\n  A -> B\n```\n\n```js\nconst x = 1\n```\n';
    expect(await fix(md)).toBe(
      '# Title\n\nSome prose with an -> arrow that must not change.\n\n' +
        '```mermaid\nflowchart LR\n  A --> B\n```\n\n```js\nconst x = 1\n```\n',
    );
  });

  it('does not autofix semantic findings (meaning-preserving only)', async () => {
    // A self-loop renders fine; --fix must never silently rewrite it.
    const md = '```mermaid\nflowchart LR\n  A --> A\n```\n';
    expect(await fix(md, { strict: true })).toBe(md);
  });

  it('is idempotent — re-fixing already-fixed content is a no-op', async () => {
    const md = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const once = await fix(md);
    expect(await fix(once)).toBe(once);
  });

  it('leaves a list-indented fence unchanged (documented no-op)', async () => {
    // textlint's markdown plugin de-indents `node.value`, so the body isn't a
    // literal substring of the indented source and the swap safely no-ops. (The
    // markdownlint adapter, which extracts via core, *does* fix indented fences.)
    const md =
      '- item\n\n    ```mermaid\n    flowchart LR\n      A -> B\n    ```\n';
    expect(await fix(md)).toBe(md);
  });
});

describe('@mermaid-lint/textlint — fmt option (report-only)', () => {
  const FORMATTED = '```mermaid\nflowchart LR\n    A --> B\n```\n';
  const UNFORMATTED = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  // A stray `end` unbalances the blocks, so `fmt` declines the diagram.
  const DECLINED = '```mermaid\nflowchart LR\n  A --> B\n  end\n```\n';
  // `%% mermaid-lint-fmt: off` (#279) keeps `fmt` away from the diagram.
  const DISABLED =
    '```mermaid\nflowchart LR\n  %% mermaid-lint-fmt: off\n  A --> B\n```\n';
  const NOT_FORMATTED = /not formatted.*mermaid-lint fmt/;

  async function fmtMessages(text: string, fmt: unknown = true) {
    const { messages } = await lint(text, { fmt });
    return messages.filter((m) => NOT_FORMATTED.test(m.message));
  }

  it('is off by default', async () => {
    const { messages } = await lint(UNFORMATTED);
    expect(messages).toHaveLength(0);
  });

  it('reports nothing for a formatted block', async () => {
    expect(await fmtMessages(FORMATTED)).toHaveLength(0);
  });

  it('reports an unformatted block once, at its opening fence, with no fix', async () => {
    const msgs = await fmtMessages(`# Title\n\n${FORMATTED}\n${UNFORMATTED}`);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].loc.start.line).toBe(8);
    expect(msgs[0].fix).toBeUndefined();
  });

  it('reports nothing for a block fmt declines', async () => {
    expect(await fmtMessages(DECLINED)).toHaveLength(0);
  });

  it('reports nothing for a block that turns formatting off', async () => {
    expect(await fmtMessages(DISABLED)).toHaveLength(0);
  });

  it('honors indent', async () => {
    expect(await fmtMessages(UNFORMATTED, { indent: 2 })).toHaveLength(0);
    expect(await fmtMessages(FORMATTED, { indent: 'tab' })).toHaveLength(1);
  });

  it('rejects an invalid indent', async () => {
    await expect(fmtMessages(FORMATTED, { indent: 'two' })).rejects.toThrow(
      /indent must be a number of spaces from 1 to 8/,
    );
  });

  it('textlint --fix never formats', async () => {
    expect(await fix(UNFORMATTED, { fmt: true })).toBe(UNFORMATTED);
  });
});

describe('@mermaid-lint/textlint — mermaid option', () => {
  const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  async function messagesWith(mermaid: unknown) {
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'NEVER',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      return (await lint(md, { mermaid })).messages;
    } finally {
      cwd.mockRestore();
    }
  }

  it('validates with the project mermaid when set to "project"', async () => {
    expect((await messagesWith('project')).length).toBeGreaterThan(0);
  });
  it('stays on the bundled mermaid when unset or "bundled"', async () => {
    expect(await messagesWith(undefined)).toHaveLength(0);
    expect(await messagesWith('bundled')).toHaveLength(0);
  });
  it('rejects an invalid value rather than falling back to bundled', async () => {
    await expect(messagesWith('Project')).rejects.toThrow(
      '@mermaid-lint/textlint: mermaid must be "bundled" or "project", got: "Project"',
    );
  });
});

describe('a fence left open above a mermaid fence', () => {
  it('is reported at that fence', async () => {
    const md =
      '# Doc\n\n```text\nsome output\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('is not closed before');
    expect(messages[0].loc.start.line).toBe(3);
  });

  it('is reported when the fence never closes at all', async () => {
    const md = '````text\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('is not closed before');
  });

  it('is not reported for a fence that quotes the diagram properly', async () => {
    const md = '````text\n```mermaid\nflowchart LR\n  a --> a\n```\n````\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(0);
  });

  it('is not reported where textlint sees no code block', async () => {
    const md =
      '<!--\n```text\n-->\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const { messages } = await lint(md);
    expect(messages).toHaveLength(0);
  });

  it('offers no fix for it', async () => {
    const md = '```text\n\n```mermaid\nflowchart LR\n  A -> B\n```\n';
    expect(await fix(md)).toBe(md);
  });
});

describe('@mermaid-lint/textlint — render option', () => {
  const GANTT =
    '# Plan\n\n```mermaid\ngantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n```\n';

  it('is off by default: a gantt task with no start passes', async () => {
    expect((await lint(GANTT)).messages).toHaveLength(0);
  });
  it('reports what a render finds when set', async () => {
    const { messages } = await lint(GANTT, { render: true });
    expect(messages).toHaveLength(1);
    expect(messages[0].loc.start.line).toBe(7);
    expect(messages[0].message).toContain('has no start');
  });
  it('rejects a value that is not a boolean', async () => {
    await expect(lint(GANTT, { render: 'yes' })).rejects.toThrow(
      '@mermaid-lint/textlint: render must be true or false, got: "yes"',
    );
  });
});
