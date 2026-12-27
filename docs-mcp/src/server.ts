// The MCP server itself, without the MCP SDK: on Cloudflare the SDK's own
// setup for each request took up to 27 ms of CPU time, and the Workers Free
// plan allows 10. This speaks only what a server with two read-only tools
// needs. The tests run it through the SDK's client.
import {
  type Docs,
  SITE,
  type SearchResult,
  findPage,
  pageText,
  searchDocs,
} from './docs.ts';

/** Longer than any question; it bounds the work one search can ask for. */
export const MAX_ARGUMENT_LENGTH = 300;
const RESULTS = 8;

/** The protocol versions that open with `initialize`, latest first. */
const HANDSHAKE_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
];
/**
 * The version without a handshake. Each request names its version in `_meta`,
 * and repeats it, the method and the tool in headers, which must agree.
 */
const STATELESS_VERSION = '2026-07-28';
const META = 'io.modelcontextprotocol';

const SERVER_INFO = { name: 'mermaid-lint-docs', version: '1.0.0' };
const CAPABILITIES = { tools: {} };
const INSTRUCTIONS =
  'Searches and reads the documentation of mermaid-lint, a linter and formatter for Mermaid diagrams in Markdown: setup, the CLI, configuration, editor and linter integrations, every rule, and the @mermaid-lint/core API. Call search_docs first, then get_page with the path of the best result. Good first pages: /docs/getting-started.md (install), /docs/cli.md, /docs/configuration.md and /rules.md (every rule, and how to suppress one). This server does not check diagrams; the @mermaid-lint/mcp server does (/docs/integrations/mcp.md).';

interface Tool {
  /** Its one argument, a string. */
  argument: string;
  run: (docs: Docs, value: string) => ToolResult;
  /** What `tools/list` says of it. */
  listed: object;
}

interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: true;
}

const TOOLS: Record<string, Tool> = {
  search_docs: tool(
    'search_docs',
    'Search the mermaid-lint docs',
    `Search the mermaid-lint documentation by keyword. Returns up to ${RESULTS} pages, best first, each with its path, the section that matched and an extract. Read a page in full with get_page. It matches words, not meaning, so name the thing: a tool ("vitest", "GitHub Actions"), a rule id ("no-self-loop"), a flag or a config key.`,
    'query',
    'What to look for, such as "configure eslint plugin".',
    search,
  ),
  get_page: tool(
    'get_page',
    'Read a mermaid-lint docs page',
    'Get one page of the mermaid-lint documentation as Markdown, whole. Pass a path that search_docs returned, or the URL of a page on mermaidlint.com.',
    'path',
    `The page: "/docs/configuration.md", or "${SITE}/docs/configuration/".`,
    read,
  ),
};

