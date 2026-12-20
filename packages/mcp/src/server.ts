import { readFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  type FormatSkipReason,
  getEngineVersions,
} from '@mermaid-lint/core';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { loadProjectConfig } from './config.js';
import { explainRules } from './explain.js';
import { fixMermaid } from './fix.js';
import { formatMermaid, formatStatus } from './format.js';
import { TIDY_PROMPT_NAME, tidyPromptText } from './prompt.js';
import {
  RULES_INDEX_URI,
  RULE_URI_TEMPLATE,
  ruleDocument,
  ruleUri,
  rulesIndexDocument,
} from './resources.js';
import { tidyMermaid } from './tidy.js';
import { validateMermaid } from './validate.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

/**
 * The longest `diagram` a tool accepts, in UTF-16 code units (JavaScript
 * string length): about 1 MB of ASCII. Every call runs mermaid.js in the
 * server's own process on whatever text the client sends, so a size the
 * repository's own Markdown never comes near is refused before any parsing,
 * rather than tying the server up. The prompt's `diagram` argument is not
 * capped: it is only placed in the prompt's text, never parsed.
 * @public
 */
export const MAX_DIAGRAM_LENGTH = 1_000_000;

const diagramText = z
  .string()
  .max(
    MAX_DIAGRAM_LENGTH,
    `diagram is longer than ${MAX_DIAGRAM_LENGTH} characters, the most this server accepts. Pass one diagram or one Markdown file at a time.`,
  );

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
  code: z
    .string()
    .optional()
    .describe(
      "mermaid's own code for a syntax error's defect, such as `UNCLOSED` or `UNKNOWN_DIRECTION`.",
    ),
  endLine: z
    .number()
    .optional()
    .describe(
      "1-indexed line where a syntax error's offending text ends, when mermaid names a range.",
    ),
  endColumn: z
    .number()
    .optional()
    .describe('1-indexed column just past the end of that text.'),
  related: z
    .array(
      z.object({
        line: z.number().describe('1-indexed line in the text passed in.'),
        column: z.number().describe('1-indexed column.'),
        message: z.string().describe('What is at this place, in one sentence.'),
      }),
    )
    .optional()
    .describe(
      'Other places that explain the finding, such as where a repeated name was first declared. Only a mermaid warning (`mermaid/<CODE>`) has any.',
    ),
});

/** A validate_mermaid verdict, as fix_mermaid and tidy_mermaid return it. */
const validationSchema = z.object({
  ok: z.boolean(),
  errors: z.array(diagnosticSchema),
  warnings: z.array(diagnosticSchema),
  diagramCount: z.number(),
  diagrams: z.array(z.object({ type: z.string(), line: z.number() })),
});

/**
 * `changes` as format_mermaid and tidy_mermaid report them: `result` names
 * the field that holds the whole new text, and `runs` says how the changes
 * are grouped.
 */
const formatChangesSchema = (result: string, runs: string) =>
  z
    .array(
      z.object({
        startLine: z
          .number()
          .int()
          .describe('1-based first changed line of the input.'),
        endLine: z
          .number()
          .int()
          .describe('1-based last changed line of the input, inclusive.'),
        formattedStartLine: z
          .number()
          .int()
          .describe(
            `1-based line of \`${result}\` where the run begins, even when \`lines\` is empty.`,
          ),
        lines: z
          .array(z.string())
          .describe(
            `The lines that replace startLine..endLine in \`${result}\`; fewer when blank lines were dropped, and none when the run was only removed.`,
          ),
      }),
    )
    .describe(
      `Where the text changed, in order: ${runs}. Line numbers are of the input, not \`${result}\`, since formatting can drop lines. Replacing each run with its \`lines\`, last first, gives \`${result}\`. Empty when nothing changed.`,
    );

/** `skipped` as format_mermaid and tidy_mermaid report them. */
const formatSkippedSchema = z
  .array(
    z.object({
      line: z
        .number()
        .int()
        .describe(
          "1-based line of the block's opening fence; 1 for a bare diagram.",
        ),
      reason: z
        .enum(
          Object.keys(FORMAT_SKIP_REASONS) as [
            FormatSkipReason,
            ...FormatSkipReason[],
          ],
        )
        .describe('Why the block was left as it was.'),
      message: z
        .string()
        .describe('The reason in words, as `mermaid-lint fmt` prints it.'),
    }),
  )
  .describe(
    'Diagrams left unformatted though their type is one fmt lays out, because they could not be laid out safely. Empty when there are none. Other diagram types are left alone by design and are not listed.',
  );

