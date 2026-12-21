import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import markdown from '@eslint/markdown';
import {
  FIXABLE_RULE_IDS,
  explainRule,
  fixText,
  resolveRules,
} from '@mermaid-lint/core';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeRealMermaidProject } from '../../core/test/helpers/mermaid-project.js';
import plugin from '../index.js';

// What the plugin does with the corrected line and the range core puts on a
// diagnostic: an ESLint fix where `mermaid-lint --fix` would write the line,
// an ESLint suggestion where it would not, and a report that ends where
// mermaid says the offending text ends. `--fix` is held to core's `fixText`,
// which is what the CLI's `--fix` writes.

let cwd: string;

beforeAll(async () => {
  cwd = await makeRealMermaidProject();
  await plugin.preload();
}, 60_000);

const languageConfig: Linter.Config[] = [
  { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
  ...plugin.configs.recommended,
];

const processorConfig: Linter.Config[] = [
  { files: ['**/*.md'], plugins: { markdown }, processor: 'markdown/markdown' },
  ...plugin.configs.recommended.map((c) =>
    c.name?.endsWith('/rules')
      ? { ...c, files: ['**/*.mmd', '**/*.mermaid'] }
      : c,
  ),
];

async function run(
  text: string,
  fileName: string,
  options: { fix?: boolean; config?: Linter.Config[] } = {},
): Promise<ESLint.LintResult> {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: options.config ?? languageConfig,
    fix: options.fix ?? false,
  });
  const [result] = await eslint.lintText(text, {
    filePath: join(cwd, fileName),
  });
  return result;
}

/** The syntax rule's messages, alone: a broken diagram can have warnings too. */
const syntaxOf = (result: ESLint.LintResult) =>
  result.messages.filter((m) => m.ruleId === 'mermaid-lint/syntax');

describe('report ranges', () => {
  it("ends a syntax error where mermaid's range ends", async () => {
    const messages = syntaxOf(await run('flowchart lr\n  A --> B\n', 'a.mmd'));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: 'mermaid-lint/syntax',
      line: 1,
      column: 11,
      endLine: 1,
      endColumn: 13,
    });
  });

  it('maps the range to the lines of a Markdown file', async () => {
    const md =
      '# T\n\n- item\n\n  ```mermaid\n  flowchart lr\n    A --> B\n  ```\n';
    const messages = syntaxOf(await run(md, 'a.md'));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      line: 6,
      column: 13,
      endLine: 6,
      endColumn: 15,
    });
  });

  it('keeps the range under a comment the processor injects', async () => {
    const md =
      '<!-- eslint-disable no-undef -->\n\n```mermaid\nflowchart lr\n  A --> B\n```\n';
    const messages = syntaxOf(
      await run(md, 'a.md', { config: processorConfig }),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      line: 4,
      column: 11,
      endLine: 4,
      endColumn: 13,
    });
  });

  it('reports a finding with no range at its start alone', async () => {
    const { messages } = await run('flowchart TD\n  A --> A\n', 'a.mmd');
    const loop = messages.find((m) => m.ruleId === 'mermaid-lint/no-self-loop');
    expect(loop).toMatchObject({ line: 2, column: 1 });
    // ESLint fills in no end of its own for a start-only report.
    expect(loop?.endLine).toBeUndefined();
  });
});

