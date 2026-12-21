import { execFile, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  type MermaidLintConfig,
  explainRule,
  getEngineVersions,
  lintDocument,
  lintMarkdown,
} from '@mermaid-lint/core';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, it } from 'vitest';
import { makeMermaidProject } from '../../core/test/helpers/mermaid-project.js';
import { explainRules } from '../src/explain.js';
import { type FixResult, fixMermaid } from '../src/fix.js';
import {
  FORMAT_HINT,
  type FormatChange,
  type FormatResult,
  formatMermaid,
} from '../src/format.js';
import { ruleDocument } from '../src/resources.js';
import { MAX_DIAGRAM_LENGTH, createServer } from '../src/server.js';
import { type TidyResult, tidyMermaid } from '../src/tidy.js';
import { type ValidateResult, validateMermaid } from '../src/validate.js';

const VALID = 'flowchart LR\n  A --> B\n';
const BROKEN = 'flowchart LR\n  A --> \n';
const SELF_LOOP = 'flowchart LR\n  A --> A\n';
const DUPLICATE_IDS = 'flowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n';

/** A fresh directory, optionally holding a `.mermaidlintrc.json`. */
function project(config?: unknown): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-mcp-')));
  if (config !== undefined) {
    writeFileSync(join(dir, '.mermaidlintrc.json'), JSON.stringify(config));
  }
  return dir;
}

/**
 * A fresh directory whose config is a JavaScript file that raises
 * `no-self-loop` to an error, and leaves `ran.txt` behind if it is ever run.
 */
function jsProject(): { cwd: string; file: string; ran: string } {
  const cwd = project();
  const ran = join(cwd, 'ran.txt');
  const file = join(cwd, 'mermaid-lint.config.js');
  writeFileSync(
    file,
    `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ran)}, 'ran');\nexport default { rules: { 'no-self-loop': 'error' } };\n`,
  );
  return { cwd, file, ran };
}

/** What the result says was checked when given one bare flowchart. */
const ONE_FLOWCHART = {
  diagramCount: 1,
  diagrams: [{ type: 'flowchart', line: 1 }],
};

/**
 * A repo with no config at its root and two packages that disagree about
 * `no-self-loop`: `strict` raises it to an error, `lax` turns it off.
 */
function monorepo(): { root: string; strict: string; lax: string } {
  const root = project();
  const strict = join(root, 'packages', 'strict');
  const lax = join(root, 'packages', 'lax');
  for (const [dir, severity] of [
    [strict, 'error'],
    [lax, 'off'],
  ]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'no-self-loop': severity } }),
    );
  }
  return { root, strict, lax };
}

const MCP_BIN = resolve(import.meta.dirname, '../dist/bin.js');
const CLI_BIN = resolve(import.meta.dirname, '../../cli/dist/cli.js');
const execFileAsync = promisify(execFile);

describe('validateMermaid', () => {
  it('accepts a valid diagram', async () => {
    expect(await validateMermaid({ diagram: VALID })).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
    });
  });

  it('reports a syntax error with its position, rule and severity', async () => {
    const result = await validateMermaid({ diagram: BROKEN });

    expect(result.ok).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      line: 2,
      column: 9,
      ruleId: 'mermaid',
      severity: 'error',
    });
    // mermaid 13's own message; it has no separate `raw` text.
    expect(result.errors[0].message).toBe(
      'Expected a node id, got the end of the text.',
    );
    expect(result.errors[0].raw).toBeUndefined();
  });

  it('reports an error-severity semantic rule as an error', async () => {
    const result = await validateMermaid({ diagram: DUPLICATE_IDS });

    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.ruleId)).toEqual(['duplicate-ids']);
  });

  it('keeps a diagram with only warnings ok', async () => {
    const result = await validateMermaid({ diagram: SELF_LOOP });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      line: 2,
      ruleId: 'no-self-loop',
      severity: 'warning',
    });
  });

  it('fails a diagram with warnings under strict', async () => {
    const result = await validateMermaid({ diagram: SELF_LOOP, strict: true });

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });

  it('rejects an empty diagram', async () => {
    const result = await validateMermaid({ diagram: '' });

    expect(result.ok).toBe(false);
    expect(result.errors[0].message).toBe('empty mermaid block');
  });

  it('validates the fenced blocks when given Markdown', async () => {
    const markdown =
      'Intro\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob hello\n```\n';
    const result = await validateMermaid({ diagram: markdown });

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    // Line 10 of the text that was passed in, not line 2 of the second block.
    expect(result.errors[0]).toMatchObject({
      line: 10,
      message: expect.stringMatching(
        /^Expected a message text such as `: Hello`/,
      ),
      suggestion: '  Alice->>Bob: hello',
      fixable: true,
    });
  });

  it.each([VALID, BROKEN, SELF_LOOP, DUPLICATE_IDS])(
    'returns exactly what core reports for %j',
    async (diagram) => {
      const expected = await lintMarkdown('diagram.mmd', diagram);
      const { errors, warnings } = await validateMermaid({ diagram });

      expect([...errors, ...warnings]).toEqual(expected);
    },
  );
});

describe('validateMermaid with a project config', () => {
  it('runs the render check when the config turns it on', async () => {
    const gantt =
      'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n';
    expect((await validateMermaid({ diagram: gantt })).ok).toBe(true);
    const result = await validateMermaid({ diagram: gantt }, { render: true });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({ ruleId: 'mermaid', line: 4, column: 12 }),
    ]);
  });

  it('raises a rule the config sets to error', async () => {
    const result = await validateMermaid(
      { diagram: SELF_LOOP },
      { rules: { 'no-self-loop': 'error' } },
    );

    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.ruleId)).toEqual(['no-self-loop']);
    expect(result.warnings).toEqual([]);
  });

  it('accepts a config that names a removed rule, which then does nothing', async () => {
    // mermaid reads frontmatter below a comment, so the rule that reported
    // it was removed (core's REMOVED_RULES); the entry is inert.
    const diagram = '%% note\n---\ntitle: T\n---\nflowchart LR\n  A --> B\n';
    const plain = await validateMermaid({ diagram });
    expect(plain.ok).toBe(true);
    expect(
      await validateMermaid(
        { diagram },
        { rules: { 'frontmatter-must-be-first': 'error' } as never },
      ),
    ).toEqual(plain);
  });

  it('drops a rule the config turns off', async () => {
    const result = await validateMermaid(
      { diagram: DUPLICATE_IDS },
      { rules: { 'duplicate-ids': 'off' } },
    );

    expect(result).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
    });
  });

  it('runs no semantic rule under semantic: false', async () => {
    const result = await validateMermaid(
      { diagram: DUPLICATE_IDS },
      // `semantic: false` wins over `rules`, as it does in the CLI.
      { semantic: false, rules: { 'no-self-loop': 'error' } },
    );

    expect(result).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
    });
  });

  it('still reports syntax errors under semantic: false', async () => {
    const result = await validateMermaid(
      { diagram: BROKEN },
      { semantic: false },
    );

    expect(result.ok).toBe(false);
  });

  it("uses the config's strict when the call does not pass one", async () => {
    const config: MermaidLintConfig = { strict: true };

    expect((await validateMermaid({ diagram: SELF_LOOP }, config)).ok).toBe(
      false,
    );
    expect(
      (await validateMermaid({ diagram: SELF_LOOP, strict: false }, config)).ok,
    ).toBe(true);
  });

  it('skips blocks in a fence the config does not recognize', async () => {
    const markdown = '~~~mermaid\nflowchart LR\n  A --> \n~~~\n';

    expect((await validateMermaid({ diagram: markdown })).ok).toBe(false);
    // Still Markdown, so not re-read as one bare diagram: like a file the CLI
    // scans and finds no diagram in.
    expect(
      await validateMermaid({ diagram: markdown }, { fences: ['backtick'] }),
    ).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      diagramCount: 0,
      diagrams: [],
    });
  });
});

