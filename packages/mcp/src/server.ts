import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { validateMermaid } from './validate.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

const diagnosticSchema = z.object({
  line: z.number().describe('1-indexed line in the text that was passed in.'),
  column: z.number().describe('1-indexed column.'),
  message: z.string().describe('What is wrong, in plain words.'),
  ruleId: z
    .string()
    .describe(
      '"mermaid" for a syntax error, otherwise the semantic rule that fired.',
    ),
  severity: z.enum(['error', 'warning']),
  raw: z
    .string()
    .optional()
    .describe("mermaid.js's own parser message, for syntax errors."),
  suggestion: z
    .string()
    .optional()
    .describe('The offending source line, corrected, when one fix is certain.'),
  fixable: z
    .boolean()
    .optional()
    .describe('True when `mermaid-lint --fix` writes exactly `suggestion`.'),
});

/**
 * Build an MCP server exposing the `validate_mermaid` tool. Connect it to a
 * transport to serve it; the `mermaid-lint-mcp` bin does so over stdio.
 *
 * @returns A server with the tool registered, not yet connected.
 * @public
 */
export function createServer(): McpServer {
  const server = new McpServer({ name: '@mermaid-lint/mcp', version });

  server.registerTool(
    'validate_mermaid',
    {
      title: 'Validate Mermaid',
      description:
        'Check whether Mermaid diagram source is valid. Runs the same engine as the mermaid-lint CLI, with mermaid.js itself as the authority on syntax. Call it on every Mermaid diagram you write or edit, before showing or saving it. Returns `ok`, plus `errors` (syntax errors and failing semantic rules) and `warnings` (the diagram parses but likely renders wrong), each with a line, column, rule and message. Fix what is reported and call again until `ok` is true.',
      inputSchema: {
        diagram: z
          .string()
          .describe(
            'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks. Reported lines are lines of this text.',
          ),
        strict: z
          .boolean()
          .optional()
          .describe('Treat warnings as failures. Defaults to false.'),
      },
      outputSchema: {
        ok: z
          .boolean()
          .describe('True when there are no errors (or warnings, if strict).'),
        errors: z.array(diagnosticSchema),
        warnings: z.array(diagnosticSchema),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ diagram, strict }) => {
      const result = await validateMermaid({ diagram, strict });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: { ...result },
      };
    },
  );

  return server;
}