describe('--fix', () => {
  const ARROW = 'flowchart LR\n  A->B\n  B->C\n';

  it('writes what mermaid-lint --fix writes, in a .mmd file', async () => {
    const fixed = fixText(ARROW, { path: 'a.mmd' });
    expect(fixed).not.toBe(ARROW);
    const result = await run(ARROW, 'a.mmd', { fix: true });
    expect(result.output).toBe(fixed);
    expect(result.messages).toEqual([]);
  });

  it('offers the fix on the syntax error without --fix', async () => {
    const { messages, output } = await run(ARROW, 'a.mmd');
    expect(output).toBeUndefined();
    expect(messages).toHaveLength(1);
    expect(messages[0].ruleId).toBe('mermaid-lint/syntax');
    // One fix for the diagram: mermaid reports its first error alone, and
    // the fix on it writes both lines.
    expect(messages[0].fix).toEqual({
      range: [13, 26],
      text: '  A-->B\n  B-->C',
    });
    expect(messages[0].suggestions).toBeUndefined();
  });

  // mermaid reports one syntax error per diagram. A fix for that line alone
  // would take one ESLint pass per line, and ESLint stops after ten.
  it('fixes every line of a diagram in one run, past ten of them', async () => {
    const edges = Array.from({ length: 14 }, (_, i) => `  A${i}->B${i}`);
    const src = `flowchart LR\n${edges.join('\n')}\n`;
    const fixed = fixText(src, { path: 'a.mmd' });
    expect(fixed.match(/-->/g)).toHaveLength(14);
    const result = await run(src, 'a.mmd', { fix: true });
    expect(result.output).toBe(fixed);
    expect(result.messages).toEqual([]);
  });

  it("writes one diagram's fixes on its own error, in both modes", async () => {
    const md =
      '# T\n\n```mermaid\nflowchart LR\n  A->B\n  B->C\n```\n\n- item\n\n  ```mermaid\n  flowchart TD\n    C->D\n    D->E\n  ```\n';
    const fixed = fixText(md, { path: 'a.md' });
    expect(fixed.match(/-->/g)).toHaveLength(4);
    // Without --fix: one error per diagram, each with its own diagram's
    // lines and no other's.
    const fixes = syntaxOf(await run(md, 'a.md')).map((m) => m.fix?.text);
    expect(fixes).toEqual(['  A-->B\n  B-->C', '    C-->D\n    D-->E']);
    expect((await run(md, 'a.md', { fix: true })).output).toBe(fixed);
    expect(
      (await run(md, 'a.md', { fix: true, config: processorConfig })).output,
    ).toBe(fixed);
  });

  it('keeps the indentation of a fence in a list item', async () => {
    const md =
      '- item\n\n  ```mermaid\n  flowchart LR\n    A->B\n  ```\n\ntext\n';
    const fixed = fixText(md, { path: 'a.md' });
    expect(fixed).toContain('    A-->B\n');
    expect((await run(md, 'a.md', { fix: true })).output).toBe(fixed);
  });

  it('keeps CRLF line endings', async () => {
    const crlf = ARROW.replaceAll('\n', '\r\n');
    expect((await run(crlf, 'a.mmd', { fix: true })).output).toBe(
      'flowchart LR\r\n  A-->B\r\n  B-->C\r\n',
    );
  });

  it("fixes a fence the processor hands over, as the language mode's fix", async () => {
    const md = '# T\n\n```mermaid\nflowchart LR\n  A->B\n```\n';
    const fixed = fixText(md, { path: 'a.md' });
    expect((await run(md, 'a.md', { fix: true })).output).toBe(fixed);
    expect(
      (await run(md, 'a.md', { fix: true, config: processorConfig })).output,
    ).toBe(fixed);
  });

  it('fixes under a comment the processor injects', async () => {
    const md =
      '<!-- eslint-disable no-undef -->\n\n```mermaid\nflowchart LR\n  A->B\n```\n';
    expect(
      (await run(md, 'a.md', { fix: true, config: processorConfig })).output,
    ).toBe(md.replace('A->B', 'A-->B'));
  });

  it('does not fix with the syntax rule off', async () => {
    const result = await run(ARROW, 'a.mmd', {
      fix: true,
      config: [
        ...plugin.configs.recommended,
        { rules: { 'mermaid-lint/syntax': 'off' } },
      ],
    });
    expect(result.output).toBeUndefined();
  });
});

describe('suggestions', () => {
  it('offers a corrected line --fix would not write, and leaves the file', async () => {
    const src = 'flowchart lr\n  A --> B\n';
    // Core's fixer leaves it alone: it is one reading of what was meant.
    expect(fixText(src, { path: 'a.mmd' })).toBe(src);
    const result = await run(src, 'a.mmd', { fix: true });
    expect(result.output).toBeUndefined();
    const messages = syntaxOf(result);
    expect(messages).toHaveLength(1);
    expect(messages[0].fix).toBeUndefined();
    expect(messages[0].suggestions).toEqual([
      {
        desc: 'Replace the line with `flowchart LR`',
        fix: { range: [0, 12], text: 'flowchart LR' },
      },
    ]);
  });
});

