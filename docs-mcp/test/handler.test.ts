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
import { MAX_QUERY_LENGTH, warmUp } from '../src/server.ts';
import { docs } from './fixture.ts';

const URL_MCP = 'https://mcp.mermaidlint.com/mcp';
const handle = createHandler(docs);

function envThat(success: boolean) {
  const limit = vi.fn(async (_: { key: string }) => ({ success }));
  return { limit, env: { RATE_LIMITER: { limit } } satisfies Env };
}
const open = envThat(true).env;

async function connect(): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_MCP), {
      fetch: (url, init) => handle(new Request(url, init), open),
    }),
  );
  return client;
}

async function call(name: string, args: Record<string, unknown>) {
  const client = await connect();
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

describe('the tools, through an MCP client', () => {
  it('lists two read-only tools and says how to use them', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['search_docs', 'get_page']);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    expect(client.getInstructions()).toContain('search_docs');
    await client.close();
  });

  it('answers a question in two calls: search, then the page it names', async () => {
    const found = await call('search_docs', { query: 'configure vitest' });
    const path = /^path: (.+)$/m.exec(found.text)?.[1];
    expect(path).toBe('/docs/integrations/vitest.md');
    const page = await call('get_page', { path });
    expect(page.text).toMatch(/^# Vitest\n/);
    expect(page.text).toContain('defineMermaidTests({ strict: true })');
    expect(page.text).toContain('A second section of the same name.');
    expect(page.text).not.toContain('# no-self-loop');
  });

  it.each(['xyzzy', 'what is mermaid-lint'])(
    'says where to start when no page stands out for "%s"',
    async (query) => {
      const { text, isError } = await call('search_docs', { query });
      expect(text).toContain(`No page stands out for "${query}"`);
      expect(text).toContain('/docs/getting-started.md');
      expect(isError).toBe(false);
    },
  );

  it('suggests a page when the path is wrong', async () => {
    const { text, isError } = await call('get_page', {
      path: '/guide/vitest.html',
    });
    expect(isError).toBe(true);
    expect(text).toContain('Did you mean /docs/integrations/vitest.md');
  });

  it.each([
    ['search_docs', { query: 'x'.repeat(MAX_QUERY_LENGTH + 1) }],
    ['search_docs', { query: '  ' }],
    ['search_docs', {}],
    ['get_page', { path: 7 }],
  ])('rejects bad input to %s', async (name, args) => {
    const { text, isError } = await call(name, args);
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

  it('keeps no stream open for a subscription', async () => {
    const response = await handle(
      post(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'subscriptions/listen',
          params: {
            notifications: { toolsListChanged: true },
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
        {
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'subscriptions/listen',
        },
      ),
      open,
    );
    expect(await response.text()).toContain('Subscription limit reached');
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

describe('warmUp', () => {
  it('runs every tool, and fails when the server cannot answer', async () => {
    await expect(warmUp(docs)).resolves.toBeUndefined();
    const broken = { ...docs, terms: undefined as unknown as string[] };
    await expect(warmUp(broken)).rejects.toThrow();
  });
});