/**
 * Sent to the client at initialization. Clients differ in whether they show
 * server instructions to the model, so the tool's own description still says
 * everything needed to use it; this is the nudge to call it at all.
 */
const INSTRUCTIONS =
  "Use validate_mermaid to check Mermaid diagrams. Call it on every Mermaid diagram you write or edit, whether in a Markdown file, a .mmd file, or a reply, before you show or save it, and pass `path` when the diagram belongs in a file so the project's own config applies. Mermaid syntax is easy to get wrong in ways that only show when the diagram fails to render. When the result is not `ok`, fix what it reports and call it again until it is; fix_mermaid applies the fixes marked `fixable`. Work in this order: validate_mermaid, then fix_mermaid when it reports `fixable` errors, then format_mermaid, which lays the text out as `mermaid-lint fmt` does. tidy_mermaid makes both of those last steps in one call, as `mermaid-lint fix` does, and returns the finished text with the verdict on it: use it when you want the text ready to save. validate_mermaid's `formatted` says whether formatting would change anything; when it is false, pass the text through tidy_mermaid (or format_mermaid) before you save it, so it passes the project's `mermaid-lint check`.";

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
 * Build an MCP server exposing the `validate_mermaid`, `fix_mermaid`,
 * `format_mermaid`, `tidy_mermaid` and `explain_rule` tools, with instructions
 * telling the client when to call them; each rule's documentation as a
 * resource (`mermaid-lint://rules/<id>`, plus an index at
 * `mermaid-lint://rules`); and the `tidy_diagram` prompt. Connect it to a transport to serve it; the `mermaid-lint-mcp` bin
 * does so over stdio.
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
  const server = new McpServer(
    { name: '@mermaid-lint/mcp', version },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'validate_mermaid',
    {
      title: 'Validate Mermaid',
      description:
        'Check whether Mermaid diagram source is valid. Runs the same engine as the mermaid-lint CLI, with mermaid.js itself as the authority on syntax, and applies the mermaid-lint config of the project when there is one. Call it on every Mermaid diagram you write or edit, before showing or saving it, and pass `path` when the diagram belongs in a file. Returns `ok`, plus `errors` (syntax errors and failing semantic rules) and `warnings` (the diagram parses but likely renders wrong), each with a line, column, rule and message, and `diagramCount` and `diagrams`, which say what was checked. Fix what is reported and call again until `ok` is true. If `diagramCount` is 0, no diagram was found in the text and `ok` means nothing: check the fences and `path`. Also returns `formatted`, whether the text is already laid out as format_mermaid would lay it out, and when it is not, a `formatHint` naming the tools that would; call tidy_mermaid (fixes and layout, the finished text) or format_mermaid (layout only) before saving. That is only reported: this tool never changes the text.',
      inputSchema: {
        diagram: diagramText.describe(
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
        engine: z
          .object({
            core: z.string().describe('`@mermaid-lint/core`.'),
            mermaid: z
              .string()
              .describe('mermaid.js, the authority on syntax.'),
            merman: z
              .string()
              .describe('`@mermanjs/web-analysis`, the WASM fast path.'),
          })
          .describe(
            'Versions of the code that produced this verdict. Two results agree only if these match; include them when reporting a wrong verdict.',
          ),
        formatted: z
          .boolean()
          .describe(
            'True when format_mermaid would leave the text as it is, which is when `mermaid-lint fmt --check` passes on it. Read-only: nothing is formatted here.',
          ),
        formatHint: z
          .string()
          .optional()
          .describe(
            'Present only when `formatted` is false: a reminder to pass the text through tidy_mermaid or format_mermaid before saving.',
          ),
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
      const found = await loadProjectConfig(path, options);
      const result = {
        ...(await validateMermaid(
          { diagram, path, strict },
          found?.config,
          found?.mermaid,
        )),
        engine: getEngineVersions(found?.mermaid),
        // Read-only: whether format_mermaid would change the text, so a clean
        // verdict still says when formatting is left to do.
        ...formatStatus({ diagram, path }, found?.config),
        ...(found && { config: found.path }),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );

  // Fixing is its own tool, never an option of `validate_mermaid`, so that a
  // verdict always describes exactly the text it was handed.
  server.registerTool(
    'fix_mermaid',
    {
      title: 'Fix Mermaid',
      description:
        "Apply mermaid-lint's autofixer to Mermaid diagram source and return the corrected text. Makes exactly the fixes `mermaid-lint --fix` makes, under the project's `fences` config: flowchart `->` arrows become `-->`, sequence messages missing a colon get one, and an unclosed fence is closed. Use it when `validate_mermaid` reports an error with `fixable: true`, then call format_mermaid on `fixed`: fixes leave the layout as it was, and format_mermaid lays the text out as `mermaid-lint fmt` does. To get the finished text in one call instead, use tidy_mermaid, which makes these fixes and that layout together. Nothing is written: save `fixed` yourself. Returns `fixed` (the whole corrected text), `changed`, `changes` (each line rewritten or added), and `validation`, the `validate_mermaid` verdict on `fixed`; errors it cannot fix are still reported there, so fix those by hand.",
      inputSchema: {
        diagram: diagramText.describe(
          'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks.',
        ),
        path: z
          .string()
          .min(1)
          .optional()
          .describe(
            'The file the text is from or will be written to, as for validate_mermaid: it picks the project config and whether the text is one `.mmd` diagram or Markdown. The file is neither read nor written.',
          ),
        strict: z
          .boolean()
          .optional()
          .describe(
            "Treat warnings as failures in `validation`. Defaults to the project config's `strict`, else false. It changes no fix.",
          ),
      },
      outputSchema: {
        fixed: z
          .string()
          .describe(
            'The whole corrected text; the input unchanged when there was nothing to fix.',
          ),
        changed: z
          .boolean()
          .describe('Whether `fixed` differs from the input.'),
        changes: z
          .array(
            z.object({
              line: z.number().describe('1-indexed line of `fixed`.'),
              before: z
                .string()
                .optional()
                .describe(
                  'The input line it replaced; absent for an added line, such as a closing fence.',
                ),
              after: z.string().describe('The line as it is in `fixed`.'),
            }),
          )
          .describe('Each line that was rewritten or added, in order.'),
        validation: validationSchema.describe(
          'What validate_mermaid returns for `fixed`, with lines of `fixed`.',
        ),
        config: z
          .string()
          .optional()
          .describe(
            'Path of the mermaid-lint config that was applied. Absent when the built-in defaults were used.',
          ),
      },
      annotations: {
        // It returns text and writes nothing.
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ diagram, path, strict }) => {
      const found = await loadProjectConfig(path, options);
      const result = {
        ...(await fixMermaid(
          { diagram, path, strict },
          found?.config,
          found?.mermaid,
        )),
        ...(found && { config: found.path }),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );

  // Formatting is its own tool too: whitespace layout, not a fix, so it never
  // rides along with `fix_mermaid` or changes what `validate_mermaid` sees.
  server.registerTool(
    'format_mermaid',
    {
      title: 'Format Mermaid',
      description:
        "Lay out Mermaid diagram source as `mermaid-lint fmt` does and return the formatted text: statements indented under the header and blocks by nesting (flowchart and swimlane subgraphs, sequence alt/loop/par/... blocks, state composites, class bodies and namespaces, block-beta blocks, ER entity bodies, C4 boundaries, requirement and element bodies, gantt, journey and timeline sections, cynefin domains, wardley pipelines, usecase boundaries, agentflow flows, zenuml blocks), trailing whitespace trimmed in C4, block-beta, pie, gitGraph, packet, architecture, radar, info, cynefin, usecase, wardley and zenuml (every other type's lexer can read it, so it is kept), and runs of blank lines collapsed (except in xychart, which counts them). pie, gitGraph, quadrantChart, xychart, packet, architecture, radar and info get one level under the header; sankey only has its blank lines collapsed. Only whitespace changes, so the diagram renders as before; types whose indentation is structure (mindmap, kanban, treeView, ishikawa, treemap, venn), eventmodeling, railroad, json, yaml, frontmatter, and multi-line text are left alone. The indent comes from `indent`, else the project config's `fmt.indent`, else 4, so the result passes the project's `mermaid-lint fmt --check`. Nothing is written: save `formatted` yourself. Returns `formatted` (the whole text), `changed`, `changes` (each changed run as input lines `startLine`..`endLine` and the `lines` replacing them), and `skipped`: the diagrams left unformatted because they could not be laid out safely (unbalanced blocks, an open string, a fence problem, a line break mermaid reads that split does not, a result past mermaid's maxTextSize), each with its line and reason.",
      inputSchema: {
        diagram: diagramText.describe(
          'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks.',
        ),
        path: z
          .string()
          .min(1)
          .optional()
          .describe(
            'The file the text is from or will be written to, as for validate_mermaid: it picks the project config and whether the text is one `.mmd` diagram or Markdown. The file is neither read nor written.',
          ),
        indent: z
          .union([z.number().int().min(1).max(8), z.literal('tab')])
          .optional()
          .describe(
            'One indentation level: 1 to 8 spaces, or "tab". Defaults to the project config\'s `fmt.indent`, else 4. Leave it out to match the project\'s own formatting.',
          ),
      },
      outputSchema: {
        formatted: z
          .string()
          .describe(
            'The whole formatted text; the input unchanged when it was already formatted.',
          ),
        changed: z
          .boolean()
          .describe('Whether `formatted` differs from the input.'),
        changes: formatChangesSchema(
          'formatted',
          'at most one run per diagram, from its first changed line to its last',
        ),
        skipped: formatSkippedSchema,
        config: z
          .string()
          .optional()
          .describe(
            'Path of the mermaid-lint config that was applied. Absent when the built-in defaults were used.',
          ),
      },
      annotations: {
        // It returns text and writes nothing.
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ diagram, path, indent }) => {
      // Formatting never calls mermaid, so a project `mermaid` is not loaded.
      const found = await loadProjectConfig(path, {
        ...options,
        needsMermaid: false,
      });
      const result = {
        ...formatMermaid({ diagram, path, indent }, found?.config),
        ...(found && { config: found.path }),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );

  // Fixing and formatting together, as `mermaid-lint fix` does: its own tool
  // rather than an option of either, so each tool keeps one behavior.
  server.registerTool(
    'tidy_mermaid',
    {
      title: 'Fix and format Mermaid',
      description:
        "Fix and format Mermaid diagram source in one call and return the finished text, exactly what `mermaid-lint fix` writes: first the mechanical fixes fix_mermaid makes (flowchart `->` arrows become `-->`, sequence messages missing a colon get one, an unclosed fence is closed), then the layout format_mermaid makes, under the project's `fences` and `fmt.indent` config. Use it when you want the text ready to save, so it passes the project's `mermaid-lint check` except for errors only a person can fix. Nothing is written: save `text` yourself. Returns `text` (the whole fixed and formatted text), `changed`, `changes` (each changed run as input lines `startLine`..`endLine` and the `lines` replacing them, the fixes included), `skipped` (diagrams left unformatted, as format_mermaid lists them; their fixes are still made), and `validation`, the `validate_mermaid` verdict on `text`; fix what it still reports by hand.",
      inputSchema: {
        diagram: diagramText.describe(
          'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks.',
        ),
        path: z
          .string()
          .min(1)
          .optional()
          .describe(
            'The file the text is from or will be written to, as for validate_mermaid: it picks the project config and whether the text is one `.mmd` diagram or Markdown. The file is neither read nor written.',
          ),
        indent: z
          .union([z.number().int().min(1).max(8), z.literal('tab')])
          .optional()
          .describe(
            'One indentation level: 1 to 8 spaces, or "tab". Defaults to the project config\'s `fmt.indent`, else 4. Leave it out to match the project\'s own formatting.',
          ),
        strict: z
          .boolean()
          .optional()
          .describe(
            "Treat warnings as failures in `validation`. Defaults to the project config's `strict`, else false. It changes no fix and no layout.",
          ),
      },
      outputSchema: {
        text: z
          .string()
          .describe(
            'The whole fixed and formatted text; the input unchanged when there was nothing to do.',
          ),
        changed: z.boolean().describe('Whether `text` differs from the input.'),
        changes: formatChangesSchema(
          'text',
          'one run per diagram, from its first changed line to its last, except that a fixed line away from the layout changes is a run of its own',
        ),
        skipped: formatSkippedSchema,
        validation: validationSchema.describe(
          'What validate_mermaid returns for `text`, with lines of `text`.',
        ),
        config: z
          .string()
          .optional()
          .describe(
            'Path of the mermaid-lint config that was applied. Absent when the built-in defaults were used.',
          ),
      },
      annotations: {
        // It returns text and writes nothing.
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ diagram, path, indent, strict }) => {
      const found = await loadProjectConfig(path, options);
      const result = {
        ...(await tidyMermaid(
          { diagram, path, indent, strict },
          found?.config,
          found?.mermaid,
        )),
        ...(found && { config: found.path }),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    'explain_rule',
    {
      title: 'Explain Mermaid lint rule',
      description:
        "Explain a mermaid-lint semantic rule: its default severity, the diagram types it checks, what it catches and why, and an incorrect and a correct example. The same data as `mermaid-lint explain <rule-id>`. Pass the `ruleId` from a `validate_mermaid` diagnostic, or omit it to list every rule. It describes the rule's defaults, not the project config: `validate_mermaid` reports the severity that applies.",
      inputSchema: {
        ruleId: z
          .string()
          .optional()
          .describe(
            'A rule id, such as "no-self-loop" or "duplicate-ids", or a mermaid 13 warning code such as "mermaid/STYLE_UNKNOWN_NODE" (explained by the rule mermaid-warnings). Omit it to list every rule. An unknown id fails the call with a message listing the valid ids.',
          ),
      },
      outputSchema: {
        rules: z
          .array(
            z.object({
              ruleId: z.string(),
              code: z
                .string()
                .optional()
                .describe(
                  'The mermaid 13 warning code asked for, when one was; ruleId is then mermaid-warnings, the rule that reports every code.',
                ),
              defaultSeverity: z
                .enum(['off', 'warn', 'error'])
                .describe('The severity when no config changes it.'),
              docsScope: z
                .string()
                .describe('The diagram types the rule checks.'),
              description: z
                .string()
                .describe('What the rule catches, and why, in one line.'),
              examples: z
                .object({
                  incorrect: z.string().describe('A diagram the rule reports.'),
                  correct: z.string().describe('The same diagram, fixed.'),
                })
                .optional()
                .describe(
                  'An example pair, each a whole diagram. Present when one rule was asked for.',
                ),
              docsUrl: z
                .string()
                .describe("The rule's page, with the examples rendered."),
              majors: z
                .array(z.number())
                .optional()
                .describe(
                  'The mermaid majors the rule runs on. Absent when it runs on every one.',
                ),
              offByDefaultOn: z
                .array(z.number())
                .optional()
                .describe(
                  'The mermaid majors the rule is off by default on, though it runs there when the config turns it on. Absent when defaultSeverity holds on every one.',
                ),
            }),
          )
          .describe('The rule asked for, or every rule when none was given.'),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ ruleId }) => {
      // The SDK reports a throw from here (an unknown id) as a tool error.
      const result = explainRules(ruleId);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: { ...result },
      };
    },
  );

  // Rule docs as resources, for clients that show them: the same core data
  // as explain_rule, rendered as Markdown.
  server.registerResource(
    'rules',
    RULES_INDEX_URI,
    {
      title: 'mermaid-lint rules',
      description:
        'Every semantic rule mermaid-lint checks, with its default severity, the diagram types it checks, and a link to its own resource.',
      mimeType: 'text/markdown',
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: rulesIndexDocument(),
        },
      ],
    }),
  );

  server.registerResource(
    'rule',
    new ResourceTemplate(RULE_URI_TEMPLATE, {
      list: () => ({
        resources: explainRules().rules.map(({ ruleId, description }) => ({
          uri: ruleUri(ruleId),
          name: ruleId,
          title: ruleId,
          description,
          mimeType: 'text/markdown',
        })),
      }),
      complete: {
        ruleId: (value) =>
          explainRules()
            .rules.map((r) => r.ruleId)
            .filter((id) => id.startsWith(value)),
      },
    }),
    {
      title: 'mermaid-lint rule',
      description:
        "One semantic rule's documentation: its default severity, the diagram types it checks, and what it catches and why. The same data as explain_rule.",
      mimeType: 'text/markdown',
    },
    (uri, { ruleId }) => ({
      // An unknown id throws, naming the valid ids; the SDK reports it as an
      // error.
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: ruleDocument(String(ruleId)),
        },
      ],
    }),
  );

  server.registerPrompt(
    TIDY_PROMPT_NAME,
    {
      title: 'Make a Mermaid diagram valid and formatted',
      description:
        "Ask the model to make a Mermaid diagram or file valid and formatted with this server's tools: tidy_mermaid for the fixed and formatted text, hand fixes for what is left, and validate_mermaid until it reports `ok` and `formatted` both true.",
      argsSchema: {
        diagram: z
          .string()
          .optional()
          .describe(
            'Mermaid source: a bare diagram, or Markdown containing fenced ```mermaid blocks.',
          ),
        path: z
          .string()
          .optional()
          .describe(
            'The file the diagram is in or will be saved to. Given alone, the model reads the file itself.',
          ),
      },
    },
    ({ diagram, path }) => ({
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: tidyPromptText({ diagram, path }) },
        },
      ],
    }),
  );

  return server;
}
