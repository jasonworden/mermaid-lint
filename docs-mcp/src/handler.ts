import { createMcpHandler } from '@modelcontextprotocol/server';
import { type Docs, SITE } from './docs.ts';
import { createServer } from './server.ts';

/** The path the server answers on: `https://mcp.mermaidlint.com/mcp`. */
export const MCP_PATH = '/mcp';
/** Far more than any call here needs; an `initialize` is about 1 KB. */
export const MAX_BODY_BYTES = 32 * 1024;

export interface Env {
  /** The rate limiting binding, from wrangler.jsonc. */
  RATE_LIMITER: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
}

// Any web page may call it: it is public, and holds nothing of the caller's.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

/**
 * Serves `docs` over MCP's streamable HTTP. It keeps no session, and refuses
 * what would let one request cost more than one call: a large body, a batch,
 * or a subscription (the docs never change under a running Worker).
 */
export function createHandler(
  docs: Docs,
): (request: Request, env: Env) => Promise<Response> {
  const mcp = createMcpHandler(() => createServer(docs), {
    maxSubscriptions: 0,
    onerror: (error) => console.warn(error.message),
  });

  async function respond(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/' && request.method === 'GET') {
      return new Response(null, {
        status: 302,
        headers: { Location: `${SITE}/docs/ai-tools/` },
      });
    }
    if (pathname !== MCP_PATH) {
      return failure(404, `Not found. The MCP server is at ${MCP_PATH}.`);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }
    if (request.method !== 'POST') return mcp.fetch(request);

    const key = clientKey(request.headers.get('CF-Connecting-IP') ?? '');
    const { success } = await env.RATE_LIMITER.limit({ key });
    if (!success) {
      return failure(429, 'Too many requests. Try again in a minute.', {
        'Retry-After': '60',
      });
    }

    const body = await readBody(request);
    if (body === undefined) return failure(413, 'The request is too large.');
    if (body.trimStart().startsWith('[')) {
      return failure(400, 'Batches are not supported. Send one message.');
    }
    const { url, method, headers } = request;
    return mcp.fetch(new Request(url, { method, headers, body }));
  }

  return async (request, env) => {
    const response = await respond(request, env);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
    const { status, statusText, body } = response;
    return new Response(body, { status, statusText, headers });
  };
}

/**
 * What to count a client by: its address, or for IPv6 the /64 network, since
 * one connection commonly has all of a /64 to pick addresses from.
 */
export function clientKey(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const groups = head.split(':').filter(Boolean);
  if (tail !== undefined) {
    const last = tail.split(':').filter(Boolean);
    while (groups.length + last.length < 8) groups.push('0');
    groups.push(...last);
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/** The body as text, or undefined once it runs past `MAX_BODY_BYTES`. */
async function readBody(request: Request): Promise<string | undefined> {
  if (!request.body) return '';
  const decoder = new TextDecoder();
  const reader = request.body.getReader();
  let size = 0;
  let body = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return body + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    body += decoder.decode(value, { stream: true });
  }
}

/** A refusal in the JSON-RPC shape an MCP client expects. */
function failure(
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { jsonrpc: '2.0', id: null, error: { code: -32000, message } },
    { status, headers },
  );
}
