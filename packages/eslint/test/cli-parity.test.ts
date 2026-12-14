import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import markdown from '@eslint/markdown';
import { ALL_RULE_IDS } from '@mermaid-lint/core';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeMermaid13Project } from '../../core/test/helpers/mermaid-project.js';
import plugin from '../index.js';

// Needs `pnpm -r build`: this spawns the built CLI.
const CLI_BIN = resolve(import.meta.dirname, '../../cli/dist/cli.js');

const BROKEN = 'flowchart TD\n  A[open --> B\n';

const FENCES = [
  '# Fences',
  '',
  '```mermaid',
  BROKEN.trimEnd(),
  '```',
  '',
  '~~~mermaid',
  BROKEN.trimEnd(),
  '~~~',
  '',
  // Core's extractor reads neither of these two, and neither does the CLI.
  '```mmd',
  BROKEN.trimEnd(),
  '```',
  '',
  '> ```mermaid',
  '> flowchart TD',
  '>   A[open --> B',
  '> ```',
  '',
  '- item',
  '',
  '  ```mermaid',
  '  flowchart TD',
  '    A[open --> B',
  '  ```',
  '',
].join('\n');

const FILES: Record<string, string> = {
  'valid.mmd': 'flowchart TD\n  A --> B\n',
  'broken.mmd': BROKEN,
  'fences.md': FENCES,
  'semantic.md': '# Loop\n\n```mermaid\nflowchart TD\n  A --> A\n```\n',
  'directives.md': [
    '<!-- mermaid-lint-disable-file no-self-loop: drawn on purpose -->',
    '<!-- mermaid-lint-disable-file mermaid: nothing here is broken -->',
    '',
    '```mermaid',
    'flowchart TD',
    '  A --> A',
    '```',
    '',
  ].join('\n'),
  'unclosed.md': `# Open\n\n\`\`\`mermaid\n${BROKEN}`,
  'crlf.md': FENCES.replaceAll('\n', '\r\n'),
};

interface Finding {
  line: number;
  column: number;
  ruleId: string;
  message: string;
}

interface CliFinding {
  ruleId: string;
  line: number;
  column: number;
  message: string;
}

interface CliReport {
  files: {
    path: string;
    diagrams: {
      error?: { line: number; column: number; message: string };
      warnings: CliFinding[];
    }[];
    warnings: CliFinding[];
  }[];
}

const SEMANTIC = new Set<string>(ALL_RULE_IDS);

const sorted = (findings: Finding[]) =>
  [...findings].sort(
    (a, b) =>
      a.line - b.line ||
      a.column - b.column ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.message.localeCompare(b.message),
  );

/** The CLI's findings per file, named as the plugin names its rules. */
function cliFindings(cwd: string): Map<string, Finding[]> {
  const run = spawnSync(
    process.execPath,
    [CLI_BIN, '--format', 'json', ...Object.keys(FILES)],
    { cwd, encoding: 'utf8' },
  );
  expect(run.stderr).toBe('');
  const report = JSON.parse(run.stdout) as CliReport;
  const rule = (id: string) => (SEMANTIC.has(id) ? id : 'syntax');
  const finding = (w: CliFinding): Finding => ({
    line: w.line,
    column: w.column,
    ruleId: rule(w.ruleId),
    message: w.message,
  });
  return new Map(
    report.files.map((f) => [
      f.path,
      sorted([
        ...f.diagrams.flatMap((d) => [
          ...(d.error
            ? [
                {
                  line: d.error.line,
                  column: d.error.column,
                  ruleId: 'syntax',
                  message: d.error.message,
                },
              ]
            : []),
          ...d.warnings.map(finding),
        ]),
        ...f.warnings.map(finding),
      ]),
    ]),
  );
}

/** ESLint's findings per file with `configs.recommended`. */
async function eslintFindings(cwd: string): Promise<Map<string, Finding[]>> {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
      ...plugin.configs.recommended,
    ],
  });
  const results = await eslint.lintFiles(Object.keys(FILES));
  return new Map(
    results.map((r) => [
      r.filePath.slice(cwd.length + 1),
      sorted(
        r.messages.map((m) => ({
          line: m.line,
          column: m.column,
          ruleId: String(m.ruleId).replace(/^mermaid-lint\//, ''),
          message: m.message,
        })),
      ),
    ]),
  );
}

describe('the plugin and the CLI agree', () => {
  let cli: Map<string, Finding[]>;
  let eslint: Map<string, Finding[]>;

  beforeAll(async () => {
    const cwd = await makeMermaid13Project();
    await writeFile(
      join(cwd, '.mermaidlintrc.json'),
      JSON.stringify({ mermaid: 'project' }),
    );
    for (const [name, text] of Object.entries(FILES)) {
      await writeFile(join(cwd, name), text);
    }
    await plugin.preload({ cwd });
    cli = cliFindings(cwd);
    eslint = await eslintFindings(cwd);
  });

  it.each(Object.keys(FILES))('on %s', (name) => {
    expect(cli.has(name)).toBe(true);
    expect(eslint.get(name)).toEqual(cli.get(name));
  });

  it('on fixtures that report something', () => {
    // A guard against agreeing on nothing: every fixture but the valid one
    // has findings.
    for (const name of Object.keys(FILES)) {
      if (name === 'valid.mmd') continue;
      expect(cli.get(name)?.length, name).toBeGreaterThan(0);
    }
  });
});