describe("a rule's own fix", () => {
  for (const id of FIXABLE_RULE_IDS) {
    it(`${id}: --fix writes core's fix for its example`, async () => {
      const src = `${explainRule(id).examples.incorrect}\n`;
      const only = (severity: 'error' | 'off'): Linter.Config[] => [
        ...plugin.configs.recommended,
        {
          rules: Object.fromEntries(
            Object.keys(plugin.rules).map((name) => [
              `mermaid-lint/${name}`,
              name === id ? severity : 'off',
            ]),
          ),
        },
      ];
      const fixed = fixText(src, {
        path: 'a.mmd',
        rules: resolveRules({ rules: { [id]: 'error' } }),
      });
      expect(fixed).not.toBe(src);
      const on = await run(src, 'a.mmd', { fix: true, config: only('error') });
      expect(on.output).toBe(fixed);
      expect(on.messages).toEqual([]);
      // The fix belongs to the rule: off, nothing is written.
      const off = await run(src, 'a.mmd', { fix: true, config: only('off') });
      expect(off.output).toBeUndefined();
    });
  }

  it('holds the fix back where a directive suppresses the finding', async () => {
    const src =
      'gantt\n    dateFormat YYYY-MM-DD\n    %% mermaid-lint-disable-next-line gantt-ignored-exclude: on purpose\n    excludes weekend\n    section Build\n    Write copy :copy, 2026-03-05, 5d\n';
    expect((await run(src, 'a.mmd', { fix: true })).output).toBeUndefined();
  });
});

describe("the README's rule examples", () => {
  const readme = readFileSync(
    join(import.meta.dirname, '../README.md'),
    'utf8',
  );
  // Each object of a config example that sets one of this plugin's rules.
  const objects = [...readme.matchAll(/```js\n([\s\S]*?)```/g)]
    .flatMap((block) => block[1].split(/\n {2}(?=\{)/))
    .filter((object) => /rules:[\s\S]*"mermaid-lint\//.test(object));

  // An object with no `files` applies to every file, and the recommended
  // config defines the plugin for diagram and Markdown files alone.
  it('name the files they apply to', () => {
    expect(objects.length).toBeGreaterThanOrEqual(2);
    for (const object of objects) {
      expect(object, object).toMatch(/files: \[/);
    }
  });

  it('leave a JavaScript file lintable, where one with no files does not', async () => {
    const rules = {
      'mermaid-lint/mermaid-warnings': [
        'warn',
        { ignore: ['STYLE_UNKNOWN_NODE'] },
      ],
    } as const;
    const withFiles = await run('const a = 1;\n', 'a.js', {
      config: [
        ...plugin.configs.recommended,
        { files: ['**/*.mmd', '**/*.mermaid', '**/*.md'], rules },
      ],
    });
    expect(withFiles.messages).toEqual([]);
    await expect(
      run('const a = 1;\n', 'a.js', {
        config: [...plugin.configs.recommended, { rules }],
      }),
    ).rejects.toThrow(/Could not find plugin "mermaid-lint"/);
  });
});

describe('mermaid-warnings: ignore', () => {
  const SRC =
    'flowchart LR\n  A --> B\n  style pay fill:#f96\n  style A fill:#f96,nonsense\n';

  const withIgnore = (ignore: unknown): Linter.Config[] => [
    ...plugin.configs.recommended,
    {
      rules: {
        'mermaid-lint/mermaid-warnings': ['warn', { ignore }] as never,
      },
    },
  ];

  const codes = (messages: Linter.LintMessage[]) =>
    messages
      .filter((m) => m.ruleId === 'mermaid-lint/mermaid-warnings')
      .map((m) => m.message.split(':')[0])
      .sort();

  it('reports every code without the option', async () => {
    const { messages } = await run(SRC, 'a.mmd');
    expect(codes(messages)).toContain('STYLE_UNKNOWN_NODE');
    expect(codes(messages).length).toBeGreaterThan(1);
  });

  it('leaves out the codes it names, and only those', async () => {
    const all = codes((await run(SRC, 'a.mmd')).messages);
    const { messages } = await run(SRC, 'a.mmd', {
      config: withIgnore(['STYLE_UNKNOWN_NODE']),
    });
    expect(codes(messages)).toEqual(
      all.filter((c) => c !== 'STYLE_UNKNOWN_NODE'),
    );
  });

  it('rejects a code not written as mermaid writes it, and an unknown key', async () => {
    await expect(
      run(SRC, 'a.mmd', { config: withIgnore(['mermaid/STYLE_UNKNOWN_NODE']) }),
    ).rejects.toThrow(/mermaid-warnings/);
    await expect(
      run(SRC, 'a.mmd', {
        config: [
          ...plugin.configs.recommended,
          {
            rules: {
              'mermaid-lint/mermaid-warnings': ['warn', { skip: [] }] as never,
            },
          },
        ],
      }),
    ).rejects.toThrow(/mermaid-warnings/);
  });
});