describe('validateMermaid says what it checked', () => {
  it('reports a bare diagram as one diagram starting on line 1', async () => {
    const result = await validateMermaid({
      diagram: 'sequenceDiagram\n  Alice->>Bob: hello\n',
    });

    expect(result.diagramCount).toBe(1);
    expect(result.diagrams).toEqual([{ type: 'sequenceDiagram', line: 1 }]);
  });

  it('reports a broken diagram as checked too', async () => {
    const result = await validateMermaid({ diagram: BROKEN });

    expect(result.ok).toBe(false);
    expect(result).toMatchObject(ONE_FLOWCHART);
  });

  it('reports every block of a Markdown document, in order', async () => {
    const markdown =
      'Intro\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n~~~mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n~~~\n\n```mermaid\npie\n  "a" : 1\n```\n';
    const result = await validateMermaid({ diagram: markdown });

    expect(result.ok).toBe(true);
    expect(result.diagramCount).toBe(3);
    // The line of each opening fence, in the text that was passed in.
    expect(result.diagrams).toEqual([
      { type: 'flowchart', line: 3 },
      { type: 'sequenceDiagram', line: 8 },
      { type: 'pie', line: 13 },
    ]);
  });

  it('reports zero diagrams, still ok, when no block is recognized', async () => {
    const markdown = '~~~mermaid\nflowchart LR\n  A --> \n~~~\n';
    const result = await validateMermaid(
      { diagram: markdown },
      { fences: ['backtick'] },
    );

    expect(result).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      diagramCount: 0,
      diagrams: [],
    });
  });

  it('counts only the blocks the config lets through', async () => {
    const markdown =
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n~~~mermaid\nflowchart LR\n  A --> \n~~~\n';
    const result = await validateMermaid(
      { diagram: markdown },
      { fences: ['backtick'] },
    );

    expect(result.ok).toBe(true);
    expect(result.diagrams).toEqual([{ type: 'flowchart', line: 1 }]);
  });

  it('matches the blocks core reports', async () => {
    const markdown =
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\ngantt\n  title T\n```\n';
    const { blocks } = await lintDocument('diagram.md', markdown);
    const result = await validateMermaid({ diagram: markdown });

    expect(result.diagrams).toEqual(
      blocks.map(({ block }) => ({ type: block.type, line: block.line })),
    );
  });
});

describe('validateMermaid with a path', () => {
  const FENCED = '```mermaid\nflowchart LR\n  A --> B\n```\n';

  it.each(['docs/flow.mmd', 'docs/flow.mermaid'])(
    'reads the text as one whole diagram under %s',
    async (path) => {
      // Without the path this is Markdown holding one valid block. As a
      // diagram file it is a diagram whose first line is a fence, which
      // mermaid rejects.
      expect((await validateMermaid({ diagram: FENCED })).ok).toBe(true);

      const result = await validateMermaid({ diagram: FENCED, path });

      expect(result.ok).toBe(false);
      expect(result.diagramCount).toBe(1);
      expect(result.diagrams[0].line).toBe(1);
    },
  );

  // fix_mermaid, format_mermaid and tidy_mermaid pick the mode from the same
  // extension, so a `.mermaid` path must give each what a `.mmd` path gives.
  it('fixes, formats and tidies a .mermaid path as it does a .mmd path', async () => {
    const diagram = 'flowchart LR\nsubgraph S\nA -> B\nend\n';
    const as = (path: string) => ({ diagram, path });
    const without = <T extends object>(r: T) =>
      JSON.parse(JSON.stringify(r).replaceAll('flow.mermaid', 'flow.mmd'));

    const fixed = await fixMermaid(as('flow.mermaid'));
    expect(fixed.changed).toBe(true);
    expect(without(fixed)).toEqual(await fixMermaid(as('flow.mmd')));

    const formatted = await formatMermaid(as('flow.mermaid'));
    expect(formatted.changed).toBe(true);
    expect(without(formatted)).toEqual(await formatMermaid(as('flow.mmd')));

    const tidied = await tidyMermaid(as('flow.mermaid'));
    expect(tidied.changed).toBe(true);
    expect(without(tidied)).toEqual(await tidyMermaid(as('flow.mmd')));
  });

  it.each(['README.md', 'docs/page.mdx', 'notes.txt', 'Makefile'])(
    'reads the text as Markdown under %s',
    async (path) => {
      // A bare diagram in a Markdown file is prose, not a diagram: the file
      // holds no fenced block, exactly as the CLI sees it.
      expect(await validateMermaid({ diagram: BROKEN, path })).toEqual({
        ok: true,
        errors: [],
        warnings: [],
        diagramCount: 0,
        diagrams: [],
      });
      expect(
        (await validateMermaid({ diagram: FENCED, path })).diagrams,
      ).toEqual([{ type: 'flowchart', line: 1 }]);
    },
  );

  it.each(['docs/flow.mmd', 'docs/flow.mermaid', 'README.md'])(
    'returns what core reports for the same text at %s',
    async (path) => {
      const source = path.endsWith('.md') ? FENCED : BROKEN;
      const expected = await lintMarkdown(path, source);
      const { errors, warnings } = await validateMermaid({
        diagram: source,
        path,
      });

      expect([...errors, ...warnings]).toEqual(expected);
    },
  );
});

/** What `mermaid-lint --format json` says about one file in `cwd`. */
function cliVerdict(cwd: string, source: string, name = 'diagram.mmd') {
  const file = join(cwd, name);
  writeFileSync(file, source);
  const cli = spawnSync(process.execPath, [CLI_BIN, '--format', 'json', file], {
    cwd,
    encoding: 'utf8',
  });
  return { status: cli.status, stderr: cli.stderr, stdout: cli.stdout };
}

describe('parity with the CLI', () => {
  it.each([
    ['valid', VALID],
    ['broken', BROKEN],
    ['self-loop', SELF_LOOP],
    ['duplicate-ids', DUPLICATE_IDS],
  ])('agrees with mermaid-lint --format json on a %s diagram', async (_, d) => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-mcp-'));
    const file = join(tmp, 'diagram.mmd');
    writeFileSync(file, d);
    const cli = spawnSync(
      process.execPath,
      [CLI_BIN, '--format', 'json', file],
      { cwd: tmp, encoding: 'utf8' },
    );
    const [diagram] = JSON.parse(cli.stdout).files[0].diagrams;

    const result = await validateMermaid({ diagram: d });

    expect(result.ok).toBe(cli.status === 0);
    // The CLI reports the parse error apart from the semantic findings; the
    // tool splits the same findings by severity instead.
    const syntax = result.errors.filter((e) => e.ruleId === 'mermaid');
    expect(
      syntax.map(({ line, column, message }) => ({ line, column, message })),
    ).toEqual(
      diagram.error
        ? [
            {
              line: diagram.error.line,
              column: diagram.error.column,
              message: diagram.error.message,
            },
          ]
        : [],
    );
    const semantic = [...result.errors, ...result.warnings].filter(
      (d) => d.ruleId !== 'mermaid',
    );
    expect(semantic).toEqual(diagram.warnings);
  });
});

async function connect(
  cwd: string = project(),
  allowJsConfig?: boolean,
): Promise<Client> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([
    createServer({ cwd, allowJsConfig }).connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return client;
}

describe('MCP server', () => {
  it('identifies itself with the package name and version', async () => {
    const client = await connect();
    const manifest = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );

    expect(client.getServerVersion()).toMatchObject({
      name: '@mermaid-lint/mcp',
      version: manifest.version,
    });
  });

  it('lists validate_mermaid as a read-only tool with typed input and output', async () => {
    const client = await connect();
    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual([
      'explain_rule',
      'fix_mermaid',
      'format_mermaid',
      'tidy_mermaid',
      'validate_mermaid',
    ]);
    const tool = tools.find((t) => t.name === 'validate_mermaid');
    if (!tool) throw new Error('validate_mermaid is not listed');
    expect(tool.inputSchema.required).toEqual(['diagram']);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
      'diagram',
      'path',
      'strict',
    ]);
    expect(Object.keys(tool.outputSchema?.properties ?? {})).toEqual([
      'ok',
      'errors',
      'warnings',
      'diagramCount',
      'diagrams',
      'engine',
      'formatted',
      'formatHint',
      'config',
    ]);
    expect(tool.outputSchema?.required).toEqual([
      'ok',
      'errors',
      'warnings',
      'diagramCount',
      'diagrams',
      'engine',
      'formatted',
    ]);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('returns the result as structured content and as JSON text', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: BROKEN },
    });

    const expected = {
      ...(await validateMermaid({ diagram: BROKEN })),
      engine: getEngineVersions(),
      // BROKEN ends a line in a space, which fmt trims.
      formatted: false,
      formatHint: FORMAT_HINT,
    };
    expect(response.structuredContent).toEqual(expected);
    // An invalid diagram is a successful validation, not a failed tool call.
    expect(response.isError).toBeFalsy();
    const content = response.content as Array<{ type: string; text: string }>;
    expect(content).toHaveLength(1);
    expect(content[0].type).toBe('text');
    expect(JSON.parse(content[0].text)).toEqual(expected);
  });

  it("returns a syntax error's code and range through the output schema", async () => {
    const client = await connect();
    // The client checks the result against the tool's output schema, which
    // allows no field it does not list.
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: 'flowchart LR\n  A[open --> B\n' },
    });

    expect(response.isError).toBeFalsy();
    const { errors } = response.structuredContent as {
      errors: Array<Record<string, unknown>>;
    };
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      line: 2,
      column: 4,
      endLine: 2,
      endColumn: 5,
      code: 'UNCLOSED',
    });
  });

  it('sends instructions on when to call validate_mermaid', async () => {
    const client = await connect();
    const instructions = client.getInstructions();

    expect(instructions).toContain('validate_mermaid');
    expect(instructions).toMatch(/every Mermaid diagram you write or edit/);
    expect(instructions).toMatch(/before you show or save it/);
    expect(instructions).toMatch(/call it again/);
    expect(instructions).toContain('format_mermaid');
    // The order: validate, fix, format.
    expect(instructions).toMatch(
      /validate_mermaid, then fix_mermaid[^.]*, then format_mermaid/,
    );
  });

  it('tells fix_mermaid callers to format afterwards', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const fix = tools.find((t) => t.name === 'fix_mermaid');

    expect(fix?.description).toMatch(/then call format_mermaid on `fixed`/);
  });

  it('reports the versions of the engine behind every verdict', async () => {
    const client = await connect();
    const engine = getEngineVersions();
    const manifest = (dir: string) =>
      JSON.parse(
        readFileSync(
          resolve(import.meta.dirname, '../../core', dir, 'package.json'),
          'utf8',
        ),
      ).version;

    for (const diagram of [VALID, BROKEN]) {
      const response = await client.callTool({
        name: 'validate_mermaid',
        arguments: { diagram },
      });
      expect(response.structuredContent).toMatchObject({ engine });
    }
    expect(engine).toEqual({
      core: manifest('.'),
      mermaid: manifest('node_modules/mermaid'),
    });
  });

  it('returns a warning’s related locations, as the CLI’s JSON does', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: {
        diagram: 'venn-beta\n  set A\n  set B\n  set A\n',
        path: 'venn.mmd',
      },
    });
    const { warnings } = response.structuredContent as ValidateResult;
    expect(
      warnings.find((w) => w.ruleId === 'mermaid/VENN_DUPLICATE'),
    ).toMatchObject({
      line: 4,
      column: 3,
      related: [
        { line: 2, column: 3, message: 'First declared here: `set A`.' },
      ],
    });
  });

  it('honors strict', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP, strict: true },
    });

    expect((response.structuredContent as ValidateResult).ok).toBe(false);
  });

  it('rejects a call without a diagram', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: {},
    });

    expect(response.isError).toBe(true);
  });

  describe('refuses a diagram over MAX_DIAGRAM_LENGTH', () => {
    it.each([
      'validate_mermaid',
      'fix_mermaid',
      'format_mermaid',
      'tidy_mermaid',
    ])('%s', async (name) => {
      const client = await connect();
      const tooLong = `graph TD\n  A --> B\n%%${'x'.repeat(MAX_DIAGRAM_LENGTH)}\n`;
      const refused = await client.callTool({
        name,
        arguments: { diagram: tooLong },
      });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toContain(
        String(MAX_DIAGRAM_LENGTH),
      );

      const atLimit = 'graph TD\n  A --> B\n'.padEnd(MAX_DIAGRAM_LENGTH, ' ');
      const accepted = await client.callTool({
        name,
        arguments: { diagram: atLimit },
      });
      expect(accepted.isError).toBeFalsy();
    });
  });
});

describe('explain_rule', () => {
  async function explain(args: Record<string, unknown>) {
    const client = await connect();
    return client.callTool({ name: 'explain_rule', arguments: args });
  }

  it('lists explain_rule as a read-only tool with an optional ruleId', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'explain_rule');

    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(['ruleId']);
    expect(tool?.inputSchema.required ?? []).toEqual([]);
    expect(Object.keys(tool?.outputSchema?.properties ?? {})).toEqual([
      'rules',
    ]);
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it("returns core's explainRule data for every rule id", async () => {
    const client = await connect();
    for (const ruleId of ALL_RULE_IDS) {
      const response = await client.callTool({
        name: 'explain_rule',
        arguments: { ruleId },
      });
      expect(response.isError).toBeFalsy();
      expect(response.structuredContent).toEqual({
        rules: [{ ruleId, ...explainRule(ruleId) }],
      });
    }
  });

  it('lists every rule, in order, when called without a ruleId', async () => {
    const response = await explain({});

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual({
      // The list leaves each rule's examples out, to stay short.
      rules: ALL_RULE_IDS.map((ruleId) => {
        const { examples: _examples, ...summary } = explainRule(ruleId);
        return { ruleId, ...summary };
      }),
    });
    const content = response.content as Array<{ type: string; text: string }>;
    expect(JSON.parse(content[0].text)).toEqual(response.structuredContent);
  });

  it('fails the call on an unknown rule id, naming the valid ids', async () => {
    const response = await explain({ ruleId: 'no-such-rule' });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain('unknown rule id "no-such-rule"');
    for (const ruleId of ALL_RULE_IDS) expect(text).toContain(ruleId);
  });

  it('fails the call on a removed rule, saying when and why, and what reports it now', async () => {
    const text = async (ruleId: string) => {
      const response = await explain({ ruleId });
      expect(response.isError, ruleId).toBe(true);
      return (response.content as Array<{ text: string }>)[0].text;
    };
    expect(await text('venn-duplicate-set')).toContain(
      'rule "venn-duplicate-set" was removed in 0.84.0 because mermaid warns about a set declared twice itself; `mermaid/VENN_DUPLICATE` reports it now.',
    );
    const gone = await text('sankey-self-loop');
    expect(gone).toContain(
      'rule "sankey-self-loop" was removed in 0.84.0 because mermaid rejects a link from a node to itself.',
    );
    expect(gone).not.toContain('reports it now');
    // Not the list of valid ids an unknown id gets.
    expect(gone).not.toContain('Valid rule ids');
    // The list of every rule has none of them.
    const all = JSON.stringify((await explain({})).structuredContent);
    expect(all).not.toContain('sankey-self-loop');
    expect(all).not.toContain('"majors"');
    expect(all).not.toContain('"offByDefaultOn"');
  });

  it('explains a mermaid warning code by mermaid-warnings, naming the code', async () => {
    const code = 'mermaid/SANKEY_INVALID_VALUE';
    const response = await explain({ ruleId: code });
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual({
      rules: [
        {
          ruleId: 'mermaid-warnings',
          code,
          ...explainRule('mermaid-warnings'),
        },
      ],
    });
    const doc = ruleDocument(code);
    expect(doc).toMatch(
      /^# mermaid-warnings\n\n`mermaid\/SANKEY_INVALID_VALUE` is a mermaid 13 warning code/,
    );
    expect(() => explainRules('mermaid/lower')).toThrow(
      /unknown rule id "mermaid\/lower"/,
    );
  });

  it('says the syntax-error ruleId is not a rule', async () => {
    expect(() => explainRules('mermaid')).toThrow(
      /"mermaid" marks a syntax error/,
    );
  });

  // `mermaid-lint explain` prints core's `explainRule` data through one
  // template, with no per-rule branch, so agreeing on the data for every rule
  // and on the printed text for a few covers what one CLI process per rule
  // used to (about 40 processes, 8s of CI).
  it('returns core explainRule data for every rule id', () => {
    for (const ruleId of ALL_RULE_IDS) {
      expect(explainRules(ruleId).rules).toEqual([
        { ruleId, ...explainRule(ruleId) },
      ]);
    }
  });

  it('lists every rule without its examples', () => {
    const { rules } = explainRules();
    expect(rules.map((r) => r.ruleId)).toEqual(ALL_RULE_IDS);
    for (const rule of rules) {
      expect(rule).not.toHaveProperty('examples');
      expect(rule.docsUrl).toBe(explainRule(rule.ruleId).docsUrl);
    }
  });

  it('agrees with mermaid-lint explain', async () => {
    const { rules } = explainRules();
    // The first and last rule, and one whose description has inline code,
    // which the CLI colors when color is on.
    const sample = new Set([
      rules[0],
      rules[rules.length - 1],
      rules.find((r) => r.description.includes('`')),
    ]);
    await Promise.all(
      [...sample].map(async (rule) => {
        if (!rule)
          throw new Error('no rule with inline code in its description');
        const { ruleId, defaultSeverity, docsScope, description } = rule;
        const { stdout } = await execFileAsync(
          process.execPath,
          [CLI_BIN, 'explain', ruleId],
          { env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } },
        );
        expect(stdout).toContain(
          `${ruleId} (${defaultSeverity}, ${docsScope})\n\n${description}.\n`,
        );
      }),
    );
  });

  it('rejects an id mermaid-lint explain rejects too', () => {
    const cli = spawnSync(process.execPath, [CLI_BIN, 'explain', 'nope'], {
      encoding: 'utf8',
    });
    expect(cli.status).toBe(2);
    expect(() => explainRules('nope')).toThrow(/unknown rule id "nope"/);
    // A removed rule: the CLI and the tool say the same thing.
    const removed = spawnSync(
      process.execPath,
      [CLI_BIN, 'explain', 'xychart-no-series'],
      { encoding: 'utf8' },
    );
    expect(removed.status).toBe(2);
    expect(() => explainRules('xychart-no-series')).toThrow(
      `${removed.stderr.trim().replace(/^error: /, '')}.`,
    );
  });
});

