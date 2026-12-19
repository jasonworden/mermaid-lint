import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import markdown from '@eslint/markdown';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  type ResolvedRules,
  lintDocumentSync,
} from '@mermaid-lint/core';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import plugin from '../index.js';
import { getHandle } from '../src/state.js';

let cwd: string;

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  // No mermaid of its own: `preload()` loads the copy core bundles.
  cwd = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
  await plugin.preload();
}, 60_000);

/** `@eslint/markdown`'s language for `.md`, then the plugin's rules. */
function markdownConfig(
  language = 'markdown/gfm',
  extra: Linter.Config[] = [],
): Linter.Config[] {
  return [
    { files: ['**/*.md'], plugins: { markdown }, language },
    ...plugin.configs.recommended,
    ...extra,
  ];
}

async function lint(
  text: string,
  overrideConfig: Linter.Config[] = markdownConfig(),
  filePath = join(cwd, 'doc.md'),
): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(text, { filePath });
  return result.messages;
}

/** Core's own findings for `text`, every rule on, as the plugin asks. */
function core(text: string): Diagnostic[] {
  const handle = getHandle();
  if (!handle) throw new Error('not preloaded');
  const allOn = Object.fromEntries(
    ALL_RULE_IDS.map((id) => [id, 'error']),
  ) as ResolvedRules;
  const result = lintDocumentSync('doc.md', text, handle, {}, allOn);
  return [...result.blocks.flatMap((b) => b.diagnostics), ...result.document];
}

const pick = (ms: Linter.LintMessage[]) =>
  ms.map(({ ruleId, line, column, message }) => ({
    ruleId,
    line,
    column,
    message,
  }));

