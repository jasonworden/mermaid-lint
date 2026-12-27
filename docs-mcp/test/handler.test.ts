import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type Env,
  MAX_BODY_BYTES,
  clientKey,
  createHandler,
} from '../src/handler.ts';
import { MAX_ARGUMENT_LENGTH } from '../src/server.ts';
import { docs } from './fixture.ts';

const URL_MCP = 'https://mcp.mermaidlint.com/mcp';
const handle = createHandler(docs);

function envThat(success: boolean) {
  const limit = vi.fn(async (_: { key: string }) => ({ success }));
  return { limit, env: { RATE_LIMITER: { limit } } satisfies Env };
}
const open = envThat(true).env;

/** The protocol with `initialize`, and the one that has no handshake. */
const VERSIONS = ['legacy', { pin: '2026-07-28' }] as const;
type Mode = (typeof VERSIONS)[number];

async function connect(mode: Mode = 'legacy'): Promise<Client> {
  const client = new Client(
    { name: 'test', version: '1.0.0' },
    { versionNegotiation: { mode } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_MCP), {
      fetch: (url, init) => handle(new Request(url, init), open),
    }),
  );
  return client;
}

async function call(name: string, args: Record<string, unknown>, mode?: Mode) {
  const client = await connect(mode);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const [content] = result.content as { type: string; text: string }[];
  return { text: content?.text ?? '', isError: result.isError ?? false };
}

function post(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request(URL_MCP, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body,
  });
}
const PING = '{"jsonrpc":"2.0","id":1,"method":"ping"}';

describe.each(VERSIONS)('the tools, through an MCP client (%o)', (mode) => {
  it('lists two read-only tools and says how to use them', async () => {
    const client = await connect(mode);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['search_docs', 'get_page']);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    expect(client.getInstructions()).toContain('search_docs');
    await client.close();
  });

  it('answers a question in two calls: search, then the page it names', async () => {
    const found = await call(
      'search_docs',
      { query: 'configure vitest' },
      mode,
    );
    const path = /^path: (.+)$/m.exec(found.text)?.[1];
    expect(path).toBe('/docs/integrations/vitest.md');
    const page = await call('get_page', { path }, mode);
    expect(page.text).toMatch(/^# Vitest\n/);
    expect(page.text).toContain('defineMermaidTests({ strict: true })');
    expect(page.text).toContain('A second section of the same name.');
    expect(page.text).not.toContain('# no-self-loop');
  });

  it.each(['xyzzy', 'what is mermaid-lint'])(
    'says where to start when no page stands out for "%s"',
    async (query) => {
      const { text, isError } = await call('search_docs', { query }, mode);
      expect(text).toContain(`No page stands out for "${query}"`);
      expect(text).toContain('/docs/getting-started.md');
      expect(isError).toBe(false);
    },
  );

  it('suggests a page when the path is wrong', async () => {
    const { text, isError } = await call(
      'get_page',
      { path: '/guide/vitest.html' },
      mode,
    );
    expect(isError).toBe(true);
    expect(text).toContain('Did you mean /docs/integrations/vitest.md');
  });

  it.each([
    ['search_docs', { query: 'x'.repeat(MAX_ARGUMENT_LENGTH + 1) }],
    ['search_docs', { query: '  ' }],
    ['search_docs', {}],
    ['get_page', { path: 7 }],
  ])('rejects bad input to %s', async (name, args) => {
    const { text, isError } = await call(name, args, mode);
    expect(isError).toBe(true);
    expect(text).toContain('Input validation error');
  });
});

