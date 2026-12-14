import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import markdown from '@eslint/markdown';
import { ALL_RULE_IDS, RULE_DEFAULTS } from '@mermaid-lint/core';
import { ESLint } from 'eslint';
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

  it.each([
    [
      'a mermaid fence, whatever its directives say',
      '# Doc\n\n```mermaid\n%% mermaid-lint-disable-diagram mermaid: test\nflowchart TD\n  A --> B\n```\n',
    ],
    ['no mermaid fence', '# Doc\n\nText.\n'],
  ])(
    'reports a Markdown file with %s from every enabled rule',
    async (_, text) => {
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
          ...plugin.configs.recommended,
        ],
      });
      const [result] = await eslint.lintText(text, {
        filePath: join(cwd, 'doc.md'),
      });
      const enabled = [
        'syntax',
        ...ALL_RULE_IDS.filter((id) => RULE_DEFAULTS[id] !== 'off'),
      ];
      expect(
        result.messages
          .map(({ ruleId, line, column, message }) => ({
            ruleId,
            line,
            column,
            message,
          }))
          .sort((a, b) => String(a.ruleId).localeCompare(String(b.ruleId))),
      ).toEqual(
        enabled
          .map((id) => ({
            ruleId: `mermaid-lint/${id}`,
            line: 1,
            column: 1,
            message: NOT_READY,
          }))
          .sort((a, b) => a.ruleId.localeCompare(b.ruleId)),
      );
    },
  );

  it('never lints without mermaid', () => {
    expect(() =>
      diagnosticsFor({}, 'a.mmd', 'flowchart TD\n', 'diagram', undefined),
    ).toThrow(NOT_READY);
  });
});
