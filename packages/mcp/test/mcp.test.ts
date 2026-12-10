import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type MermaidLintConfig, lintMarkdown } from '@mermaid-lint/core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';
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

const MCP_BIN = resolve(import.meta.dirname, '../dist/bin.js');
const CLI_BIN = resolve(import.meta.dirname, '../../cli/dist/cli.js');

describe('validateMermaid', () => {
  it('accepts a valid diagram', async () => {
    expect(await validateMermaid({ diagram: VALID })).toEqual({
      ok: true,
      errors: [],
      warnings: [],
    });
  });

  it('reports a syntax error with its position, rule and severity', async () => {
    const result = await validateMermaid({ diagram: BROKEN });

    expect(result.ok).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      line: 2,
      column: 4,
      ruleId: 'mermaid',
      severity: 'error',
    });
    expect(result.errors[0].message).toContain('found the end of the diagram');
    expect(result.errors[0].raw).toContain('Parse error on line 2');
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
      message: 'sequence message is missing a colon',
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
  it('raises a rule the config sets to error', async () => {
    const result = await validateMermaid(
      { diagram: SELF_LOOP },
      { rules: { 'no-self-loop': 'error' } },
    );

    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.ruleId)).toEqual(['no-self-loop']);
    expect(result.warnings).toEqual([]);
  });

  it('drops a rule the config turns off', async () => {
    const result = await validateMermaid(
      { diagram: DUPLICATE_IDS },
      { rules: { 'duplicate-ids': 'off' } },
    );

    expect(result).toEqual({ ok: true, errors: [], warnings: [] });
  });

  it('runs no semantic rule under semantic: false', async () => {
    const result = await validateMermaid(
      { diagram: DUPLICATE_IDS },
      // `semantic: false` wins over `rules`, as it does in the CLI.
      { semantic: false, rules: { 'no-self-loop': 'error' } },
    );

    expect(result).toEqual({ ok: true, errors: [], warnings: [] });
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
    ).toEqual({ ok: true, errors: [], warnings: [] });
  });
});

/** What `mermaid-lint --format json` says about one `.mmd` file in `cwd`. */
function cliVerdict(cwd: string, source: string) {
  const file = join(cwd, 'diagram.mmd');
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
      syntax.map(({ line, column, message }) => ({
        line,
        col: column,
        message,
      })),
    ).toEqual(
      diagram.error
        ? [
            {
              line: diagram.error.line,
              col: diagram.error.col,
              message: diagram.error.message,
            },
          ]
        : [],
    );
    const semantic = [...result.errors, ...result.warnings].filter(
      (d) => d.ruleId !== 'mermaid',
    );
    expect(
      semantic.map(({ ruleId, message, line, severity }) => ({
        rule: ruleId,
        message,
        line,
        // The CLI's JSON spells severity as the rule config does.
        severity: severity === 'warning' ? 'warn' : severity,
      })),
    ).toEqual(diagram.warnings);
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

    expect(tools.map((tool) => tool.name)).toEqual(['validate_mermaid']);
    const [tool] = tools;
    expect(tool.inputSchema.required).toEqual(['diagram']);
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
      'diagram',
      'strict',
    ]);
    expect(Object.keys(tool.outputSchema?.properties ?? {})).toEqual([
      'ok',
      'errors',
      'warnings',
      'config',
    ]);
    expect(tool.outputSchema?.required).toEqual(['ok', 'errors', 'warnings']);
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

    const expected = await validateMermaid({ diagram: BROKEN });
    expect(response.structuredContent).toEqual(expected);
    // An invalid diagram is a successful validation, not a failed tool call.
    expect(response.isError).toBeFalsy();
    const content = response.content as Array<{ type: string; text: string }>;
    expect(content).toHaveLength(1);
    expect(content[0].type).toBe('text');
    expect(JSON.parse(content[0].text)).toEqual(expected);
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

  it('fails the call on a config that cannot be parsed', async () => {
    const cwd = project();
    writeFileSync(join(cwd, '.mermaidlintrc.json'), '{ not json');
    const response = await call(cwd, { diagram: VALID });

    expect(response.isError).toBe(true);
    const [{ text }] = response.content as Array<{ text: string }>;
    expect(text).toContain('config error: ');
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
    expect(
      [...result.errors, ...result.warnings].map(({ ruleId, severity }) => ({
        rule: ruleId,
        severity: severity === 'warning' ? 'warn' : severity,
      })),
    ).toEqual(
      diagram.warnings.map(
        ({ rule, severity }: { rule: string; severity: string }) => ({
          rule,
          severity,
        }),
      ),
    );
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
