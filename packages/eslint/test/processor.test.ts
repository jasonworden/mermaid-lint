import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import markdown from '@eslint/markdown';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import plugin from '../index.js';

// `@eslint/markdown`'s processor hands each fenced block to ESLint as a
// virtual file (`doc.md/0_0.mermaid`), which reaches this plugin's language.
// What that language receives, observed with @eslint/markdown 9.0.0:
//
// - A plain HTML comment (`<!-- note -->`) is not passed on: the text is the
//   fence's body alone.
// - An HTML comment that starts with `eslint` or `global` directly above a
//   fence (`<!-- eslint-disable mermaid-lint/syntax -->`) is passed on as a
//   `/* ... */` line before the body, one per comment, a multi-line comment
//   over as many lines.
// - ESLint's directive is not what silenced such a fence: this language reads
//   no directives, so `/* eslint-disable mermaid-lint/syntax */` at the top of
//   a real `.mmd` file is reported like any other line. What silenced it was
//   mermaid failing on the injected line ("No diagram type detected"), at
//   line 1 of the virtual file, and the processor dropping every message on
//   an injected line. A broken fence passed, whichever rule the comment named.
//
// Blanking those lines was not enough: core puts a finding with no line of
// its own (an undetected type, an empty fence) on line 1, which was still an
// injected line, so it was dropped too. So the plugin strips the injected
// lines from a processor's virtual file before core sees the text, and moves
// every position down past them (`src/injected.ts`, `src/lint.ts`): the error
// the fence has IS reported, at its own place. Before `preload()`, the fatal
// error goes on the first line below them too (`src/language.ts`).

let cwd: string;

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  // No mermaid of its own: `preload()` loads the copy core bundles.
  cwd = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
  await plugin.preload();
}, 60_000);

const processorConfig: Linter.Config[] = [
  { files: ['**/*.md'], plugins: { markdown }, processor: 'markdown/markdown' },
  ...plugin.configs.recommended,
];

/** Task 4's setup: `@eslint/markdown`'s language for `.md`. */
const languageConfig: Linter.Config[] = [
  { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
  ...plugin.configs.recommended,
];

async function lint(
  text: string,
  overrideConfig = processorConfig,
  name = 'doc.md',
): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(text, { filePath: join(cwd, name) });
  return result.messages;
}

const pick = (ms: Linter.LintMessage[]) =>
  ms.map(({ ruleId, line, column, message }) => ({
    ruleId,
    line,
    column,
    message,
  }));

const BROKEN = 'flowchart TD\n  A[open --> B\n';
const VALID = 'flowchart TD\n  A --> B\n';
const UNCLOSED_LABEL =
  'Unclosed node label: the `[` has no closing `]`. Add `]` to close it.';

/** One `mermaid-lint/syntax` message at `line`, `column`. */
const syntaxAt = (line: number, column: number, message = UNCLOSED_LABEL) => [
  { ruleId: 'mermaid-lint/syntax', line, column, message },
];

