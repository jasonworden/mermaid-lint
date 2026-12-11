import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Diagnostic, lintDocument } from '@mermaid-lint/core';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

/** Resolve this package's version from source or from `dist/` at runtime. */
function packageVersion(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    try {
      const pkg = JSON.parse(
        readFileSync(join(dir, 'package.json'), 'utf8'),
      ) as { name?: string; version?: string };
      if (pkg.name === '@mermaid-lint/mcp' && pkg.version !== undefined) {
        return pkg.version;
      }
    } catch {
      // Not this directory's package.json: keep climbing.
    }
    const parent = dirname(dir);
    if (parent === dir)
      throw new Error('cannot find @mermaid-lint/mcp package.json');
    dir = parent;
  }
}

const version = packageVersion();

/** One finding from {@link validateMermaid}, positioned in the diagram body. */
export interface MermaidIssue {
  /** `'mermaid'` for a syntax error, otherwise the semantic rule id. */
  ruleId: string;
  /** Human-readable explanation of the defect. */
  message: string;
  /** 1-indexed line within the supplied diagram source. */
  line: number;
  /** 1-indexed column within the supplied diagram source. */
  column: number;
}

/** Result returned by the `validate_mermaid` tool. */
export interface ValidateMermaidResult {
  /** True when the diagram has no errors. Warnings do not affect this. */
  ok: boolean;
  /** Syntax errors and `error`-severity findings. */
  errors: MermaidIssue[];
  /** `warn`-severity findings. */
  warnings: MermaidIssue[];
}

const issueSchema = z.object({
  ruleId: z.string(),
  message: z.string(),
  line: z.number().int(),
  column: z.number().int(),
});

export const validateMermaidInputSchema = z.object({
  diagram: z
    .string()
    .describe(
      'Raw Mermaid diagram source, without Markdown fences or a `mermaid` language tag.',
    ),
});

export const validateMermaidOutputSchema = z.object({
  ok: z.boolean(),
  errors: z.array(issueSchema),
  warnings: z.array(issueSchema),
});

function toIssue(diagnostic: Diagnostic): MermaidIssue {
  return {
    ruleId: diagnostic.ruleId,
    message: diagnostic.message,
    line: diagnostic.line,
    column: diagnostic.column,
  };
}

/**
 * Validate a raw Mermaid diagram through core's authoritative parser.
 *
 * The input is the diagram body only (no ```` ```mermaid ```` fence), so it is
 * validated as a whole `.mmd` document: line and column numbers in the result
 * refer to the string the caller passed. Both parser errors and semantic
 * findings are reported; `ok` is false only for errors, matching the repo's
 * treatment of semantic findings as advisory by default.
 */
export async function validateMermaid(
  diagram: string,
): Promise<ValidateMermaidResult> {
  const { blocks, document } = await lintDocument('diagram.mmd', diagram);
  const diagnostics: Diagnostic[] = [
    ...blocks.flatMap((block) => block.diagnostics),
    ...document,
  ];
  const errors: MermaidIssue[] = [];
  const warnings: MermaidIssue[] = [];
  for (const diagnostic of diagnostics) {
    (diagnostic.severity === 'error' ? errors : warnings).push(
      toIssue(diagnostic),
    );
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Build an MCP server exposing the `validate_mermaid` tool.
 *
 * The tool takes `{ diagram: string }` and returns `{ ok, errors, warnings }`
 * both as structured content and as JSON text, so clients that do not support
 * structured tool results still get the full result.
 */
export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'mermaid-lint', version },
    { capabilities: { tools: {} } },
  );
  server.registerTool(
    'validate_mermaid',
    {
      title: 'Validate a Mermaid diagram',
      description:
        'Validate raw Mermaid diagram source with the authoritative mermaid.js parser and mermaid-lint semantic rules. Pass the diagram body only, without Markdown fences. Returns { ok, errors, warnings } with 1-indexed positions in the supplied diagram.',
      inputSchema: validateMermaidInputSchema,
      outputSchema: validateMermaidOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ diagram }) => {
      const result = await validateMermaid(diagram);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );
  return server;
}

/** Serve the `validate_mermaid` tool over stdin/stdout (MCP stdio transport). */
export function runMcpServer(): void {
  serveStdio(() => createMcpServer());
}