describe('MCP server in a project with a config', () => {
  async function call(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    return client.callTool({ name: 'validate_mermaid', arguments: args });
  }

  it('applies the config and names the file it came from', async () => {
    const cwd = project({ rules: { 'no-self-loop': 'error' } });
    const response = await call(cwd, { diagram: SELF_LOOP });

    expect(response.structuredContent).toMatchObject({
      ok: false,
      errors: [{ ruleId: 'no-self-loop', severity: 'error' }],
      config: join(cwd, '.mermaidlintrc.json'),
    });
  });

  it('reports no config when the defaults were used', async () => {
    const response = await call(project(), { diagram: VALID });

    expect(response.structuredContent).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
      engine: getEngineVersions(),
      // VALID is indented 2; fmt's default is 4.
      formatted: false,
      formatHint: FORMAT_HINT,
    });
  });

  it("lets a call override the config's strict", async () => {
    const cwd = project({ strict: true });

    expect(
      (await call(cwd, { diagram: SELF_LOOP })).structuredContent,
    ).toMatchObject({ ok: false });
    expect(
      (await call(cwd, { diagram: SELF_LOOP, strict: false }))
        .structuredContent,
    ).toMatchObject({ ok: true });
  });

  it('picks up a config edit on the next call', async () => {
    const cwd = project({});
    const client = await connect(cwd);
    const validate = () =>
      client.callTool({
        name: 'validate_mermaid',
        arguments: { diagram: SELF_LOOP },
      });
    expect((await validate()).structuredContent).toMatchObject({ ok: true });

    writeFileSync(
      join(cwd, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'no-self-loop': 'error' } }),
    );
    expect((await validate()).structuredContent).toMatchObject({ ok: false });
  });

  it.each([
    [{ rules: { 'no-self-loop': 'loud' } }, 'rules.no-self-loop must be'],
    [{ fences: ['curly'] }, 'fences must be an array'],
  ])(
    'fails the call on an invalid config %j, as the CLI does',
    async (config, message) => {
      const cwd = project(config);
      const response = await call(cwd, { diagram: VALID });

      expect(response.isError).toBe(true);
      const [{ text }] = response.content as Array<{ text: string }>;
      expect(text).toContain(`config error: ${message}`);
      expect(text).toContain(join(cwd, '.mermaidlintrc.json'));

      const cli = cliVerdict(cwd, VALID);
      expect(cli.status).toBe(2);
      expect(cli.stderr).toContain(`config error: ${message}`);
    },
  );

  it('fails the call on a config that cannot be parsed, naming the file', async () => {
    const cwd = project();
    const file = join(cwd, '.mermaidlintrc.json');
    writeFileSync(file, '{ not json');
    const response = await call(cwd, { diagram: VALID });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain(`config error: ${file}: `);
  });

  it.each([
    [
      'a rule raised to error',
      { rules: { 'no-self-loop': 'error' } },
      SELF_LOOP,
    ],
    ['a rule turned off', { rules: { 'duplicate-ids': 'off' } }, DUPLICATE_IDS],
    ['semantic: false', { semantic: false }, DUPLICATE_IDS],
    ['strict: true', { strict: true }, SELF_LOOP],
  ])('agrees with the CLI under %s', async (_, config, source) => {
    const cwd = project(config);
    const cli = cliVerdict(cwd, source);
    const [diagram] = JSON.parse(cli.stdout).files[0].diagrams;

    const result = (await call(cwd, { diagram: source }))
      .structuredContent as ValidateResult;

    expect(result.ok).toBe(cli.status === 0);
    const names = ({ ruleId, severity }: Diagnostic) => ({ ruleId, severity });
    expect([...result.errors, ...result.warnings].map(names)).toEqual(
      diagram.warnings.map(names),
    );
  });
});