function tool(
  name: string,
  title: string,
  description: string,
  argument: string,
  about: string,
  run: Tool['run'],
): Tool {
  const value = {
    type: 'string',
    minLength: 1,
    maxLength: MAX_ARGUMENT_LENGTH,
    description: about,
  };
  const listed = {
    name,
    title,
    description,
    inputSchema: {
      type: 'object',
      properties: { [argument]: value },
      required: [argument],
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
  return { argument, run, listed };
}

function search(docs: Docs, query: string): ToolResult {
  const results = searchDocs(docs, query, RESULTS);
  return text(
    results.length > 0
      ? results.map(formatResult).join('\n\n')
      : `No page stands out for "${query}". Name a tool, rule, flag or config key, or start with get_page: /docs/getting-started.md says what mermaid-lint is and how to run it, and /docs/cli.md lists what it does.`,
  );
}

function read(docs: Docs, path: string): ToolResult {
  const page = findPage(docs, path);
  if (page) return text(pageText(docs, page));
  // Its last part names the page; the rest is a folder many pages share.
  const name = path.replace(/[#?].*|\.md$|\/$/g, '').replace(/.*\//, '');
  const close = searchDocs(docs, name, 3).map((result) => result.path);
  const next =
    close.length > 0
      ? `Did you mean ${close.join(', ')}?`
      : 'Find one with search_docs.';
  return failed(`There is no docs page at "${path}". ${next}`);
}

/** What to send back: an HTTP status, and a JSON-RPC message if there is one. */
export interface Answer {
  status: number;
  message?: object;
}

type Params = Record<string, unknown>;

/** Answers one JSON-RPC message, given as the text of a request's body. */
export function answer(
  docs: Docs,
  body: string,
  header: (name: string) => string | null,
): Answer {
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return refusal(400, null, -32700, 'Parse error: the body is not JSON.');
  }
  if (Array.isArray(message)) {
    const why = 'Batches are not supported. Send one message.';
    return refusal(400, null, -32600, why);
  }
  if (!isObject(message) || message.jsonrpc !== '2.0') {
    return refusal(400, null, -32600, 'The body is not a JSON-RPC message.');
  }
  const { id, method } = message;
  // A notification, or a reply to a request: this server sends none.
  if (id === undefined || method === undefined) return { status: 202 };
  if (
    (typeof id !== 'string' && typeof id !== 'number') ||
    typeof method !== 'string'
  ) {
    return refusal(400, null, -32600, 'The body is not a JSON-RPC message.');
  }

  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const version = meta[`${META}/protocolVersion`];
  return version === undefined
    ? answerHandshake(docs, id, method, params, header)
    : answerStateless(docs, id, method, params, version, header);
}

function answerHandshake(
  docs: Docs,
  id: string | number,
  method: string,
  params: Params,
  header: (name: string) => string | null,
): Answer {
  if (method === 'initialize') {
    const asked = params.protocolVersion as string;
    return result(id, {
      protocolVersion: HANDSHAKE_VERSIONS.includes(asked)
        ? asked
        : HANDSHAKE_VERSIONS[0],
      capabilities: CAPABILITIES,
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  }
  const version = header('MCP-Protocol-Version');
  if (version !== null && !HANDSHAKE_VERSIONS.includes(version)) {
    const why = `Unsupported protocol version: ${version} (supported versions: ${HANDSHAKE_VERSIONS.join(', ')})`;
    return refusal(400, id, -32000, why);
  }
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') return result(id, listTools());
  if (method === 'tools/call') return callTool(docs, id, params, {});
  return refusal(200, id, -32601, 'Method not found');
}

function answerStateless(
  docs: Docs,
  id: string | number,
  method: string,
  params: Params,
  version: unknown,
  header: (name: string) => string | null,
): Answer {
  const repeated: [header: string, value: unknown][] = [
    ['MCP-Protocol-Version', version],
    ['Mcp-Method', method],
  ];
  if (method === 'tools/call') repeated.push(['Mcp-Name', params.name]);
  for (const [name, value] of repeated) {
    if (header(name) !== value) {
      const why = `The ${name} header does not match the body.`;
      return refusal(400, id, -32020, why);
    }
  }
  if (version !== STATELESS_VERSION) {
    return refusal(
      400,
      id,
      -32022,
      `Unsupported protocol version: ${version}`,
      { supported: [STATELESS_VERSION], requested: version },
    );
  }

  const complete = {
    resultType: 'complete',
    _meta: { [`${META}/serverInfo`]: SERVER_INFO },
  };
  const cache = { ttlMs: 0, cacheScope: 'private' };
  if (method === 'server/discover') {
    return result(id, {
      supportedVersions: [STATELESS_VERSION],
      capabilities: CAPABILITIES,
      instructions: INSTRUCTIONS,
      ...cache,
      ...complete,
    });
  }
  if (method === 'tools/list') {
    return result(id, { ...listTools(), ...cache, ...complete });
  }
  if (method === 'tools/call') return callTool(docs, id, params, complete);
  return refusal(404, id, -32601, 'Method not found');
}

function listTools() {
  return { tools: Object.values(TOOLS).map(({ listed }) => listed) };
}

/** Runs a tool. Bad input is the tool's error, which a model reads and fixes. */
function callTool(
  docs: Docs,
  id: string | number,
  params: Params,
  extra: object,
): Answer {
  const name = String(params.name);
  const called = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!called) return refusal(200, id, -32602, `Tool ${name} not found`);

  const { argument, run } = called;
  const given = isObject(params.arguments) ? params.arguments[argument] : '';
  const value = typeof given === 'string' ? given.trim() : '';
  const valid = value !== '' && value.length <= MAX_ARGUMENT_LENGTH;
  const outcome = valid
    ? run(docs, value)
    : failed(
        `Input validation error: ${name} takes "${argument}", a string of 1 to ${MAX_ARGUMENT_LENGTH} characters.`,
      );
  return result(id, { ...outcome, ...extra });
}

function result(id: string | number, value: object): Answer {
  return { status: 200, message: { jsonrpc: '2.0', id, result: value } };
}

/** A JSON-RPC error. `id` is null when the request's is not known. */
export function refusal(
  status: number,
  id: string | number | null,
  code: number,
  message: string,
  data?: object,
): Answer {
  const error = { code, message, ...(data && { data }) };
  return { status, message: { jsonrpc: '2.0', id, error } };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: string): ToolResult {
  return { content: [{ type: 'text', text: value }] };
}

function failed(why: string): ToolResult {
  return { ...text(why), isError: true };
}

function formatResult(result: SearchResult): string {
  const { title, heading, path, url, snippet } = result;
  return `## ${heading ? `${title} > ${heading}` : title}\npath: ${path}\nurl: ${url}\n\n${snippet}`;
}