describe('the HTTP endpoint', () => {
  it('limits each client address by itself', async () => {
    const { limit, env } = envThat(false);
    const response = await handle(
      post(PING, { 'CF-Connecting-IP': '203.0.113.7' }),
      env,
    );
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.7' });
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
  });

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:1:2::9', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('counts %s as %s', (address, key) => {
    expect(clientKey(address)).toBe(key);
  });

  it('refuses a body over the limit, whether or not it says its size', async () => {
    const big = 'x'.repeat(MAX_BODY_BYTES + 1);
    expect((await handle(post(big), open)).status).toBe(413);

    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request(URL_MCP, {
      method: 'POST',
      body: endless,
      duplex: 'half',
    } as RequestInit);
    expect((await handle(request, open)).status).toBe(413);
    expect(pulled).toBeLessThan(40);
  });

  it('refuses a batch, which would be many calls under one limit', async () => {
    const response = await handle(post(` [${PING},${PING}]`), open);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('Batches are not supported');
  });

  const stateless = (method: string, params: object, version = '2026-07-28') =>
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: { 'io.modelcontextprotocol/protocolVersion': version },
      },
    });
  const answers = async (request: Request) => {
    const response = await handle(request, open);
    const { error } = (await response.json()) as { error?: { code: number } };
    return [response.status, error?.code];
  };

  it.each([
    ['not JSON', '{nope', 400, -32700],
    ['nothing', '', 400, -32700],
    ['not a message', '{"a":1}', 400, -32600],
    ['null', 'null', 400, -32600],
    ['a null id', '{"jsonrpc":"2.0","id":null,"method":"ping"}', 400, -32600],
    [
      'an unknown method',
      '{"jsonrpc":"2.0","id":1,"method":"resources/list"}',
      200,
      -32601,
    ],
    [
      'an unknown tool',
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"toString"}}',
      200,
      -32602,
    ],
    [
      'no tool name',
      '{"jsonrpc":"2.0","id":1,"method":"tools/call"}',
      200,
      -32602,
    ],
  ])('answers %s with an error', async (_, body, status, code) => {
    expect(await answers(post(body))).toEqual([status, code]);
  });

  it('answers a notification with no body', async () => {
    const response = await handle(
      post('{"jsonrpc":"2.0","method":"notifications/initialized"}'),
      open,
    );
    expect(response.status).toBe(202);
    expect(await response.text()).toBe('');
  });

  it('agrees on a version it speaks, whatever the client asks for', async () => {
    const agreed = async (protocolVersion: string) => {
      const response = await handle(
        post(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion },
          }),
        ),
        open,
      );
      const { result } = (await response.json()) as {
        result: { protocolVersion: string };
      };
      return result.protocolVersion;
    };
    expect(await agreed('2025-06-18')).toBe('2025-06-18');
    expect(await agreed('1999-01-01')).toBe('2025-11-25');
    expect(
      await answers(post(PING, { 'MCP-Protocol-Version': '1999-01-01' })),
    ).toEqual([400, -32000]);
  });

  it('refuses a stateless request whose headers and body disagree', async () => {
    const body = stateless('tools/call', { name: 'get_page', arguments: {} });
    const headers = {
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': 'get_page',
    };
    expect(await answers(post(body, headers))).toEqual([200, undefined]);
    expect(await answers(post(body))).toEqual([400, -32020]);
    for (const name of Object.keys(headers)) {
      const wrong = { ...headers, [name]: 'other' };
      expect(await answers(post(body, wrong))).toEqual([400, -32020]);
    }
  });

  it('refuses a stateless version or method it does not have', async () => {
    const send = (method: string, version?: string) =>
      answers(
        post(stateless(method, {}, version), {
          'MCP-Protocol-Version': version ?? '2026-07-28',
          'Mcp-Method': method,
        }),
      );
    expect(await send('tools/list', '2099-01-01')).toEqual([400, -32022]);
    expect(await send('subscriptions/listen')).toEqual([404, -32601]);
  });

  it('answers a CORS preflight, and lets any page read a reply', async () => {
    const preflight = await handle(
      new Request(URL_MCP, { method: 'OPTIONS' }),
      open,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain(
      'POST',
    );
    const reply = await handle(post(PING), open);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('sends a browser to the docs, and has nothing at other paths', async () => {
    const at = (path: string) =>
      handle(new Request(new URL(path, URL_MCP)), open);
    const home = await at('/');
    expect(home.status).toBe(302);
    expect(home.headers.get('Location')).toBe(
      'https://mermaidlint.com/docs/ai-tools/',
    );
    expect((await at('/docs')).status).toBe(404);
    expect((await at('/mcp')).status).toBe(405);
  });
});