describe('MCP server given a path', () => {
  async function call(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: args,
    });
    return response.structuredContent as ValidateResult & { config?: string };
  }

  it("applies the config of the path's package, not the server's directory", async () => {
    const { root, strict, lax } = monorepo();

    // From the root, where the server runs, there is no config at all.
    const unplaced = await call(root, { diagram: SELF_LOOP });
    expect(unplaced.ok).toBe(true);
    expect(unplaced.warnings.map((w) => w.ruleId)).toEqual(['no-self-loop']);
    expect(unplaced.config).toBeUndefined();

    const inStrict = await call(root, {
      diagram: SELF_LOOP,
      path: join(strict, 'docs', 'flow.mmd'),
    });
    expect(inStrict.ok).toBe(false);
    expect(inStrict.errors.map((e) => e.ruleId)).toEqual(['no-self-loop']);
    expect(inStrict.config).toBe(join(strict, '.mermaidlintrc.json'));

    const inLax = await call(root, {
      diagram: SELF_LOOP,
      path: join(lax, 'flow.mmd'),
    });
    expect(inLax).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
      engine: getEngineVersions(),
      // VALID is indented 2; fmt's default is 4.
      formatted: false,
      formatHint: FORMAT_HINT,
      config: join(lax, '.mermaidlintrc.json'),
    });
  });

  it("resolves a relative path against the server's directory", async () => {
    const { root, strict } = monorepo();
    const result = await call(root, {
      diagram: SELF_LOOP,
      path: 'packages/strict/docs/flow.mmd',
    });

    expect(result.ok).toBe(false);
    expect(result.config).toBe(join(strict, '.mermaidlintrc.json'));
  });

  it('follows a path outside the directory it was started in', async () => {
    const { strict, lax } = monorepo();
    const result = await call(lax, {
      diagram: SELF_LOOP,
      path: join(strict, 'flow.mmd'),
    });

    expect(result.ok).toBe(false);
    expect(result.config).toBe(join(strict, '.mermaidlintrc.json'));
  });

  it('never reads the file, which need not exist', async () => {
    const { root, strict } = monorepo();
    const file = join(strict, 'not', 'yet', 'written.mmd');
    const result = await call(root, { diagram: SELF_LOOP, path: file });

    expect(result.ok).toBe(false);
    expect(result.config).toBe(join(strict, '.mermaidlintrc.json'));
    expect(existsSync(join(strict, 'not'))).toBe(false);
  });

  it('validates the text it was given, not the file at the path', async () => {
    const { root, strict } = monorepo();
    const file = join(strict, 'flow.mmd');
    writeFileSync(file, BROKEN);
    const result = await call(root, { diagram: VALID, path: file });

    expect(result.ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(BROKEN);
  });

  it('takes the mode from the extension', async () => {
    const { root, strict } = monorepo();
    const asMarkdown = await call(root, {
      diagram: SELF_LOOP,
      path: join(strict, 'README.md'),
    });

    // A bare diagram is not a block of a Markdown file, so nothing is checked.
    expect(asMarkdown).toMatchObject({ ok: true, diagramCount: 0 });
  });

  it('rejects an empty path', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: VALID, path: '' },
    });

    expect(response.isError).toBe(true);
  });

  it('does not run a JavaScript config the path leads to', async () => {
    const { cwd, file, ran } = jsProject();
    const client = await connect(project());
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP, path: join(cwd, 'flow.mmd') },
    });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain(`config error: ${file} is a JavaScript config`);
    expect(existsSync(ran)).toBe(false);
  });

  it('does not run a JavaScript config outside its directory even when allowed', async () => {
    // --allow-js-config is the user trusting the project the server runs in.
    // `path` comes from the caller, so it must not widen that to any
    // directory on disk.
    const { cwd, file, ran } = jsProject();
    const client = await connect(project(), true);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP, path: join(cwd, 'flow.mmd') },
    });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain(`config error: ${file} is a JavaScript config`);
    expect(text).toContain('outside the directory the server was started in');
    expect(existsSync(ran)).toBe(false);
  });

  it('does not run one reached through a symlink that leaves its directory', async () => {
    const { cwd: outside, ran } = jsProject();
    const cwd = project();
    symlinkSync(outside, join(cwd, 'linked'), 'junction');
    const client = await connect(cwd, true);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP, path: 'linked/flow.mmd' },
    });

    expect(response.isError).toBe(true);
    expect(existsSync(ran)).toBe(false);
  });

  it('does not run one sitting beside a symlink that leads into its directory', async () => {
    // The path's real directory is the server's own, so it is inside. The
    // search must walk up from there, not from where the symlink sits.
    const { cwd: outside, ran } = jsProject();
    const cwd = project();
    symlinkSync(cwd, join(outside, 'link'), 'junction');
    const client = await connect(cwd, true);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: {
        diagram: SELF_LOOP,
        path: join(outside, 'link', 'flow.mmd'),
      },
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toMatchObject({ ok: true });
    expect(response.structuredContent).not.toHaveProperty('config');
    expect(existsSync(ran)).toBe(false);
  });

  it('runs an allowed JavaScript config for a path inside its directory', async () => {
    const { cwd, file, ran } = jsProject();
    const client = await connect(cwd, true);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP, path: 'docs/deep/flow.mmd' },
    });

    expect(response.structuredContent).toMatchObject({
      ok: false,
      errors: [{ ruleId: 'no-self-loop' }],
      config: file,
    });
    expect(existsSync(ran)).toBe(true);
  });

  it.each([
    ['strict', false],
    ['lax', true],
  ] as const)('agrees with the CLI run in the %s package', async (name, ok) => {
    const { root, ...packages } = monorepo();
    const cli = cliVerdict(packages[name], SELF_LOOP, 'flow.mmd');
    const [diagram] = JSON.parse(cli.stdout).files[0].diagrams;

    const result = await call(root, {
      diagram: SELF_LOOP,
      path: join(packages[name], 'flow.mmd'),
    });

    expect(cli.status === 0).toBe(ok);
    expect(result.ok).toBe(ok);
    expect(result.errors.length + result.warnings.length).toBe(
      diagram.warnings.length,
    );
    expect(result.diagrams).toEqual([
      { type: diagram.type, line: diagram.line },
    ]);
  });

  it('reports the diagrams the CLI reports for a Markdown file', async () => {
    const { root, strict } = monorepo();
    const markdown =
      '# Doc\n\n```mermaid\nflowchart LR\n  A --> A\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n```\n';
    const cli = cliVerdict(strict, markdown, 'README.md');
    const report = JSON.parse(cli.stdout);

    const result = await call(root, {
      diagram: markdown,
      path: join(strict, 'README.md'),
    });

    expect(result.ok).toBe(cli.status === 0);
    expect(result.diagramCount).toBe(report.summary.diagrams);
    expect(result.diagrams).toEqual(
      report.files[0].diagrams.map(
        ({ type, line }: { type: string; line: number }) => ({ type, line }),
      ),
    );
  });

  it('reports zero diagrams where the CLI finds none', async () => {
    const cwd = project({ fences: ['backtick'] });
    const markdown = '~~~mermaid\nflowchart LR\n  A --> \n~~~\n';
    const cli = cliVerdict(cwd, markdown, 'README.md');
    const report = JSON.parse(cli.stdout);

    const result = await call(cwd, { diagram: markdown, path: 'README.md' });

    expect(cli.status).toBe(0);
    expect(report.summary.diagrams).toBe(0);
    expect(result).toMatchObject({ ok: true, diagramCount: 0, diagrams: [] });
  });
});

describe('MCP server in a project with a JavaScript config', () => {
  it('fails the call without running the config', async () => {
    const { cwd, file, ran } = jsProject();
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP },
    });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain(`config error: ${file} is a JavaScript config`);
    expect(text).toContain('--allow-js-config');
    expect(existsSync(ran)).toBe(false);
  });

  it('runs and applies the config when allowed', async () => {
    const { cwd, file, ran } = jsProject();
    const client = await connect(cwd, true);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: { diagram: SELF_LOOP },
    });

    expect(response.structuredContent).toMatchObject({
      ok: false,
      errors: [{ ruleId: 'no-self-loop' }],
      config: file,
    });
    expect(existsSync(ran)).toBe(true);
  });
});

describe('mermaid-lint-mcp bin', () => {
  async function callBin(
    cwd: string,
    args: Record<string, unknown>,
    flags: string[] = [],
  ) {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MCP_BIN, ...flags],
        cwd,
      }),
    );
    try {
      return await client.callTool({
        name: 'validate_mermaid',
        arguments: args,
      });
    } finally {
      await client.close();
    }
  }

  it('serves validate_mermaid over stdio', async () => {
    const response = await callBin(project(), { diagram: VALID });

    expect(response.structuredContent).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
      engine: getEngineVersions(),
      // VALID is indented 2; fmt's default is 4.
      formatted: false,
      formatHint: FORMAT_HINT,
    });
  });

  it('applies the config of the directory it is started in', async () => {
    const cwd = project({ rules: { 'no-self-loop': 'error' } });
    const response = await callBin(cwd, { diagram: SELF_LOOP });

    expect(response.structuredContent).toMatchObject({
      ok: false,
      config: join(cwd, '.mermaidlintrc.json'),
    });
  });

  it("applies the config of a path's package and says what it checked", async () => {
    const { root, strict } = monorepo();
    const markdown =
      '```mermaid\nflowchart LR\n  A --> A\n```\n\n```mermaid\npie\n  "a" : 1\n```\n';
    const response = await callBin(root, {
      diagram: markdown,
      path: 'packages/strict/README.md',
    });

    expect(response.structuredContent).toMatchObject({
      ok: false,
      errors: [{ ruleId: 'no-self-loop', line: 3 }],
      diagramCount: 2,
      diagrams: [
        { type: 'flowchart', line: 1 },
        { type: 'pie', line: 6 },
      ],
      config: join(strict, '.mermaidlintrc.json'),
    });
  });

  it('does not run a JavaScript config by default', async () => {
    const { cwd, ran } = jsProject();
    const response = await callBin(cwd, { diagram: SELF_LOOP });

    expect(response.isError).toBe(true);
    expect(existsSync(ran)).toBe(false);
  });

  it('runs a JavaScript config under --allow-js-config', async () => {
    const { cwd, file } = jsProject();
    const response = await callBin(cwd, { diagram: SELF_LOOP }, [
      '--allow-js-config',
    ]);

    expect(response.structuredContent).toMatchObject({
      ok: false,
      config: file,
    });
  });

  it('exits 2 on an unknown flag, with usage on stderr only', () => {
    const r = spawnSync(process.execPath, [MCP_BIN, '--allow-everything'], {
      encoding: 'utf8',
    });

    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('--allow-everything');
    expect(r.stderr).toContain('Usage: mermaid-lint-mcp');
  });
});

const ARROWS = 'flowchart LR\n  A -> B\n  B -> C\n';
const COLONS = 'sequenceDiagram\n  Alice->>Bob hello\n';
const UNCLOSED = '# Doc\n\n```mermaid\nflowchart LR\n  A -> B\n';
const TILDE = '~~~mermaid\nflowchart LR\n  A -> B\n~~~\n';

/** `fixed`, rebuilt from the input and `changes` alone. */
function applyChanges(src: string, { changes }: FixResult): string {
  const lines = src.split('\n');
  for (const { line, before, after } of changes) {
    lines.splice(line - 1, before === undefined ? 0 : 1, after);
  }
  return lines.join('\n');
}

describe('fixMermaid', () => {
  it('normalizes flowchart arrows and lists each changed line', async () => {
    const result = await fixMermaid({ diagram: ARROWS });

    expect(result.fixed).toBe('flowchart LR\n  A --> B\n  B --> C\n');
    expect(result.changed).toBe(true);
    expect(result.changes).toEqual([
      { line: 2, before: '  A -> B', after: '  A --> B' },
      { line: 3, before: '  B -> C', after: '  B --> C' },
    ]);
    expect(result.validation).toEqual({
      ok: true,
      errors: [],
      warnings: [],
      ...ONE_FLOWCHART,
    });
  });

  it('adds a missing sequence colon, and the result validates', async () => {
    const before = await validateMermaid({ diagram: COLONS });
    expect(before.errors[0]).toMatchObject({ fixable: true });

    const result = await fixMermaid({ diagram: COLONS });

    expect(result.fixed).toBe('sequenceDiagram\n  Alice->>Bob: hello\n');
    expect(result.validation.ok).toBe(true);
  });

  it('reports the closing fence it adds as an added line', async () => {
    const result = await fixMermaid({ diagram: UNCLOSED });

    expect(result.fixed).toBe(
      '# Doc\n\n```mermaid\nflowchart LR\n  A --> B\n```\n',
    );
    expect(result.changes).toEqual([
      { line: 5, before: '  A -> B', after: '  A --> B' },
      { line: 6, after: '```' },
    ]);
    expect(applyChanges(UNCLOSED, result)).toBe(result.fixed);
  });

  it('returns the input unchanged when there is nothing to fix', async () => {
    const result = await fixMermaid({ diagram: VALID });

    expect(result).toMatchObject({ fixed: VALID, changed: false, changes: [] });
  });

  it('leaves what it cannot fix to the verdict', async () => {
    const result = await fixMermaid({ diagram: BROKEN });

    expect(result.changed).toBe(false);
    expect(result.validation).toEqual(
      await validateMermaid({ diagram: BROKEN }),
    );
    expect(result.validation.ok).toBe(false);
  });

  it("follows the config's rules for a rule-backed fix, as --fix does", async () => {
    const diagram =
      '%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n    A --> B\n';
    const fixed = diagram.replace('INIT', 'init');
    expect((await fixMermaid({ diagram })).fixed).toBe(fixed);
    expect((await tidyMermaid({ diagram })).text).toBe(fixed);
    const off = { rules: { 'keyword-case-ignored': 'off' as const } };
    expect((await fixMermaid({ diagram }, off)).changed).toBe(false);
    expect((await tidyMermaid({ diagram }, off)).changed).toBe(false);
    expect((await fixMermaid({ diagram }, { semantic: false })).changed).toBe(
      false,
    );
  });

  it('fixes no block in a fence the config does not recognize', async () => {
    const result = await fixMermaid(
      { diagram: TILDE },
      { fences: ['backtick'] },
    );

    expect(result.changed).toBe(false);
    expect(result.validation.diagramCount).toBe(0);
    expect((await fixMermaid({ diagram: TILDE })).changed).toBe(true);
  });

  it('takes the mode from the extension of path', async () => {
    // Under a Markdown path a bare diagram holds no block to fix.
    expect(
      (await fixMermaid({ diagram: ARROWS, path: 'notes.md' })).changed,
    ).toBe(false);
    expect(
      (await fixMermaid({ diagram: ARROWS, path: 'flow.mmd' })).changed,
    ).toBe(true);
  });

  it('judges the fixed text under strict', async () => {
    const result = await fixMermaid({
      diagram: 'flowchart LR\n  A -> A\n',
      strict: true,
    });

    expect(result.fixed).toBe('flowchart LR\n  A --> A\n');
    expect(result.validation.ok).toBe(false);
    expect(result.validation.warnings.map((w) => w.ruleId)).toEqual([
      'no-self-loop',
    ]);
  });

  it.each([
    ['arrows', ARROWS],
    ['colons', COLONS],
    ['an unclosed fence', UNCLOSED],
    ['an unclosed fence with no final newline', UNCLOSED.trimEnd()],
    [
      'two blocks',
      `${UNCLOSED.replace('# Doc', '```mermaid\nsequenceDiagram\n  A->>B hi\n```')}`,
    ],
  ])('lists changes that rebuild the fixed text: %s', async (_, diagram) => {
    const result = await fixMermaid({ diagram });

    expect(result.changed).toBe(true);
    expect(applyChanges(diagram, result)).toBe(result.fixed);
  });
});