describe("Markdown through @eslint/markdown's processor", () => {
  it.each([
    ['a backtick fence', `# Doc\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`],
    ['a tilde fence', `# Doc\n\n~~~mermaid\n${BROKEN}~~~\n`],
    [
      'a list-item fence',
      '- item\n\n  ```mermaid\n  flowchart TD\n    A[open --> B\n  ```\n',
    ],
  ])('reports %s where the language mode does', async (_, text) => {
    const messages = pick(await lint(text));
    expect(messages).toHaveLength(1);
    expect(messages).toEqual(pick(await lint(text, languageConfig)));
  });

  // The language mode reports nothing for these two: core's extractor, like
  // the CLI, reads neither. The processor extracts them itself, so they are
  // linted here, at their place in the file.
  it('reports a fence tagged mmd, which the language mode skips', async () => {
    const text = `# Doc\n\n\`\`\`mmd\n${BROKEN}\`\`\`\n`;
    expect(pick(await lint(text))).toEqual(syntaxAt(5, 4));
  });

  it('reports a blockquoted fence, which the language mode skips', async () => {
    const text =
      '# Doc\n\n> ```mermaid\n> flowchart TD\n>   A[open --> B\n> ```\n';
    // Column 6 is the `[`, after the `> ` the processor strips.
    expect(pick(await lint(text))).toEqual(syntaxAt(5, 6));
  });

  describe('HTML comments above a fence', () => {
    it('passes a valid fence under a plain comment', async () => {
      expect(
        await lint(`<!-- note -->\n\`\`\`mermaid\n${VALID}\`\`\`\n`),
      ).toEqual([]);
    });

    it('reports a broken fence under a plain comment at its line', async () => {
      const text = `# Doc\n\n<!-- note -->\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
      expect(pick(await lint(text))).toEqual(syntaxAt(6, 4));
    });

    it('passes a valid fence under an eslint comment', async () => {
      const text = `<!-- eslint-disable mermaid-lint/syntax -->\n\`\`\`mermaid\n${VALID}\`\`\`\n`;
      expect(await lint(text)).toEqual([]);
    });

    it.each([
      [
        'eslint-disable naming the rule',
        '<!-- eslint-disable mermaid-lint/syntax -->\n',
      ],
      [
        'eslint-disable naming another rule',
        '<!-- eslint-disable mermaid-lint/no-self-loop -->\n',
      ],
      [
        'an eslint comment over two lines',
        '<!-- eslint-disable\n  mermaid-lint/syntax -->\n',
      ],
      [
        'two comments',
        '<!-- eslint-disable mermaid-lint/syntax -->\n<!-- global foo -->\n',
      ],
    ])(
      'reports a broken fence under %s: the directive does not silence it',
      async (_, comments) => {
        const text = `${comments}\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
        // The bad token is two lines below the fence's opening line.
        const line = comments.split('\n').length + 2;
        expect(pick(await lint(text))).toEqual(syntaxAt(line, 4));
      },
    );

    it('reports a broken fence under an eslint comment in a CRLF file', async () => {
      const text =
        `<!-- eslint-disable\n  mermaid-lint/syntax -->\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`.replaceAll(
          '\n',
          '\r\n',
        );
      expect(pick(await lint(text))).toEqual(syntaxAt(5, 4));
    });

    it('runs the semantic rules on a fence under an eslint comment', async () => {
      const text =
        '<!-- eslint-disable mermaid-lint/syntax -->\n```mermaid\nflowchart TD\n  A --> A\n```\n';
      expect((await lint(text)).map((m) => [m.ruleId, m.line])).toEqual([
        ['mermaid-lint/no-self-loop', 4],
      ]);
    });

    it('reports nothing for a broken fence under eslint-skip', async () => {
      const text = `<!-- eslint-skip -->\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
      expect(await lint(text)).toEqual([]);
    });
  });

  // The processor drops every message on an injected line, so each finding
  // has to land on a line of the fence. One with no line of its own (an
  // undetected type, an empty or blank-only fence) is core's line 1, which
  // the plugin moves below the injected lines.
  describe('a fence under an injected comment reports what it reports without one', () => {
    const COMMENTS = [
      ['eslint-disable no-undef', '<!-- eslint-disable no-undef -->\n'],
      ['global foo', '<!-- global foo -->\n'],
      [
        'two comments in a row',
        '<!-- eslint-disable no-undef -->\n<!-- global foo -->\n',
      ],
      ['a comment over two lines', '<!-- eslint-disable\n  no-undef -->\n'],
    ];
    const BODIES = [
      ['an undetected type', 'notadiagram\n  A --> B\n'],
      ['an empty fence', ''],
      ['a blank-only fence', '\n   \n'],
      ['a located error', BROKEN],
    ];
    const CASES = COMMENTS.flatMap(([comment, comments]) =>
      BODIES.map(([body, text]) => [body, comment, comments, text]),
    );

    it.each(CASES)('%s under %s', async (_, __, comments, body) => {
      for (const eol of ['\n', '\r\n']) {
        const plain = `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
        const commented = `# Doc\n\n${comments}\`\`\`mermaid\n${body}\`\`\`\n`;
        const shift = comments.split('\n').length - 1;
        const expected = pick(await lint(plain.replaceAll('\n', eol))).map(
          (m) => ({ ...m, line: m.line + shift }),
        );
        expect(expected).toHaveLength(1);
        expect(pick(await lint(commented.replaceAll('\n', eol)))).toEqual(
          expected,
        );
      }
    });

    it("reports an undetected type on the diagram's first line", async () => {
      const text =
        '<!-- eslint-disable no-undef -->\n```mermaid\nnotadiagram\n  A --> B\n```\n';
      expect(pick(await lint(text))).toEqual(
        syntaxAt(
          3,
          1,
          'No diagram type detected matching given configuration for text: notadiagram',
        ),
      );
    });

    it('keeps the line and column of a located error', async () => {
      const text = `# Doc\n\n<!-- global foo -->\n<!-- eslint-disable no-undef -->\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
      expect(pick(await lint(text))).toEqual(syntaxAt(7, 4));
    });
  });

  describe('what a fence body does not reach', () => {
    it("ignores a file's mermaid-lint-disable-file directive", async () => {
      // The processor hands over the body alone, so core never sees the
      // directive. The language mode honors it.
      const text = `<!-- mermaid-lint-disable-file mermaid: drawn later -->\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
      expect(pick(await lint(text))).toEqual(syntaxAt(5, 4));
      expect(await lint(text, languageConfig)).toEqual([]);
    });

    it('reports no document-level finding', async () => {
      // An unused file directive is a document-level finding: the language
      // mode reports it, and the processor mode never sees the directive.
      const text =
        '<!-- mermaid-lint-disable-file no-self-loop: drawn on purpose -->\n\n```mermaid\nflowchart TD\n  A --> B\n```\n';
      expect((await lint(text, languageConfig)).map((m) => m.ruleId)).toEqual([
        'mermaid-lint/suppression-unused',
      ]);
      expect(await lint(text)).toEqual([]);
    });

    it('honors a %% directive inside the fence', async () => {
      const text =
        '# Doc\n\n```mermaid\nflowchart TD\n  %% mermaid-lint-disable-next-line no-self-loop: drawn on purpose\n  A --> A\n```\n';
      expect(await lint(text)).toEqual([]);
      expect(
        (await lint(text.replace(/ {2}%%.*\n/, ''))).map((m) => m.ruleId),
      ).toEqual(['mermaid-lint/no-self-loop']);
    });

    it('lints an unclosed fence as a body that runs to the end', async () => {
      const text = `# Doc\n\n\`\`\`mermaid\n${BROKEN}`;
      expect(pick(await lint(text))).toEqual(syntaxAt(5, 4));
    });

    it('reports an empty fence on its closing line', async () => {
      expect(pick(await lint('# Doc\n\n```mermaid\n```\n'))).toEqual(
        syntaxAt(4, 1, 'empty mermaid block'),
      );
    });

    it('does not count an eslint comment above the fence in a related line', async () => {
      const text =
        '# Doc\n\n<!-- eslint-disable-next-line foo -->\n```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n';
      const found = pick(await lint(text)).filter(
        (m) => m.ruleId === 'mermaid-lint/mermaid-warnings',
      );
      expect(found.map((m) => m.line)).toEqual([8]);
      expect(found[0].message).toContain('(line 2: First declared here:');
    });

    it("counts a related location's line in its message from the fence", async () => {
      // The finding is at its document line, but the "(line N: ...)" written
      // into its message is the virtual file's line: the fence's second
      // line, where the language mode writes the document's fifth.
      const text =
        '# Doc\n\n```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n';
      const warning = (ms: Linter.LintMessage[]) =>
        pick(ms).filter((m) => m.ruleId === 'mermaid-lint/mermaid-warnings');
      const message = (line: number) =>
        `VENN_DUPLICATE: A set or overlap is declared more than once: \`set A\` repeats an earlier one. Each copy is drawn, and the last size counts; declare each once. (line ${line}: First declared here: \`set A\`.)`;
      expect(warning(await lint(text))).toEqual([
        {
          ruleId: 'mermaid-lint/mermaid-warnings',
          line: 7,
          column: 3,
          message: message(2),
        },
      ]);
      expect(warning(await lint(text, languageConfig))).toEqual([
        {
          ruleId: 'mermaid-lint/mermaid-warnings',
          line: 7,
          column: 3,
          message: message(5),
        },
      ]);
    });

    it("reports an undetected type on the diagram's first line", async () => {
      // The CLI and the language mode report it on the fence's opening line.
      const text = '# Doc\n\n```mermaid\nnotadiagram\n  A --> B\n```\n';
      expect(pick(await lint(text))).toEqual(
        syntaxAt(
          4,
          1,
          'No diagram type detected matching given configuration for text: notadiagram',
        ),
      );
    });
  });

  describe('what the processor mode does not do', () => {
    const PROSE = `# Doc\n\nA [link]() here.\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;

    it('lints only code blocks: a prose problem is not reported', async () => {
      const proseRule: Linter.Config = {
        files: ['**/*.md'],
        rules: { 'markdown/no-empty-links': 'error' },
      };
      // The language mode reports the prose problem and the fence.
      expect(
        (await lint(PROSE, [...languageConfig, proseRule])).map(
          (m) => m.ruleId,
        ),
      ).toEqual(['markdown/no-empty-links', 'mermaid-lint/syntax']);
      // The processor mode lints the fence alone...
      expect(pick(await lint(PROSE))).toEqual(syntaxAt(7, 4));
      // ...and cannot run a prose rule at all: the .md file has no language.
      await expect(
        lint(PROSE, [...processorConfig, proseRule]),
      ).rejects.toThrow('do not support the language "js/js"');
    });

    it.each([
      ['naming only the other kind', ['tilde']],
      ['set to a value the language mode rejects', 'bogus'],
    ])('has no fences setting: one %s changes nothing', async (_, fences) => {
      const config = [
        ...processorConfig,
        { settings: { 'mermaid-lint': { fences } } },
      ];
      expect(pick(await lint(PROSE, config))).toEqual(syntaxAt(7, 4));
    });
  });

  describe("outside a processor's virtual file", () => {
    it('keeps a leading block comment in a real .mmd file', async () => {
      const messages = await lint(
        `/* eslint-disable mermaid-lint/syntax */\n${VALID}`,
        plugin.configs.recommended,
        'a.mmd',
      );
      expect(pick(messages)).toEqual(
        syntaxAt(
          1,
          1,
          'No diagram type detected matching given configuration for text: /* eslint-disable mermaid-lint/syntax */',
        ),
      );
    });
  });

  describe('a fence body that starts with a block comment of its own', () => {
    // The processor injects only `eslint*` and `global` comments, each on
    // lines of its own; anything else is the author's text, and mermaid's.
    it.each([
      ['a comment the processor never injects', '/* note */\n'],
      ['an unterminated comment', '/* eslint\n'],
      ['a comment with text after it', '/* eslint */ flowchart TD\n'],
    ])('reports %s on its line', async (_, first) => {
      const text = `# Doc\n\n\`\`\`mermaid\n${first}${VALID}\`\`\`\n`;
      expect((await lint(text)).map((m) => [m.ruleId, m.line])).toEqual([
        ['mermaid-lint/syntax', 4],
      ]);
    });

    // A line the processor would inject, written by the author inside the
    // fence: the virtual file cannot tell the two apart, so it is stripped too.
    describe('a body whose own first line is /* eslint-disable */', () => {
      const comment = '/* eslint-disable */\n';

      it('passes a valid diagram below it, which the language mode fails', async () => {
        const text = `# Doc\n\n\`\`\`mermaid\n${comment}${VALID}\`\`\`\n`;
        expect(await lint(text)).toEqual([]);
        // mermaid itself rejects the comment; the CLI and the language mode
        // report that on the fence's opening line.
        expect(pick(await lint(text, languageConfig))).toEqual(
          syntaxAt(
            3,
            1,
            'No diagram type detected matching given configuration for text: /* eslint-disable */',
          ),
        );
      });

      it('reports a broken diagram below it at its line', async () => {
        const text = `# Doc\n\n\`\`\`mermaid\n${comment}${BROKEN}\`\`\`\n`;
        expect(pick(await lint(text))).toEqual(syntaxAt(6, 4));
      });
    });
  });
});
