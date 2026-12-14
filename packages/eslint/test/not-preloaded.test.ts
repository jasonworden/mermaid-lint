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
      texts: string[],
      configs: Linter.Config[],
    ): Promise<Linter.LintMessage[][]> {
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
      const out: Linter.LintMessage[][] = [];
      // In sequence, so each file is its own lint run after the last.
      for (const [i, text] of texts.entries()) {
        const [result] = await eslint.lintText(text, {
          filePath: join(cwd, `doc${i}.md`),
        });
        out.push(result.messages);
      }
      return out;
    }

    const once = (ruleId: string) => [
      expect.objectContaining({
        ruleId,
        severity: 2,
        line: 1,
        column: 1,
        message: NOT_READY,
      }),
    ];

    it.each([
      ['recommended', plugin.configs.recommended],
      ['all', plugin.configs.all],
    ])(
      'reports it once under configs.%s, whatever the fence directives say',
      async (_, configs) => {
        const [messages] = await lintMarkdown([FENCE], configs);
        expect(messages).toEqual(
          once(expect.stringMatching(/^mermaid-lint\//)),
        );
      },
    );

    it('reports it from a single enabled semantic rule', async () => {
      const [messages] = await lintMarkdown(
        [FENCE],
        [
          ...plugin.configs.all,
          {
            rules: Object.fromEntries(
              Object.keys(plugin.rules).map((id) => [
                `mermaid-lint/${id}`,
                id === 'no-self-loop' ? 'error' : 'off',
              ]),
            ),
          },
        ],
      );
      expect(messages).toEqual(once('mermaid-lint/no-self-loop'));
    });

    it('reports nothing with every mermaid rule off', async () => {
      const [messages] = await lintMarkdown(
        [FENCE],
        [
          ...plugin.configs.all,
          {
            rules: Object.fromEntries(
              Object.keys(plugin.rules).map((id) => [
                `mermaid-lint/${id}`,
                'off',
              ]),
            ),
          },
        ],
      );
      expect(messages).toEqual([]);
    });

    it('reports it for each file, with a fence or without', async () => {
      const results = await lintMarkdown(
        [FENCE, '# Doc\n\nText.\n'],
        plugin.configs.recommended,
      );
      expect(results).toEqual([
        once(expect.stringMatching(/^mermaid-lint\//)),
        once(expect.stringMatching(/^mermaid-lint\//)),
      ]);
    });
  });

  it('never lints without mermaid', () => {
    expect(() =>
      diagnosticsFor({}, 'a.mmd', 'flowchart TD\n', 'diagram', undefined),
    ).toThrow(NOT_READY);
  });
});
