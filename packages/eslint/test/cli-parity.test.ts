import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import markdown from '@eslint/markdown';
import { ALL_RULE_IDS } from '@mermaid-lint/core';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeRealMermaidProject } from '../../core/test/helpers/mermaid-project.js';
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

// A host with an embedded diagram: an inner rule finding, an inner mermaid
// warning, and a folded block whose inner diagram neither checks.
const EMBEDDED = [
  'flowchart LR',
  '  A --> chart',
  '  mermaid chart {',
  '    pie',
  '      "x" : 1',
  '      "x" : 2',
  '  }',
  '  mermaid outer {',
  '    flowchart TB',
  '      style ghost fill:#cfc',
  '  }',
  '  mermaid folded {',
  '    pie',
  '      "y" : 1',
  '      "y" : 2',
  '  }',
  '  folded@{ view: collapsed }',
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
  'embedded.mmd': EMBEDDED,
  'embedded.md': `# Embedded\n\n\`\`\`mermaid\n${EMBEDDED}\`\`\`\n`,
  // mermaid warnings with related locations: paired for a repeated venn
  // set and union, all on the one finding for radar.
  'related.md': [
    '# Related',
    '',
    '```mermaid',
    'venn-beta',
    '  set A',
    '  set B',
    '  union A,B',
    '  union A,B',
    '  set A',
    '```',
    '',
    '```mermaid',
    'radar-beta',
    '  axis A, B, C',
    '  curve one{1, 2, 3}',
    '  max 2',
    '  min 2',
    '```',
    '',
  ].join('\n'),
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
  related?: { line: number; column: number; message: string }[];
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

interface CliRun {
  /** The exit status, under `--strict`: 1 for any finding, 0 for none. */
  status: number | null;
  findings: Finding[];
}

/**
 * The CLI's findings per file, named as the plugin names its rules, one run
 * per file so each file's exit status is its own.
 */
function cliRuns(
  cwd: string,
  files: Record<string, string> = FILES,
): Map<string, CliRun> {
  const rule = (id: string) =>
    SEMANTIC.has(id)
      ? id
      : id.startsWith('mermaid/')
        ? 'mermaid-warnings'
        : 'syntax';
  // The plugin's `mermaid-warnings` reports every mermaid code, the code
  // leading its message, and each related location after it.
  const finding = (w: CliFinding): Finding => ({
    line: w.line,
    column: w.column,
    ruleId: rule(w.ruleId),
    message:
      (w.ruleId.startsWith('mermaid/')
        ? `${w.ruleId.slice('mermaid/'.length)}: ${w.message}`
        : w.message) +
      (w.related ?? []).map((r) => ` (line ${r.line}: ${r.message})`).join(''),
  });
  const runs = new Map<string, CliRun>();
  for (const name of Object.keys(files)) {
    const run = spawnSync(
      process.execPath,
      [CLI_BIN, '--strict', '--format', 'json', name],
      { cwd, encoding: 'utf8' },
    );
    expect(run.stderr, name).toBe('');
    const report = JSON.parse(run.stdout) as CliReport;
    expect(report.files.map((f) => f.path)).toEqual([name]);
    const [f] = report.files;
    runs.set(name, {
      status: run.status,
      findings: sorted([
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
    });
  }
  return runs;
}

/** ESLint's findings per file with `configs.recommended`. */
async function eslintFindings(
  cwd: string,
  files: Record<string, string> = FILES,
): Promise<Map<string, Finding[]>> {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
      ...plugin.configs.recommended,
    ],
  });
  const results = await eslint.lintFiles(Object.keys(files));
  return new Map(
    results.map((r) => [
      basename(r.filePath),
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
  let cli: Map<string, CliRun>;
  let eslint: Map<string, Finding[]>;

  // Nine CLI starts, each loading mermaid: about 1.3 s apiece on a
  // Windows runner, past vitest's 10 s default for a hook.
  beforeAll(async () => {
    const cwd = await makeRealMermaidProject();
    await writeFile(
      join(cwd, '.mermaidlintrc.json'),
      JSON.stringify({ mermaid: 'project' }),
    );
    for (const [name, text] of Object.entries(FILES)) {
      await writeFile(join(cwd, name), text);
    }
    await plugin.preload({ mermaid: 'project', cwd });
    cli = cliRuns(cwd);
    eslint = await eslintFindings(cwd);
  }, 60_000);

  it.each(Object.keys(FILES))('on %s', (name) => {
    expect(eslint.get(name)).toEqual(cli.get(name)?.findings);
  });

  it('on a related location, written into the message', () => {
    expect(
      eslint
        .get('related.md')
        ?.filter((f) => f.ruleId === 'mermaid-warnings')
        .map((f) => [f.line, f.message]),
    ).toEqual([
      [
        8,
        'VENN_DUPLICATE: A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once. (line 7: First declared here: `union A,B`.)',
      ],
      [
        9,
        'VENN_DUPLICATE: Also repeated: `set A`. (line 5: First declared here: `set A`.)',
      ],
      [
        16,
        'RADAR_EMPTY_RANGE: `max 2` and `min 2` are the same value: every curve is drawn at the centre. (line 17: The `min` option.) (line 15: The curve `one`, drawn at the centre.)',
      ],
    ]);
  });

  it('on fixtures that report something', () => {
    // A guard against agreeing on nothing: every fixture but the valid one
    // has findings, and the CLI's exit status says so, so a CLI that crashed
    // or found nothing reads as that rather than as a mismatch.
    for (const name of Object.keys(FILES)) {
      const run = cli.get(name);
      if (name === 'valid.mmd') {
        expect(run, name).toEqual({ status: 0, findings: [] });
        continue;
      }
      expect(run?.status, name).toBe(1);
      expect(run?.findings.length, name).toBeGreaterThan(0);
    }
  });
});

// What only a render finds: the gantt defects `parse` accepts, and render
// warnings with no position, which both report at the diagram's first line.
const GANTT_NO_START =
  'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n';
const RENDER_FILES: Record<string, string> = {
  ...FILES,
  'gantt-no-start.mmd': GANTT_NO_START,
  'gantt-no-start.md': `# Plan\n\n\`\`\`mermaid\n${GANTT_NO_START}\`\`\`\n`,
  'gantt-trailing-comma.mmd':
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 2024-01-01, 7d,\n',
  'gantt-too-many-fields.mmd':
    'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : a1, 2024-01-01, 7d, extra, more\n',
  'style-dropped.md': [
    '# Style',
    '',
    '```mermaid',
    '---',
    'title: Styled',
    '---',
    '%% a comment',
    'flowchart LR',
    '  A --> B',
    '  style A fill:#f9f,foo:bar',
    '```',
    '',
  ].join('\n'),
  'embedded-style.mmd': [
    'flowchart LR',
    '  A --> inner',
    '  mermaid inner {',
    '    flowchart TB',
    '      X --> Y',
    '      style X fill:#cfc,foo:bar',
    '  }',
    '',
  ].join('\n'),
};

describe('the plugin and the CLI with the render check agree', () => {
  let cli: Map<string, CliRun>;
  let eslint: Map<string, Finding[]>;

  beforeAll(async () => {
    const cwd = await makeRealMermaidProject();
    await writeFile(
      join(cwd, '.mermaidlintrc.json'),
      JSON.stringify({ mermaid: 'project', render: true }),
    );
    for (const [name, text] of Object.entries(RENDER_FILES)) {
      await writeFile(join(cwd, name), text);
    }
    await plugin.preload({ mermaid: 'project', cwd });
    cli = cliRuns(cwd, RENDER_FILES);
    eslint = await eslintFindings(cwd, RENDER_FILES);
  }, 90_000);

  it.each(Object.keys(RENDER_FILES))('on %s', (name) => {
    expect(eslint.get(name)).toEqual(cli.get(name)?.findings);
  });

  it('on what only a render finds', () => {
    expect(cli.get('gantt-no-start.mmd')?.findings).toEqual([
      expect.objectContaining({ line: 4, column: 12, ruleId: 'syntax' }),
    ]);
    expect(cli.get('gantt-no-start.md')?.findings).toEqual([
      expect.objectContaining({ line: 7, column: 12, ruleId: 'syntax' }),
    ]);
    for (const name of [
      'gantt-trailing-comma.mmd',
      'gantt-too-many-fields.mmd',
    ]) {
      expect(cli.get(name)?.findings, name).toEqual([
        expect.objectContaining({ line: 4, column: 12, ruleId: 'syntax' }),
      ]);
    }
    expect(cli.get('style-dropped.md')?.findings).toEqual([
      expect.objectContaining({
        line: 8,
        column: 1,
        ruleId: 'mermaid-warnings',
        message: expect.stringMatching(/^STYLE_PROPERTY_DROPPED: /),
      }),
    ]);
  });
});