const BROKEN = 'flowchart TD\n  A[open --> B\n';
// The fence opens on line 3; the bad token is on line 5, column 4.
const DOC = `# Doc\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;

describe("Markdown through @eslint/markdown's language", () => {
  it('reports a broken fence at its line in the file', async () => {
    const messages = await lint(DOC);
    expect(pick(messages)).toEqual([
      {
        ruleId: 'mermaid-lint/syntax',
        line: 5,
        column: 4,
        message: core(DOC)[0].message,
      },
    ]);
  });

  it('reports inside an embedded diagram at its lines in the file', async () => {
    // The fence opens on line 3; the duplicate slice is on line 9.
    const text = [
      '# Doc',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> chart',
      '  mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
      '```',
      '',
    ].join('\n');
    const messages = await lint(text);
    expect(messages.map((m) => [m.ruleId, m.line])).toEqual([
      ['mermaid-lint/pie-duplicate-label', 9],
    ]);
    expect(messages[0].message).toBe(
      core(text).find((d) => d.ruleId === 'pie-duplicate-label')?.message,
    );
  });

  it('reports a broken fence in a .markdown file', async () => {
    const config: Linter.Config[] = [
      {
        files: ['**/*.markdown'],
        plugins: { markdown },
        language: 'markdown/gfm',
      },
      ...plugin.configs.recommended,
    ];
    expect(pick(await lint(DOC, config, join(cwd, 'doc.markdown')))).toEqual(
      pick(await lint(DOC)),
    );
    expect(await lint(DOC, config, join(cwd, 'doc.markdown'))).toHaveLength(1);
  });

  it('never calls mermaid for a file with no mermaid fence', async () => {
    const handle = getHandle();
    if (!handle) throw new Error('not preloaded');
    const spy = vi.spyOn(handle.mermaid, 'renderSync');
    try {
      expect(await lint('# Doc\n\n```js\nlet a;\n```\n')).toEqual([]);
      expect(spy).not.toHaveBeenCalled();
      // The spy sees the calls a fence does make.
      await lint(DOC);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('lints a file once, however many rules are on', async () => {
    const handle = getHandle();
    if (!handle) throw new Error('not preloaded');
    const spy = vi.spyOn(handle.mermaid, 'renderSync');
    try {
      await lint(DOC, [
        { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
        ...plugin.configs.all,
      ]);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("honors core's file directive, and reports an unused one", async () => {
    const directive =
      '<!-- mermaid-lint-disable-file mermaid: drawn later -->\n\n';
    expect(await lint(`${directive}${DOC}`)).toEqual([]);

    const unused = `${directive}# Doc\n\n\`\`\`mermaid\nflowchart TD\n  A --> B\n\`\`\`\n`;
    const expected = core(unused).find(
      (d) => d.ruleId === 'suppression-unused',
    );
    if (!expected) throw new Error('core reports no unused directive');
    // `suppression-unused` is one of core's rule ids, so it is its own rule.
    expect(pick(await lint(unused))).toEqual([
      {
        ruleId: 'mermaid-lint/suppression-unused',
        line: expected.line,
        column: expected.column,
        message: expected.message,
      },
    ]);
  });

  it("reports an unclosed fence with core's message", async () => {
    const text = `# Doc\n\n\`\`\`mermaid\n${BROKEN}`;
    const [expected] = core(text);
    expect(pick(await lint(text))).toEqual([
      {
        ruleId: 'mermaid-lint/syntax',
        line: expected.line,
        column: expected.column,
        message: expected.message,
      },
    ]);
  });

  it('lints list-item and tilde fences', async () => {
    const text = `- item\n\n  \`\`\`mermaid\n  flowchart TD\n    A[open --> B\n  \`\`\`\n\n~~~mermaid\n${BROKEN}~~~\n`;
    const messages = await lint(text);
    expect(messages.map((m) => m.line)).toEqual([5, 10]);
  });

  // Core's extractor reads neither a fence inside a blockquote nor one tagged
  // `mmd`, and the CLI skips both too, so the plugin reports nothing for them.
  it.each([
    [
      'a blockquoted fence',
      '> ```mermaid\n> flowchart TD\n>   A[open --> B\n> ```\n',
    ],
    ['an mmd fence', `\`\`\`mmd\n${BROKEN}\`\`\`\n`],
  ])('reports nothing for %s, as the CLI does', async (_, text) => {
    expect(core(text)).toEqual([]);
    expect(await lint(text)).toEqual([]);
  });

  it('lints only the fence kinds the settings name', async () => {
    const tilde = `~~~mermaid\n${BROKEN}~~~\n`;
    const backtickOnly = markdownConfig('markdown/gfm', [
      { settings: { 'mermaid-lint': { fences: ['backtick'] } } },
    ]);
    expect(await lint(tilde, backtickOnly)).toEqual([]);
    expect(await lint(DOC, backtickOnly)).toHaveLength(1);
    // Settings without `fences` keep core's default: both kinds.
    const noFences = markdownConfig('markdown/gfm', [
      { settings: { 'mermaid-lint': {} } },
    ]);
    expect(await lint(tilde, noFences)).toHaveLength(1);
  });

  it('throws on a fences setting core does not know', async () => {
    const bad = markdownConfig('markdown/gfm', [
      { settings: { 'mermaid-lint': { fences: ['nope'] } } },
    ]);
    await expect(lint(DOC, bad)).rejects.toThrow(
      'mermaid-lint config error: settings["mermaid-lint"].fences must be an array of "backtick" | "tilde"',
    );
  });

  it('throws on a fences setting that is not an array', async () => {
    const bad = markdownConfig('markdown/gfm', [
      { settings: { 'mermaid-lint': { fences: 'tilde' } } },
    ]);
    await expect(lint(DOC, bad)).rejects.toThrow(
      'mermaid-lint config error: settings["mermaid-lint"].fences',
    );
  });

  it('honors an eslint-disable comment above a fence', async () => {
    const text = `<!-- eslint-disable mermaid-lint/syntax -->\n\n${DOC}`;
    expect(await lint(text)).toEqual([]);
  });

  it("reports @eslint/markdown's own rules in the same run", async () => {
    const text = `# Doc\n\n### Skipped a level\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
    const messages = await lint(
      text,
      markdownConfig('markdown/gfm', [
        {
          files: ['**/*.md'],
          rules: { 'markdown/heading-increment': 'error' },
        },
      ]),
    );
    expect(messages.map((m) => m.ruleId).sort()).toEqual([
      'markdown/heading-increment',
      'mermaid-lint/syntax',
    ]);
  });

  it('lints the text it is given, never the file on disk', async () => {
    // `unsaved.md` does not exist in `cwd`.
    const messages = await lint(DOC, markdownConfig(), join(cwd, 'unsaved.md'));
    expect(pick(messages)).toEqual([
      expect.objectContaining({ ruleId: 'mermaid-lint/syntax', line: 5 }),
    ]);
  });

  it('works the same under markdown/commonmark', async () => {
    const commonmark = await lint(DOC, markdownConfig('markdown/commonmark'));
    expect(commonmark).toHaveLength(1);
    expect(pick(commonmark)).toEqual(pick(await lint(DOC)));
  });
});