/** What `mermaid-lint --fix` writes for `source` saved as `name` in `cwd`. */
function cliFix(cwd: string, source: string, name: string): string {
  const file = join(cwd, name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, source);
  spawnSync(process.execPath, [CLI_BIN, '--fix', file], {
    cwd,
    encoding: 'utf8',
  });
  return readFileSync(file, 'utf8');
}

describe('fix_mermaid parity with mermaid-lint --fix', () => {
  async function callFix(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'fix_mermaid',
      arguments: args,
    });
    return response.structuredContent as FixResult & { config?: string };
  }

  const MIXED = `${TILDE}\n${UNCLOSED}`;

  it.each([
    ['a .mmd flowchart', undefined, ARROWS, 'flow.mmd'],
    ['a .mmd sequence diagram', undefined, COLONS, 'seq.mmd'],
    ['Markdown with an unclosed fence', undefined, UNCLOSED, 'doc.md'],
    ['Markdown with both fence styles', undefined, MIXED, 'doc.md'],
    ['fences: ["backtick"]', { fences: ['backtick'] }, MIXED, 'doc.md'],
    ['fences: ["tilde"]', { fences: ['tilde'] }, MIXED, 'doc.md'],
    ['a valid diagram', undefined, VALID, 'ok.mmd'],
    ['an unfixable diagram', undefined, BROKEN, 'broken.mmd'],
  ])('writes what the CLI writes for %s', async (_, config, source, name) => {
    const cwd = project(config);
    const expected = cliFix(cwd, source, name);

    const result = await callFix(cwd, { diagram: source, path: name });

    expect(result.fixed).toBe(expected);
    expect(result.changed).toBe(expected !== source);
  });

  it('writes what the CLI writes in the package path points into', async () => {
    const root = project();
    const pkg = join(root, 'packages', 'docs');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, '.mermaidlintrc.json'),
      JSON.stringify({ fences: ['backtick'] }),
    );
    const source = `${TILDE}\n${UNCLOSED}`;
    const expected = cliFix(pkg, source, 'README.md');

    const result = await callFix(root, {
      diagram: source,
      path: 'packages/docs/README.md',
    });

    expect(result.fixed).toBe(expected);
    expect(result.config).toBe(join(pkg, '.mermaidlintrc.json'));
  });

  it('treats a bare diagram with no path as the CLI treats a .mmd file', async () => {
    const cwd = project();

    const result = await callFix(cwd, { diagram: ARROWS });

    expect(result.fixed).toBe(cliFix(cwd, ARROWS, 'diagram.mmd'));
  });
});

describe('MCP server fix_mermaid', () => {
  it('is listed as a read-only tool with typed input and output', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'fix_mermaid');
    if (!tool) throw new Error('fix_mermaid is not listed');

    expect(tool.inputSchema.required).toEqual(['diagram']);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
      'diagram',
      'path',
      'strict',
    ]);
    expect(Object.keys(tool.outputSchema?.properties ?? {})).toEqual([
      'fixed',
      'changed',
      'changes',
      'validation',
      'config',
    ]);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('returns the result as structured content and as JSON text', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'fix_mermaid',
      arguments: { diagram: COLONS },
    });

    const expected = await fixMermaid({ diagram: COLONS });
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(expected);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(JSON.parse(text)).toEqual(expected);
  });

  it('applies the project config and names it', async () => {
    const cwd = project({ rules: { 'no-self-loop': 'error' } });
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'fix_mermaid',
      arguments: { diagram: 'flowchart LR\n  A -> A\n' },
    });

    expect(response.structuredContent).toMatchObject({
      fixed: 'flowchart LR\n  A --> A\n',
      validation: { ok: false, errors: [{ ruleId: 'no-self-loop' }] },
      config: join(cwd, '.mermaidlintrc.json'),
    });
  });

  it('fails the call on an invalid config, as validate_mermaid does', async () => {
    const client = await connect(project({ fences: ['nope'] }));
    const response = await client.callTool({
      name: 'fix_mermaid',
      arguments: { diagram: ARROWS },
    });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain('config error: ');
  });

  it('does not run a JavaScript config unless allowed', async () => {
    const { cwd, file, ran } = jsProject();
    const refused = await (await connect(cwd)).callTool({
      name: 'fix_mermaid',
      arguments: { diagram: ARROWS },
    });
    expect(refused.isError).toBe(true);
    expect(existsSync(ran)).toBe(false);

    const allowed = await (await connect(cwd, true)).callTool({
      name: 'fix_mermaid',
      arguments: { diagram: ARROWS },
    });
    expect(allowed.structuredContent).toMatchObject({ config: file });
  });

  describe('"mermaid": "project"', () => {
    const SETTING = { mermaid: 'project' };

    /** A stub-mermaid project whose config opts in; `accept` sets its verdict. */
    async function stubProject(version: string, accept: string) {
      const dir = await makeMermaidProject({ version, accept });
      const file = join(dir, '.mermaidlintrc.json');
      writeFileSync(file, JSON.stringify(SETTING));
      return { dir, file };
    }

    /** `validate_mermaid` for a diagram only the stub can disagree with. */
    const GRAPH = 'gantt\n  title x\n  section s\n  t :a1, 2024-01-01, 1d\n';

    function call(client: Client, name: string, args: Record<string, unknown>) {
      return client.callTool({ name, arguments: args });
    }

    function errorText(response: Awaited<ReturnType<typeof call>>): string {
      expect(response.isError).toBe(true);
      return (response.content as Array<{ text: string }>)[0].text;
    }

    it('refuses without --allow-js-config', async () => {
      const { dir, file } = await stubProject('13.2.0', GRAPH);
      const response = await call(await connect(dir), 'validate_mermaid', {
        diagram: GRAPH,
      });
      expect(errorText(response)).toBe(
        `config error: ${file} sets "mermaid": "project", which loads code from that project's node_modules. This server does that only when started with --allow-js-config. Ask the user to add that flag to the server's arguments in their MCP client config if they trust this project, or to remove the setting.`,
      );
    });

    it('refuses a path outside the server directory, even with the flag', async () => {
      const { file } = await stubProject('13.2.0', GRAPH);
      const response = await call(
        await connect(project(), true),
        'validate_mermaid',
        { diagram: GRAPH, path: join(file, '..', 'doc.md') },
      );
      expect(errorText(response)).toBe(
        `config error: ${file} sets "mermaid": "project", and \`path\` is outside the directory the server was started in. --allow-js-config only covers projects reached from inside that directory. Ask the user to start the server in that project.`,
      );
    });

    it('validates with the project mermaid and reports its version', async () => {
      const { dir } = await stubProject('13.2.0', 'ACCEPT');
      const client = await connect(dir, true);
      const rejected = await call(client, 'validate_mermaid', {
        diagram: BROKEN,
      });
      expect(rejected.structuredContent).toMatchObject({
        ok: false,
        engine: { mermaid: '13.2.0' },
      });
      const accepted = await call(client, 'validate_mermaid', {
        diagram: `${BROKEN}%% ACCEPT\n`,
      });
      expect(accepted.structuredContent).toMatchObject({
        ok: true,
        engine: { mermaid: '13.2.0' },
      });
    });

    it('fix_mermaid reports the project mermaid verdict', async () => {
      const { dir } = await stubProject('13.2.0', 'ACCEPT');
      const client = await connect(dir, true);
      const accepted = await call(client, 'fix_mermaid', {
        diagram: `${BROKEN}%% ACCEPT\n`,
      });
      expect(accepted.structuredContent).toMatchObject({
        validation: { ok: true },
      });
      const rejected = await call(client, 'fix_mermaid', { diagram: BROKEN });
      expect(rejected.structuredContent).toMatchObject({
        validation: { ok: false },
      });
    });

    it('tidy_mermaid reports the project mermaid verdict', async () => {
      const { dir } = await stubProject('13.2.0', 'ACCEPT');
      const client = await connect(dir, true);
      const accepted = await call(client, 'tidy_mermaid', {
        diagram: `${BROKEN}%% ACCEPT\n`,
      });
      expect(accepted.structuredContent).toMatchObject({
        validation: { ok: true },
      });
      const rejected = await call(client, 'tidy_mermaid', { diagram: BROKEN });
      expect(rejected.structuredContent).toMatchObject({
        validation: { ok: false },
      });
    });

    it('tidy_mermaid refuses without --allow-js-config, as it validates', async () => {
      const { dir, file } = await stubProject('13.2.0', GRAPH);
      const response = await call(await connect(dir), 'tidy_mermaid', {
        diagram: GRAPH,
      });
      expect(errorText(response)).toContain(
        `config error: ${file} sets "mermaid": "project"`,
      );
    });

    it('gives each call its own project mermaid', async () => {
      const root = project();
      const yes = await stubProject('13.2.0', '');
      const no = await stubProject('13.2.1', 'NEVER-PRESENT');
      cpSync(yes.dir, join(root, 'yes'), { recursive: true });
      cpSync(no.dir, join(root, 'no'), { recursive: true });
      const client = await connect(root, true);
      const verdict = async (name: string) => {
        const response = await call(client, 'validate_mermaid', {
          diagram: BROKEN,
          path: join(root, name, 'doc.mmd'),
        });
        if (response.isError) throw new Error(JSON.stringify(response.content));
        return response.structuredContent;
      };
      for (const _ of [1, 2]) {
        expect(await verdict('yes')).toMatchObject({
          ok: true,
          engine: { mermaid: '13.2.0' },
        });
        expect(await verdict('no')).toMatchObject({
          ok: false,
          engine: { mermaid: '13.2.1' },
        });
      }
    });

    describe('format_mermaid never loads the project mermaid', () => {
      it('works without --allow-js-config', async () => {
        const { dir } = await stubProject('13.2.0', '');
        const response = await call(await connect(dir), 'format_mermaid', {
          diagram: VALID,
        });
        expect(response.isError).toBeFalsy();
      });

      it('works through a path outside the server directory', async () => {
        const { dir } = await stubProject('13.2.0', '');
        const response = await call(
          await connect(project(), true),
          'format_mermaid',
          { diagram: VALID, path: join(dir, 'doc.mmd') },
        );
        expect(response.isError).toBeFalsy();
      });

      it('works with an unsupported project mermaid', async () => {
        const { dir } = await stubProject('11.4.0', '');
        const response = await call(
          await connect(dir, true),
          'format_mermaid',
          {
            diagram: VALID,
          },
        );
        expect(response.isError).toBeFalsy();
      });
    });

    it('rejects a project mermaid below the supported major', async () => {
      const { dir } = await stubProject('11.4.0', '');
      const response = await call(
        await connect(dir, true),
        'validate_mermaid',
        {
          diagram: VALID,
        },
      );
      expect(errorText(response)).toContain(
        'config error: project mermaid 11.4.0 is not supported;',
      );
    });
  });

  it('is served by the bin over stdio', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MCP_BIN],
        cwd: project(),
      }),
    );
    try {
      const response = await client.callTool({
        name: 'fix_mermaid',
        arguments: { diagram: ARROWS },
      });
      expect(response.structuredContent).toMatchObject({
        fixed: 'flowchart LR\n  A --> B\n  B --> C\n',
        changed: true,
      });
    } finally {
      await client.close();
    }
  });
});

