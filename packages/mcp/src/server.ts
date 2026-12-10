import { readFileSync } from 'node:fs';
import {
  JavaScriptConfigError,
  findConfig,
  validateConfig,
} from '@mermaid-lint/core';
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
 * Options for {@link createServer}.
 *
 * @public
 */
export interface ServerOptions {
  /**
   * Directory the search for a mermaid-lint config starts from, walking up.
   * Defaults to the process cwd, which is the project root when an agent
   * launches the server.
   */
  cwd?: string;
  /**
   * Whether a JavaScript config (`mermaid-lint.config.js`, `.mermaidlintrc.js`,
   * …) may be imported, which runs it inside the server process. Defaults to
   * `false`: a server is typically registered once and then started in
   * whatever project an agent is opened in, including ones the user has not
   * decided to run code from. While `false`, a call in a project whose config
   * is JavaScript fails with a tool error rather than ignoring the config.
   * The `mermaid-lint-mcp` bin sets it with `--allow-js-config`.
   */
  allowJsConfig?: boolean;
}

/**
 * Build an MCP server exposing the `validate_mermaid` tool. Connect it to a
 * transport to serve it; the `mermaid-lint-mcp` bin does so over stdio.
 *
 * Each call looks the project's config up again, so an edit to it applies to
 * the next call without a restart (but see core's `findConfig` for JavaScript
 * configs).
 *
 * @param options - Where to look for the project's config, and whether a
 *   JavaScript one may be run.
 * @returns A server with the tool registered, not yet connected.
 * @public
 */
export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: '@mermaid-lint/mcp', version });

  server.registerTool(
    'validate_mermaid',
    {
      title: 'Validate Mermaid',
      description:
        'Check whether Mermaid diagram source is valid. Runs the same engine as the mermaid-lint CLI, with mermaid.js itself as the authority on syntax, and applies the mermaid-lint config of the project when there is one. Call it on every Mermaid diagram you write or edit, before showing or saving it. Returns `ok`, plus `errors` (syntax errors and failing semantic rules) and `warnings` (the diagram parses but likely renders wrong), each with a line, column, rule and message. Fix what is reported and call again until `ok` is true.',
      inputSchema: {
        diagram: z
          .string()
          .describe(
            'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks. Reported lines are lines of this text.',
          ),
        strict: z
          .boolean()
          .optional()
          .describe(
            "Treat warnings as failures. Defaults to the project config's `strict`, else false.",
          ),
      },
      outputSchema: {
        ok: z
          .boolean()
          .describe('True when there are no errors (or warnings, if strict).'),
        errors: z.array(diagnosticSchema),
        warnings: z.array(diagnosticSchema),
        config: z
          .string()
          .optional()
          .describe(
            'Path of the mermaid-lint config that was applied. Absent when the built-in defaults were used.',
          ),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ diagram, strict }) => {
      // A config that cannot be read or used fails the call, as it fails the
      // CLI (exit 2): falling back to the defaults would hand back a verdict
      // the project's own lint run does not agree with. The SDK reports a
      // throw from here as a tool error carrying the message.
      const found = await findConfig(options.cwd, {
        javascript: options.allowJsConfig === true,
      }).catch((err: unknown) => {
        if (err instanceof JavaScriptConfigError) {
          throw new Error(
            `config error: ${err.path} is a JavaScript config, which this server does not run unless it is started with --allow-js-config. Ask the user to add that flag to the server's arguments in their MCP client config if they trust this project, or to use a JSON config.`,
          );
        }
        throw new Error(
          `config error: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      const problem = found && validateConfig(found.config);
      if (found && problem !== undefined) {
        throw new Error(`config error: ${problem} (${found.path})`);
      }
      const result = {
        ...(await validateMermaid({ diagram, strict }, found?.config)),
        ...(found && { config: found.path }),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );

  return server;
}
