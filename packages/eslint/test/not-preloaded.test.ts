import { readFileSync } from 'node:fs';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import markdown from '@eslint/markdown';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin from '../index.js';
import { diagnosticsFor } from '../src/lint.js';

// This file never calls `preload()`, and vitest gives each test file its own
// module graph, so the plugin here has no mermaid.

const NOT_READY =
  'mermaid-lint is not ready: add `await mermaidLint.preload()` to your ESLint config before the exported array';

describe('without preload()', () => {
  it('fails every .mmd file with one fatal message', async () => {
    const cwd = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    const eslint = new ESLint({
      cwd,
      overrideConfigFile: true,
      overrideConfig: plugin.configs.recommended,
    });
    const [result] = await eslint.lintText('flowchart TD\n  A --> B\n', {
      filePath: join(cwd, 'a.mmd'),
    });
    expect(result.messages).toEqual([
      expect.objectContaining({
        fatal: true,
        severity: 2,
        line: 1,
        // ESLint prefixes every parse failure with this.
        message: `Parsing error: ${NOT_READY}`,
      }),
    ]);
  });

  describe('on a Markdown file', () => {
    const FENCE =
      '# Doc\n\n```mermaid\n%% mermaid-lint-disable-diagram mermaid: test\nflowchart TD\n  A --> B\n```\n';

    async function lintMarkdown(
      text: string,
      configs: Linter.Config[],
    ): Promise<Linter.LintMessage[]> {
      const cwd = await realpath(
        await mkdtemp(join(tmpdir(), 'mermaid-lint-')),
      );
      const eslint = new ESLint({
        cwd,
        overrideConfigFile: true,
        overrideConfig: [
          {
            files: ['**/*.md'],
            plugins: { markdown },
            language: 'markdown/gfm',
          },
          ...configs,
        ],
      });
      const [result] = await eslint.lintText(text, {
        filePath: join(cwd, 'doc.md'),
      });
      return result.messages;
    }

    const CONFIG_ERROR =
      'mermaid-lint config error: add `await mermaidLint.preload()` to your ESLint config before the exported array';

    /** Every mermaid rule off but `id`, at `severity`. */
    const only = (id: string, severity: 'warn' | 'error'): Linter.Config[] => [
      ...plugin.configs.all,
      {
        rules: Object.fromEntries(
          Object.keys(plugin.rules).map((rule) => [
            `mermaid-lint/${rule}`,
            rule === id ? severity : 'off',
          ]),
        ),
      },
    ];

    // A thrown error, not a message: a message would take the severity of
    // whichever rule ran first, so a warn-only config would exit 0.
    it.each([
      ['configs.recommended', plugin.configs.recommended],
      ['configs.all', plugin.configs.all],
      ['a single warn rule', only('no-self-loop', 'warn')],
      ['syntax alone as a warning', only('syntax', 'warn')],
    ])('fails the run under %s', async (_, configs) => {
      await expect(lintMarkdown(FENCE, configs)).rejects.toThrow(CONFIG_ERROR);
    });

    it('fails the run for a file with no fence', async () => {
      await expect(
        lintMarkdown('# Doc\n\nText.\n', plugin.configs.recommended),
      ).rejects.toThrow(CONFIG_ERROR);
    });

    it('does not throw with every mermaid rule off', async () => {
      const messages = await lintMarkdown(FENCE, [
        ...plugin.configs.all,
        {
          rules: Object.fromEntries(
            Object.keys(plugin.rules).map((id) => [
              `mermaid-lint/${id}`,
              'off',
            ]),
          ),
        },
      ]);
      expect(messages).toEqual([]);
    });
  });

  // A fence's virtual file reaches the plugin's language, whose `parse`
  // fails it. Under an `<!-- eslint... -->` comment the processor injects
  // `/* ... */` lines first and drops any message on them, so the error has
  // to land below them.
  describe("on a fence through @eslint/markdown's processor", () => {
    const BROKEN = 'flowchart TD\n  A[open --> B\n';
    const VALID = 'flowchart TD\n  A --> B\n';

    it.each([
      ['a broken fence', '', BROKEN, 4],
      ['a valid fence', '', VALID, 4],
      [
        'a broken fence under an eslint comment',
        '<!-- eslint-disable no-undef -->\n',
        BROKEN,
        5,
      ],
      [
        'a valid fence under an eslint comment',
        '<!-- eslint-disable mermaid-lint/syntax -->\n',
        VALID,
        5,
      ],
      [
        'a valid fence under two comments',
        '<!-- eslint-disable\n  no-undef -->\n<!-- global foo -->\n',
        VALID,
        7,
      ],
    ])('fails %s', async (_, comments, body, line) => {
      const cwd = await realpath(
        await mkdtemp(join(tmpdir(), 'mermaid-lint-')),
      );
      const eslint = new ESLint({
        cwd,
        overrideConfigFile: true,
        overrideConfig: [
          {
            files: ['**/*.md'],
            plugins: { markdown },
            processor: 'markdown/markdown',
          },
          ...plugin.configs.recommended,
        ],
      });
      const text = `# Doc\n\n${comments}\`\`\`mermaid\n${body}\`\`\`\n`;
      const [result] = await eslint.lintText(text, {
        filePath: join(cwd, 'doc.md'),
      });
      expect(result.messages).toEqual([
        expect.objectContaining({
          fatal: true,
          severity: 2,
          line,
          message: `Parsing error: ${NOT_READY}`,
        }),
      ]);
    });
  });

  // Before `preload()` there is no mermaid to name, so the cache key is the
  // package's own version.
  it('versions the plugin as the package alone', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
    ) as { version: string };
    expect(plugin.meta.version).toBe(pkg.version);
  });

  it('never lints without mermaid', () => {
    expect(() =>
      diagnosticsFor({}, 'a.mmd', 'flowchart TD\n', 'diagram', undefined),
    ).toThrow(NOT_READY);
  });
});