const MESSY = 'flowchart TD\nsubgraph S\nA-->B\nend\n';

/** `src` with each of `changes` applied, last first, as an editor would. */
function applyFormatChanges(src: string, changes: FormatChange[]): string {
  const out = src.split('\n');
  for (const c of [...changes].reverse()) {
    out.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...c.lines);
  }
  return out.join('\n');
}
const MESSY_MD = `# Doc\n\n\`\`\`mermaid\n${MESSY}\`\`\`\n\n~~~mermaid\n${MESSY}~~~\n`;

describe('formatMermaid', () => {
  it('lays out a bare diagram with the default indent', () => {
    expect(formatMermaid({ diagram: MESSY })).toEqual({
      formatted: 'flowchart TD\n    subgraph S\n        A-->B\n    end\n',
      changed: true,
      changes: [
        {
          startLine: 2,
          endLine: 4,
          formattedStartLine: 2,
          lines: ['    subgraph S', '        A-->B', '    end'],
        },
      ],
      skipped: [],
    });
  });

  it('takes indent from the input, then the config', () => {
    const tidy2 = 'flowchart TD\n  subgraph S\n    A-->B\n  end\n';
    expect(
      formatMermaid({ diagram: MESSY }, { fmt: { indent: 2 } }).formatted,
    ).toBe(tidy2);
    expect(
      formatMermaid({ diagram: MESSY, indent: 'tab' }, { fmt: { indent: 2 } })
        .formatted,
    ).toBe('flowchart TD\n\tsubgraph S\n\t\tA-->B\n\tend\n');
  });

  it('reports no change for formatted text', () => {
    const tidy = formatMermaid({ diagram: MESSY }).formatted;
    expect(formatMermaid({ diagram: tidy })).toEqual({
      formatted: tidy,
      changed: false,
      changes: [],
      skipped: [],
    });
  });

  it('lists a diagram it cannot lay out, with its line and reason', () => {
    const doc = '# Doc\n\n```mermaid\ngraph TD\nend\n```\n';
    expect(formatMermaid({ diagram: doc, path: 'a.md' })).toEqual({
      formatted: doc,
      changed: false,
      changes: [],
      skipped: [
        {
          line: 3,
          reason: 'unbalanced-blocks',
          message:
            'its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)',
        },
      ],
    });
  });

  it('lists a diagram that turns formatting off, and leaves it alone', () => {
    const doc = '```mermaid\ngraph TD\n%% mermaid-lint-fmt: off\n  A\n```\n';
    expect(formatMermaid({ diagram: doc, path: 'a.md' })).toEqual({
      formatted: doc,
      changed: false,
      changes: [],
      skipped: [
        {
          line: 1,
          reason: 'disabled',
          message:
            'formatting is turned off by a `%% mermaid-lint-fmt: off` line',
        },
      ],
    });
  });

  it('gives changed runs in input lines when blocks grow and shrink', () => {
    const doc = [
      '# Doc', //                   1
      '```mermaid', //              2
      'flowchart TD', //            3
      'subgraph S', //              4
      '', //                        5
      '', //                        6
      '', //                        7
      'A-->B', //                   8
      'end', //                     9
      '```', //                    10
      '```mermaid', //             11
      'graph TD', //               12
      '    A-->B', //              13
      '```', //                    14
      '~~~mermaid', //             15
      'sequenceDiagram', //        16
      'loop x', //                 17
      'A->>B: m', //               18
      'end', //                    19
      '~~~', //                    20
      '',
    ].join('\n');
    const result = formatMermaid({ diagram: doc, path: 'doc.md' });
    expect(result.changes).toEqual([
      {
        startLine: 4,
        endLine: 9,
        formattedStartLine: 4,
        lines: ['    subgraph S', '', '        A-->B', '    end'],
      },
      {
        startLine: 17,
        endLine: 19,
        formattedStartLine: 15,
        lines: ['    loop x', '        A->>B: m', '    end'],
      },
    ]);
    expect(applyFormatChanges(doc, result.changes)).toBe(result.formatted);
  });

  it('gives one run for a .mmd file', () => {
    const src = 'graph TD\n\n\nA\n  \n';
    const result = formatMermaid({ diagram: src, path: 'flow.mmd' });
    expect(result.formatted).toBe('graph TD\n\n    A\n');
    expect(result.changes).toEqual([
      { startLine: 3, endLine: 5, formattedStartLine: 3, lines: ['    A'] },
    ]);
    expect(applyFormatChanges(src, result.changes)).toBe(result.formatted);
  });

  it('takes the mode from the extension of path', () => {
    expect(formatMermaid({ diagram: MESSY, path: 'notes.md' }).changed).toBe(
      false,
    );
    expect(formatMermaid({ diagram: MESSY, path: 'flow.mmd' }).changed).toBe(
      true,
    );
  });
});

/**
 * What `mermaid-lint fmt` writes for `source` saved as `name` in `cwd`, and
 * the blocks it notes on stderr as left unformatted.
 */
function cliFormatRun(
  cwd: string,
  source: string,
  name: string,
): { formatted: string; skipped: Array<{ line: number; message: string }> } {
  const file = join(cwd, name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, source);
  const { stderr } = spawnSync(process.execPath, [CLI_BIN, 'fmt', file], {
    cwd,
    encoding: 'utf8',
  });
  const prefix = `note: ${file}:`;
  const skipped = stderr
    .split('\n')
    .filter((l) => l.startsWith(prefix))
    .map((l) => {
      const [line, ...rest] = l
        .slice(prefix.length)
        .split(': left unformatted: ');
      return { line: Number(line), message: rest.join('') };
    });
  return { formatted: readFileSync(file, 'utf8'), skipped };
}

/** What `mermaid-lint fmt` writes for `source` saved as `name` in `cwd`. */
function cliFormat(cwd: string, source: string, name: string): string {
  return cliFormatRun(cwd, source, name).formatted;
}

describe('format_mermaid parity with mermaid-lint fmt', () => {
  async function callFormat(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'format_mermaid',
      arguments: args,
    });
    return response.structuredContent as FormatResult & { config?: string };
  }

  it.each([
    ['a .mmd diagram', undefined, MESSY, 'flow.mmd'],
    ['Markdown with both fence styles', undefined, MESSY_MD, 'doc.md'],
    ['fences: ["backtick"]', { fences: ['backtick'] }, MESSY_MD, 'doc.md'],
    ['fmt.indent: 2', { fmt: { indent: 2 } }, MESSY, 'flow.mmd'],
    ['fmt.indent: "tab"', { fmt: { indent: 'tab' } }, MESSY_MD, 'doc.md'],
    ['a formatted diagram', undefined, VALID, 'ok.mmd'],
  ])('writes what the CLI writes for %s', async (_, config, source, name) => {
    const cwd = project(config);
    const expected = cliFormat(cwd, source, name);

    const result = await callFormat(cwd, { diagram: source, path: name });

    expect(result.formatted).toBe(expected);
    expect(result.changed).toBe(expected !== source);
    expect(applyFormatChanges(source, result.changes)).toBe(expected);
    expect(result.changes.length > 0).toBe(result.changed);
  });

  const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
  it.each([
    ['unbalanced blocks', md('flowchart TD\nA --> B\nend\n'), 'doc.md'],
    ['an open string', md('sequenceDiagram\nA->>B: "hi\n'), 'doc.md'],
    ['fence indent', '- x\n  ```mermaid\n  graph TD\nA\n  ```\n', 'doc.md'],
    ['mixed line endings', '```mermaid\r\ngraph TD\nA\r\n```\n', 'doc.md'],
    ['an unclosed fence', 'x\n```mermaid\ngraph TD\nA\n', 'doc.md'],
    ['a .mmd file', 'graph TD\nend\n', 'flow.mmd'],
    [
      'mermaid-lint-fmt: off in Markdown',
      md('graph TD\n%% mermaid-lint-fmt: off\nsubgraph S\n   A\nend\n'),
      'doc.md',
    ],
    [
      'mermaid-lint-fmt: off in a .mmd file',
      'graph TD\nsubgraph S\n   A\nend\n%% mermaid-lint-fmt: off\n',
      'flow.mmd',
    ],
    [
      'a skipped block beside a formatted one',
      `${MESSY_MD}\n${md('graph TD\nend\n')}`,
      'doc.md',
    ],
  ])('reports the skips the CLI notes for %s', async (_, source, name) => {
    const cwd = project();
    const expected = cliFormatRun(cwd, source, name);
    expect(expected.skipped).not.toEqual([]);

    const result = await callFormat(cwd, { diagram: source, path: name });

    expect(result.formatted).toBe(expected.formatted);
    expect(
      result.skipped.map(({ line, message }) => ({ line, message })),
    ).toEqual(expected.skipped);
  });

  it('treats a bare diagram with no path as the CLI treats a .mmd file', async () => {
    const cwd = project({ fmt: { indent: 2 } });

    const result = await callFormat(cwd, { diagram: MESSY });

    expect(result.formatted).toBe(cliFormat(cwd, MESSY, 'diagram.mmd'));
    expect(result.config).toBe(join(cwd, '.mermaidlintrc.json'));
  });
});

describe('MCP server format_mermaid', () => {
  it('is listed as a read-only tool with typed input and output', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'format_mermaid');
    if (!tool) throw new Error('format_mermaid is not listed');

    expect(tool.inputSchema.required).toEqual(['diagram']);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
      'diagram',
      'path',
      'indent',
    ]);
    expect(Object.keys(tool.outputSchema?.properties ?? {})).toEqual([
      'formatted',
      'changed',
      'changes',
      'skipped',
      'config',
    ]);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('rejects an indent out of range', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'format_mermaid',
      arguments: { diagram: MESSY, indent: 9 },
    });
    expect(response.isError).toBe(true);
  });

  it('fails the call on an invalid fmt.indent in the config', async () => {
    const client = await connect(project({ fmt: { indent: 0 } }));
    const response = await client.callTool({
      name: 'format_mermaid',
      arguments: { diagram: MESSY },
    });
    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain('fmt.indent must be');
  });
});

