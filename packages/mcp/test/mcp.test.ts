import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { lintMarkdown } from '@mermaid-lint/core';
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

async function connect(): Promise<Client> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([
    createServer().connect(serverTransport),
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

describe('mermaid-lint-mcp bin', () => {
  it('serves validate_mermaid over stdio', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [MCP_BIN],
      }),
    );
    try {
      const response = await client.callTool({
        name: 'validate_mermaid',
        arguments: { diagram: VALID },
      });

      expect(response.structuredContent).toEqual({
        ok: true,
        errors: [],
        warnings: [],
      });
    } finally {
      await client.close();
    }
  });
});
