import { readFileSync, realpathSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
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
 * A directory with its symlinks resolved, as far as it exists: the part that
 * is not on disk yet is kept as written.
 */
function realDirectory(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    const parent = dirname(dir);
    return parent === dir ? dir : join(realDirectory(parent), basename(dir));
  }
}

/** Whether `dir` is `root` or lies beneath it, once symlinks are resolved. */
function isWithin(root: string, dir: string): boolean {
  const rel = relative(realDirectory(root), realDirectory(dir));
  return !(rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

/**
 * Options for {@link createServer}.
 *
 * @public
 */
export interface ServerOptions {
  /**
   * Directory the search for a mermaid-lint config starts from, walking up,
   * for a call that gives no `path`; a relative `path` is resolved against
   * it. Defaults to the process cwd, which is the project root when an agent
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
   *
   * It covers the project the server runs in, and no more: a call whose
   * `path` lies outside `cwd` never runs a JavaScript config, whatever this
   * is set to, because the caller chooses `path` and the user did not.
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
        'Check whether Mermaid diagram source is valid. Runs the same engine as the mermaid-lint CLI, with mermaid.js itself as the authority on syntax, and applies the mermaid-lint config of the project when there is one. Call it on every Mermaid diagram you write or edit, before showing or saving it, and pass `path` when the diagram belongs in a file. Returns `ok`, plus `errors` (syntax errors and failing semantic rules) and `warnings` (the diagram parses but likely renders wrong), each with a line, column, rule and message, and `diagramCount` and `diagrams`, which say what was checked. Fix what is reported and call again until `ok` is true. If `diagramCount` is 0, no diagram was found in the text and `ok` means nothing: check the fences and `path`.',
      inputSchema: {
        diagram: z
          .string()
          .describe(
            'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks. Reported lines are lines of this text.',
          ),
        path: z
          .string()
          .min(1)
          .optional()
          .describe(
            "The file the text is from or will be written to, absolute or relative to the directory the server was started in. The project config is looked up from this file's directory, and the extension decides how the text is read: `.mmd` is one whole diagram, anything else is Markdown, where only fenced ```mermaid blocks are checked. The file is not read and need not exist. A JavaScript config is never run for a path outside the server's directory. Without it, the config is looked up from the server's directory and the text is Markdown if it contains a fenced ```mermaid block.",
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
        diagramCount: z
          .number()
          .describe(
            'How many diagrams were checked. 0 means the text was read as Markdown and no mermaid block was recognized in it, so `ok` says nothing about any diagram.',
          ),
        diagrams: z
          .array(
            z.object({
              type: z
                .string()
                .describe(
                  'Detected diagram type: the keyword the diagram opens with, such as "flowchart" or "sequenceDiagram"; "unknown" when the diagram is empty or its fence is never closed.',
                ),
              line: z
                .number()
                .describe(
                  '1-indexed line of the text that was passed in where the diagram starts: its opening fence in Markdown, 1 for a bare diagram.',
                ),
            }),
          )
          .describe('Each diagram that was checked, in order.'),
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
    async ({ diagram, path, strict }) => {
      // The file is only a place: where its package's config would be found
      // and what kind of file it is. It is never opened, and may lie outside
      // the directory the server was started in.
      const cwd = options.cwd ?? process.cwd();
      // Symlinks are resolved before the search, so it walks up through the
      // directories the file really lives in. A walk up the path as written
      // could pass through directories the check below never saw.
      const searchFrom =
        path === undefined
          ? options.cwd
          : realDirectory(dirname(resolve(cwd, path)));
      // `--allow-js-config` is the user trusting the project the server was
      // started in. `path` is chosen by the caller, possibly on the word of
      // text it read, so it must not stretch that trust to any directory on
      // disk: outside the server's directory a JavaScript config is refused
      // as if the flag were not set.
      const outside = searchFrom !== undefined && !isWithin(cwd, searchFrom);
      // A config that cannot be read or used fails the call, as it fails the
      // CLI (exit 2): falling back to the defaults would hand back a verdict
      // the project's own lint run does not agree with. The SDK reports a
      // throw from here as a tool error carrying the message.
      const found = await findConfig(searchFrom, {
        javascript: options.allowJsConfig === true && !outside,
      }).catch((err: unknown) => {
        if (err instanceof JavaScriptConfigError && options.allowJsConfig) {
          throw new Error(
            `config error: ${err.path} is a JavaScript config, and \`path\` is outside the directory the server was started in. --allow-js-config only covers configs reached from inside that directory. Ask the user to start the server in that project, or to use a JSON config there.`,
          );
        }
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
        ...(await validateMermaid({ diagram, path, strict }, found?.config)),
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