/** Whether `mermaid-lint fmt --check` passes on `source` saved as `name`. */
function cliFormatCheck(cwd: string, source: string, name: string): boolean {
  const file = join(cwd, name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, source);
  const { status } = spawnSync(
    process.execPath,
    [CLI_BIN, 'fmt', '--check', file],
    { cwd, encoding: 'utf8' },
  );
  return status === 0;
}

describe('validate_mermaid formatting status', () => {
  async function callValidate(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'validate_mermaid',
      arguments: args,
    });
    return response.structuredContent as ValidateResult & {
      formatted: boolean;
      formatHint?: string;
    };
  }

  const TWO_SPACE = 'flowchart TD\nsubgraph S\n  A-->B\nend\n';
  const TIDY = 'flowchart LR\n    A --> B\n';
  it.each([
    ['a messy .mmd diagram', undefined, MESSY, 'flow.mmd'],
    ['a .mmd diagram indented 2', undefined, VALID, 'two.mmd'],
    ['a formatted .mmd diagram', undefined, TIDY, 'ok.mmd'],
    ['messy Markdown', undefined, MESSY_MD, 'doc.md'],
    ['fences: ["backtick"]', { fences: ['backtick'] }, MESSY_MD, 'doc.md'],
    [
      'fmt.indent: 2, laid out at 2',
      { fmt: { indent: 2 } },
      TWO_SPACE,
      'f.mmd',
    ],
    [
      'fmt.indent: 4, laid out at 2',
      { fmt: { indent: 4 } },
      TWO_SPACE,
      'f.mmd',
    ],
    ['fmt.indent: "tab"', { fmt: { indent: 'tab' } }, MESSY_MD, 'doc.md'],
    ['an invalid diagram', undefined, BROKEN, 'broken.mmd'],
    [
      'a block fmt leaves unformatted',
      undefined,
      'graph TD\nsubgraph S\n   A\nend\n%% mermaid-lint-fmt: off\n',
      'off.mmd',
    ],
  ])(
    'agrees with mermaid-lint fmt --check on %s',
    async (_, config, source, name) => {
      const cwd = project(config);
      const expected = cliFormatCheck(cwd, source, name);

      const result = await callValidate(cwd, { diagram: source, path: name });

      expect(result.formatted).toBe(expected);
      expect(result.formatHint).toBe(expected ? undefined : FORMAT_HINT);
    },
  );

  it('agrees with format_mermaid', async () => {
    const cwd = project({ fmt: { indent: 2 } });
    for (const diagram of [MESSY, VALID, TIDY, TWO_SPACE, MESSY_MD]) {
      const client = await connect(cwd);
      const format = await client.callTool({
        name: 'format_mermaid',
        arguments: { diagram },
      });
      const result = await callValidate(cwd, { diagram });
      expect(result.formatted).toBe(
        !(format.structuredContent as FormatResult).changed,
      );
    }
  });

  it('names format_mermaid in the hint and changes nothing else', async () => {
    const cwd = project();
    const result = await callValidate(cwd, { diagram: MESSY });

    expect(result.formatHint).toContain('format_mermaid');
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

/**
 * What `mermaid-lint fix` writes for `source` saved as `name` in `cwd`, and
 * the blocks it notes on stderr as left unformatted.
 */
function cliFixRun(
  cwd: string,
  source: string,
  name: string,
  flags: string[] = [],
): { text: string; skipped: Array<{ line: number; message: string }> } {
  const file = join(cwd, name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, source);
  const { stderr } = spawnSync(
    process.execPath,
    [CLI_BIN, 'fix', ...flags, file],
    { cwd, encoding: 'utf8' },
  );
  const prefix = `note: ${file}:`;
  const skipped = stderr
    .split('\n')
    .filter((l) => l.startsWith(prefix))
    .map((l) => {
      const [line, ...rest] = l
        .slice(prefix.length)
        .split(': left unformatted: ');
      return { line: Number(line), message: rest.join('') };
    });
  return { text: readFileSync(file, 'utf8'), skipped };
}

const MESSY_ARROWS = 'flowchart TD\nsubgraph S\nA -> B\nend\n';
const MESSY_ARROWS_MD = `# Doc\n\n\`\`\`mermaid\n${MESSY_ARROWS}\`\`\`\n\n~~~mermaid\n${MESSY_ARROWS}~~~\n`;

describe('tidyMermaid', () => {
  it('fixes, then lays out, a bare diagram', async () => {
    const result = await tidyMermaid({ diagram: MESSY_ARROWS });

    expect(result.text).toBe(
      'flowchart TD\n    subgraph S\n        A --> B\n    end\n',
    );
    expect(result.changed).toBe(true);
    expect(applyFormatChanges(MESSY_ARROWS, result.changes)).toBe(result.text);
    expect(result.skipped).toEqual([]);
    expect(result.validation).toMatchObject({ ok: true, ...ONE_FLOWCHART });
  });

  it('gives changes in input lines when it closes a fence', async () => {
    const diagram = 'x\n```mermaid\nflowchart TD\nsubgraph S\nA -> B\nend\n';

    const result = await tidyMermaid({ diagram, path: 'doc.md' });

    expect(result.text).toBe(
      'x\n```mermaid\nflowchart TD\n    subgraph S\n        A --> B\n    end\n```\n',
    );
    expect(applyFormatChanges(diagram, result.changes)).toBe(result.text);
  });

  it('is fixMermaid then formatMermaid', async () => {
    const config: MermaidLintConfig = {
      fences: ['tilde'],
      fmt: { indent: 'tab' },
    };
    const input = { diagram: MESSY_ARROWS_MD, path: 'doc.md' };
    const { fixed } = await fixMermaid(input, config);

    const result = await tidyMermaid(input, config);

    expect(result.text).toBe(
      formatMermaid({ ...input, diagram: fixed }, config).formatted,
    );
  });

  it('takes indent from the input, then the config', async () => {
    const two = await tidyMermaid({ diagram: MESSY_ARROWS, indent: 2 });
    const tab = await tidyMermaid(
      { diagram: MESSY_ARROWS },
      { fmt: { indent: 'tab' } },
    );

    expect(two.text).toBe('flowchart TD\n  subgraph S\n    A --> B\n  end\n');
    expect(tab.text).toBe('flowchart TD\n\tsubgraph S\n\t\tA --> B\n\tend\n');
  });

  it('still fixes a block it leaves unformatted, and lists it', async () => {
    const diagram = 'flowchart TD\nA -> B\nend\n';

    const result = await tidyMermaid({ diagram, path: 'f.mmd' });

    expect(result.text).toBe('flowchart TD\nA --> B\nend\n');
    expect(result.skipped).toMatchObject([
      { line: 1, reason: 'unbalanced-blocks' },
    ]);
  });

  it('leaves to the verdict what it cannot fix, under strict', async () => {
    const broken = await tidyMermaid({ diagram: BROKEN });
    expect(broken.validation.ok).toBe(false);

    const loop = 'flowchart LR\n  A -> A\n';
    expect((await tidyMermaid({ diagram: loop })).validation.ok).toBe(true);
    expect(
      (await tidyMermaid({ diagram: loop, strict: true })).validation.ok,
    ).toBe(false);
  });

  it('returns the input unchanged when there is nothing to do', async () => {
    const diagram = 'flowchart LR\n    A --> B\n';

    const result = await tidyMermaid({ diagram });

    expect(result).toMatchObject({
      text: diagram,
      changed: false,
      changes: [],
    });
  });
});

describe('tidy_mermaid parity with mermaid-lint fix', () => {
  async function callTidy(cwd: string, args: Record<string, unknown>) {
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'tidy_mermaid',
      arguments: args,
    });
    return response.structuredContent as TidyResult & { config?: string };
  }

  const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
  it.each([
    ['a .mmd flowchart', undefined, MESSY_ARROWS, 'flow.mmd'],
    ['a .mmd sequence diagram', undefined, COLONS, 'seq.mmd'],
    ['Markdown with both fence styles', undefined, MESSY_ARROWS_MD, 'doc.md'],
    ['an unclosed fence', undefined, `${md(MESSY)}\n${UNCLOSED}`, 'doc.md'],
    [
      'fences: ["backtick"]',
      { fences: ['backtick'] },
      MESSY_ARROWS_MD,
      'doc.md',
    ],
    ['fences: ["tilde"]', { fences: ['tilde'] }, MESSY_ARROWS_MD, 'doc.md'],
    ['fmt.indent: 2', { fmt: { indent: 2 } }, MESSY_ARROWS, 'flow.mmd'],
    [
      'fmt.indent: "tab"',
      { fmt: { indent: 'tab' } },
      MESSY_ARROWS_MD,
      'doc.md',
    ],
    ['a tidy diagram', undefined, 'flowchart LR\n    A --> B\n', 'ok.mmd'],
    ['an unfixable diagram', undefined, BROKEN, 'broken.mmd'],
    [
      'a block it leaves unformatted',
      undefined,
      `${MESSY_ARROWS_MD}\n${md('graph TD\nA -> B\nend\n')}`,
      'doc.md',
    ],
  ])('writes what the CLI writes for %s', async (_, config, source, name) => {
    const cwd = project(config);
    const expected = cliFixRun(cwd, source, name);

    const result = await callTidy(cwd, { diagram: source, path: name });

    expect(result.text).toBe(expected.text);
    expect(result.changed).toBe(expected.text !== source);
    expect(applyFormatChanges(source, result.changes)).toBe(expected.text);
    expect(result.changes.length > 0).toBe(result.changed);
    expect(
      result.skipped.map(({ line, message }) => ({ line, message })),
    ).toEqual(expected.skipped);
  });

  it.each([
    [2, ['--indent', '2']],
    ['tab', ['--indent', 'tab']],
  ] as const)(
    'writes what the CLI writes with indent %s',
    async (indent, flags) => {
      const cwd = project({ fmt: { indent: 8 } });
      const expected = cliFixRun(cwd, MESSY_ARROWS_MD, 'doc.md', [...flags]);

      const result = await callTidy(cwd, {
        diagram: MESSY_ARROWS_MD,
        path: 'doc.md',
        indent,
      });

      expect(result.text).toBe(expected.text);
    },
  );

  it('writes what the CLI writes in the package path points into', async () => {
    const root = project();
    const pkg = join(root, 'packages', 'docs');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, '.mermaidlintrc.json'),
      JSON.stringify({ fences: ['backtick'], fmt: { indent: 2 } }),
    );
    const expected = cliFixRun(pkg, MESSY_ARROWS_MD, 'README.md');

    const result = await callTidy(root, {
      diagram: MESSY_ARROWS_MD,
      path: 'packages/docs/README.md',
    });

    expect(result.text).toBe(expected.text);
    expect(result.config).toBe(join(pkg, '.mermaidlintrc.json'));
  });

  it('treats a bare diagram with no path as the CLI treats a .mmd file', async () => {
    const cwd = project({ fmt: { indent: 2 } });

    const result = await callTidy(cwd, { diagram: MESSY_ARROWS });

    expect(result.text).toBe(cliFixRun(cwd, MESSY_ARROWS, 'diagram.mmd').text);
  });

  it('leaves text that passes mermaid-lint check', async () => {
    const cwd = project();
    const { text } = await callTidy(cwd, {
      diagram: MESSY_ARROWS_MD,
      path: 'doc.md',
    });
    const file = join(cwd, 'doc.md');
    writeFileSync(file, text);

    const { status } = spawnSync(process.execPath, [CLI_BIN, 'check', file], {
      cwd,
      encoding: 'utf8',
    });

    expect(status).toBe(0);
  });
});

