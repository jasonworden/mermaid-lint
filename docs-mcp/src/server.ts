import { McpServer, type Transport } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  type Docs,
  SITE,
  type SearchResult,
  findPage,
  pageText,
  searchDocs,
} from './docs.ts';

/** Longer than any question; it bounds the work one search can ask for. */
export const MAX_QUERY_LENGTH = 300;
export const MAX_PATH_LENGTH = 300;
const RESULTS = 8;

const INSTRUCTIONS =
  'Searches and reads the documentation of mermaid-lint, a linter and formatter for Mermaid diagrams in Markdown: setup, the CLI, configuration, editor and linter integrations, every rule, and the @mermaid-lint/core API. Call search_docs first, then get_page with the path of the best result. Good first pages: /docs/getting-started.md (install), /docs/cli.md, /docs/configuration.md and /rules.md (every rule, and how to suppress one). This server does not check diagrams; the @mermaid-lint/mcp server does (/docs/integrations/mcp.md).';

const READ_ONLY = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

/** An MCP server over `docs`, with `search_docs` and `get_page`. */
export function createServer(docs: Docs): McpServer {
  const server = new McpServer(
    { name: 'mermaid-lint-docs', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'search_docs',
    {
      title: 'Search the mermaid-lint docs',
      description: `Search the mermaid-lint documentation by keyword. Returns up to ${RESULTS} pages, best first, each with its path, the section that matched and an extract. Read a page in full with get_page. It matches words, not meaning, so name the thing: a tool ("vitest", "GitHub Actions"), a rule id ("no-self-loop"), a flag or a config key.`,
      inputSchema: z.object({
        query: z
          .string()
          .trim()
          .min(1)
          .max(MAX_QUERY_LENGTH)
          .describe('What to look for, such as "configure eslint plugin".'),
      }),
      annotations: READ_ONLY,
    },
    ({ query }) => {
      const results = searchDocs(docs, query, RESULTS);
      return text(
        results.length > 0
          ? results.map(formatResult).join('\n\n')
          : `No page stands out for "${query}". Name a tool, rule, flag or config key, or start with get_page: /docs/getting-started.md says what mermaid-lint is and how to run it, and /docs/cli.md lists what it does.`,
      );
    },
  );

  server.registerTool(
    'get_page',
    {
      title: 'Read a mermaid-lint docs page',
      description:
        'Get one page of the mermaid-lint documentation as Markdown, whole. Pass a path that search_docs returned, or the URL of a page on mermaidlint.com.',
      inputSchema: z.object({
        path: z
          .string()
          .trim()
          .min(1)
          .max(MAX_PATH_LENGTH)
          .describe(
            `The page: "/docs/configuration.md", or "${SITE}/docs/configuration/".`,
          ),
      }),
      annotations: READ_ONLY,
    },
    ({ path }) => {
      const page = findPage(docs, path);
      if (page) return text(pageText(docs, page));
      // Its last part names the page; the rest is a folder many pages share.
      const name = path.replace(/[#?].*|\.md$|\/$/g, '').replace(/.*\//, '');
      const close = searchDocs(docs, name, 3).map((result) => result.path);
      return {
        ...text(
          `There is no docs page at "${path}". ${
            close.length > 0
              ? `Did you mean ${close.join(', ')}?`
              : 'Find one with search_docs.'
          }`,
        ),
        isError: true,
      };
    },
  );

  return server;
}

/**
 * Puts one of each request a client makes through a server, so that what the
 * SDK builds on first use is ready. It uses a transport of its own because
 * Workers allow no HTTP handling at startup, which is when this runs. Throws
 * if a request fails.
 */
export async function warmUp(docs: Docs): Promise<void> {
  const call = (name: string, args: Record<string, string>) => ({
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const requests = [
    {
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'warm-up', version: '1.0.0' },
      },
    },
    { method: 'tools/list' },
    call('search_docs', { query: 'configure eslint' }),
    call('get_page', { path: docs.pages[0]?.path ?? '' }),
  ];
  for (const [id, request] of requests.entries()) {
    await new Promise<void>((resolve, reject) => {
      const transport: Transport = {
        start: async () => {},
        close: async () => {},
        send: async (message) => {
          if ('result' in message && !message.result.isError) resolve();
          else reject(new Error(JSON.stringify(message)));
        },
      };
      createServer(docs)
        .connect(transport)
        .then(() => transport.onmessage?.({ jsonrpc: '2.0', id, ...request }))
        .catch(reject);
    });
  }
}

function text(value: string) {
  return { content: [{ type: 'text' as const, text: value }] };
}

function formatResult(result: SearchResult): string {
  const { title, heading, path, url, snippet } = result;
  return `## ${heading ? `${title} > ${heading}` : title}\npath: ${path}\nurl: ${url}\n\n${snippet}`;
}