describe('MCP server tidy_mermaid', () => {
  it('is listed as a read-only tool with typed input and output', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'tidy_mermaid');
    if (!tool) throw new Error('tidy_mermaid is not listed');

    expect(tool.inputSchema.required).toEqual(['diagram']);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
      'diagram',
      'path',
      'indent',
      'strict',
    ]);
    expect(Object.keys(tool.outputSchema?.properties ?? {})).toEqual([
      'text',
      'changed',
      'changes',
      'skipped',
      'validation',
      'config',
    ]);
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('returns the result as structured content and as JSON text', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: MESSY_ARROWS },
    });

    const expected = await tidyMermaid({ diagram: MESSY_ARROWS });
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(expected);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(JSON.parse(text)).toEqual(expected);
  });

  it('is pointed to by the instructions and the other tools', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const describe = (name: string) =>
      tools.find((t) => t.name === name)?.description;

    expect(client.getInstructions()).toMatch(/tidy_mermaid[^.]*in one call/);
    expect(describe('fix_mermaid')).toContain('tidy_mermaid');
    expect(describe('validate_mermaid')).toContain('tidy_mermaid');
    expect(FORMAT_HINT).toContain('tidy_mermaid');
  });

  it('applies the project config and names it', async () => {
    const cwd = project({
      rules: { 'no-self-loop': 'error' },
      fmt: { indent: 2 },
    });
    const client = await connect(cwd);
    const response = await client.callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: 'flowchart LR\nsubgraph S\nA -> A\nend\n' },
    });

    expect(response.structuredContent).toMatchObject({
      text: 'flowchart LR\n  subgraph S\n    A --> A\n  end\n',
      validation: { ok: false, errors: [{ ruleId: 'no-self-loop' }] },
      config: join(cwd, '.mermaidlintrc.json'),
    });
  });

  it('fails the call on an invalid config, as validate_mermaid does', async () => {
    const client = await connect(project({ fmt: { indent: 0 } }));
    const response = await client.callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: ARROWS },
    });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain('fmt.indent must be');
  });

  it('rejects an indent out of range', async () => {
    const client = await connect();
    const response = await client.callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: MESSY, indent: 0 },
    });
    expect(response.isError).toBe(true);
  });

  it('does not run a JavaScript config unless allowed', async () => {
    const { cwd, file, ran } = jsProject();
    const refused = await (await connect(cwd)).callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: ARROWS },
    });
    expect(refused.isError).toBe(true);
    expect(existsSync(ran)).toBe(false);

    const allowed = await (await connect(cwd, true)).callTool({
      name: 'tidy_mermaid',
      arguments: { diagram: ARROWS },
    });
    expect(allowed.structuredContent).toMatchObject({ config: file });
  });

  it('is served by the bin over stdio', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MCP_BIN],
        cwd: project(),
      }),
    );
    try {
      const response = await client.callTool({
        name: 'tidy_mermaid',
        arguments: { diagram: MESSY_ARROWS },
      });
      expect(response.structuredContent).toMatchObject({
        text: 'flowchart TD\n    subgraph S\n        A --> B\n    end\n',
        changed: true,
      });
    } finally {
      await client.close();
    }
  });
});

describe('MCP server rule resources', () => {
  it('lists the index and one resource per rule, in order', async () => {
    const client = await connect();
    const { resources } = await client.listResources();

    expect(resources.map((r) => r.uri)).toEqual([
      'mermaid-lint://rules',
      ...ALL_RULE_IDS.map((id) => `mermaid-lint://rules/${id}`),
    ]);
    for (const resource of resources) {
      expect(resource.mimeType).toBe('text/markdown');
    }
    const [, first] = resources;
    expect(first).toMatchObject({
      name: ALL_RULE_IDS[0],
      description: explainRule(ALL_RULE_IDS[0]).description,
    });

    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual([
      'mermaid-lint://rules/{+ruleId}',
    ]);
  });

  it("reads one rule as Markdown, from core's explainRule data", async () => {
    const client = await connect();
    const ruleId = 'no-self-loop';
    const { defaultSeverity, docsScope, description, examples, docsUrl } =
      explainRule(ruleId);
    const { contents } = await client.readResource({
      uri: `mermaid-lint://rules/${ruleId}`,
    });

    expect(contents).toHaveLength(1);
    const [content] = contents;
    expect(content).toMatchObject({
      uri: `mermaid-lint://rules/${ruleId}`,
      mimeType: 'text/markdown',
    });
    const text = String(content.text);
    expect(text).toMatch(new RegExp(`^# ${ruleId}\n`));
    expect(text).toContain(`Default severity: \`${defaultSeverity}\``);
    expect(text).toContain(`Diagram types: ${docsScope}`);
    expect(text).toContain(`${description}.`);
    expect(text).toContain(`Docs: ${docsUrl}`);
    expect(text).toContain(
      `## Incorrect\n\n\`\`\`mermaid\n${examples.incorrect}\n\`\`\``,
    );
    expect(text).toContain(
      `## Correct\n\n\`\`\`mermaid\n${examples.correct}\n\`\`\``,
    );
  });

  it('gives one default severity, with no mermaid major', async () => {
    const client = await connect();
    const read = async (uri: string) =>
      String((await client.readResource({ uri })).contents[0].text);

    expect(await read('mermaid-lint://rules/duplicate-ids')).toContain(
      '- Default severity: `error`\n',
    );
    expect(await read('mermaid-lint://rules/no-orphan-nodes')).toContain(
      '- Default severity: `off`\n',
    );
    expect(await read('mermaid-lint://rules')).not.toContain('by default on');
  });

  it('fails to read a removed rule, saying when and why it was removed', async () => {
    const client = await connect();
    await expect(
      client.readResource({ uri: 'mermaid-lint://rules/venn-no-sets' }),
    ).rejects.toThrow(
      /rule "venn-no-sets" was removed in 0\.84\.0 because mermaid warns about a diagram with no sets itself; `mermaid\/VENN_EMPTY` reports it now\./,
    );
    const index = String(
      (await client.readResource({ uri: 'mermaid-lint://rules' })).contents[0]
        .text,
    );
    expect(index).not.toContain('venn-no-sets');
  });

  it('reads the index, linking every rule', async () => {
    const client = await connect();
    const { contents } = await client.readResource({
      uri: 'mermaid-lint://rules',
    });
    const text = String(contents[0].text);

    expect(text).toMatch(/^# mermaid-lint rules\n/);
    for (const ruleId of ALL_RULE_IDS) {
      const { defaultSeverity, description } = explainRule(ruleId);
      expect(text).toContain(
        `- [${ruleId}](mermaid-lint://rules/${ruleId}) (\`${defaultSeverity}\`;`,
      );
      expect(text).toContain(`${description}.\n`);
    }
  });

  it('reads a mermaid 13 warning code, whose id holds a slash', async () => {
    const client = await connect();
    const uri = 'mermaid-lint://rules/mermaid/STYLE_UNKNOWN_NODE';
    const { contents } = await client.readResource({ uri });

    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri, mimeType: 'text/markdown' });
    const text = String(contents[0].text);
    expect(text).toMatch(/^# mermaid-warnings\n/);
    expect(text).toContain(
      '`mermaid/STYLE_UNKNOWN_NODE` is a mermaid 13 warning code, one of the codes the rule `mermaid-warnings` reports.',
    );
    expect(text).toContain(`Docs: ${explainRule('mermaid-warnings').docsUrl}`);
  });

  it('fails to read a malformed warning code as it does an unknown rule', async () => {
    const client = await connect();
    await expect(
      client.readResource({ uri: 'mermaid-lint://rules/mermaid/foo' }),
    ).rejects.toThrow(/unknown rule id "mermaid\/foo"/);
  });

  it('still reads an ordinary rule id through the template', async () => {
    const client = await connect();
    const { contents } = await client.readResource({
      uri: 'mermaid-lint://rules/duplicate-ids',
    });
    expect(String(contents[0].text)).toMatch(/^# duplicate-ids\n/);
  });

  it('fails to read an unknown rule, naming the valid ids', async () => {
    const client = await connect();
    await expect(
      client.readResource({ uri: 'mermaid-lint://rules/no-such-rule' }),
    ).rejects.toThrow(/unknown rule id "no-such-rule"/);
  });

  it('completes rule ids in the template', async () => {
    const client = await connect();
    const { completion } = await client.complete({
      ref: { type: 'ref/resource', uri: 'mermaid-lint://rules/{+ruleId}' },
      argument: { name: 'ruleId', value: 'no-self' },
    });
    expect(completion.values).toEqual(
      ALL_RULE_IDS.filter((id) => id.startsWith('no-self')),
    );
    expect(completion.values).toContain('no-self-loop');
  });
});

describe('MCP server tidy_diagram prompt', () => {
  async function prompt(args: Record<string, string>): Promise<string> {
    const client = await connect();
    const { messages } = await client.getPrompt({
      name: 'tidy_diagram',
      arguments: args,
    });
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    const { content } = messages[0];
    if (content.type !== 'text') throw new Error('expected a text message');
    return content.text;
  }

  it('lists tidy_diagram with optional diagram and path arguments', async () => {
    const client = await connect();
    const { prompts } = await client.listPrompts();

    expect(prompts.map((p) => p.name)).toEqual(['tidy_diagram']);
    expect(prompts[0].arguments).toEqual([
      expect.objectContaining({ name: 'diagram', required: false }),
      expect.objectContaining({ name: 'path', required: false }),
    ]);
  });

  it('points at tidy_mermaid and stops only on ok and formatted', async () => {
    const text = await prompt({ diagram: MESSY_ARROWS });

    expect(text).toContain('tidy_mermaid');
    expect(text).toContain('validate_mermaid');
    expect(text).toContain('`ok: true` and `formatted: true`');
    expect(text).toContain('mermaid-lint://rules/<ruleId>');
    expect(text.endsWith(`\`\`\`text\n${MESSY_ARROWS}\`\`\`\n`)).toBe(true);
  });

  it('fences Markdown with a longer fence than its own', async () => {
    const markdown = '# Doc\n\n```mermaid\nflowchart LR\n  A -> B\n```\n';
    const text = await prompt({ diagram: markdown, path: 'docs/a.md' });

    expect(text).toContain('`path` set to `docs/a.md`');
    expect(text).toContain('Save the final text to `docs/a.md`');
    expect(text.endsWith(`\`\`\`\`text\n${markdown}\`\`\`\`\n`)).toBe(true);
  });

  it('asks the model to read the file when given only a path', async () => {
    const text = await prompt({ path: 'docs/flow.mmd' });

    expect(text).toContain('the Mermaid diagrams in `docs/flow.mmd`');
    expect(text).toContain("read the file's whole text first");
    expect(text).not.toContain('```');
  });
});
