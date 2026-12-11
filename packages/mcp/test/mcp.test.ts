import {
  InMemoryTransport,
  type JSONRPCMessage,
  type JSONRPCResponse,
  LATEST_PROTOCOL_VERSION,
} from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { createMcpServer, validateMermaid } from '../index.js';

interface WireResponse extends JSONRPCResponse {
  result?: {
    tools?: Array<{
      name: string;
      description?: string;
      inputSchema?: {
        properties?: Record<string, unknown>;
        required?: string[];
      };
    }>;
    structuredContent?: unknown;
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
    protocolVersion?: string;
  };
}

type WaitFor = (id: number) => Promise<WireResponse>;

/** Minimal JSON-RPC client over an in-memory transport pair. */
async function withServer(
  run: (
    send: (message: JSONRPCMessage) => Promise<void>,
    waitFor: WaitFor,
  ) => Promise<void>,
): Promise<void> {
  const [client, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  await server.connect(serverTransport);

  const responses: WireResponse[] = [];
  client.onmessage = (message) => {
    responses.push(message as WireResponse);
  };
  const waitFor: WaitFor = async (id) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const found = responses.find((message) => message.id === id);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`no response to request ${id}`);
  };
  const send = (message: JSONRPCMessage) => client.send(message);

  try {
    await send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'test', version: '0.0.0' },
      },
    });
    expect((await waitFor(1)).result?.protocolVersion).toBeTruthy();
    await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    await run(send, waitFor);
  } finally {
    await server.close();
  }
}

describe('validateMermaid', () => {
  it('accepts a valid diagram', async () => {
    expect(await validateMermaid('flowchart TD\n  A --> B')).toEqual({
      ok: true,
      errors: [],
      warnings: [],
    });
  });

  it('reports a syntax error with body-relative coordinates', async () => {
    const result = await validateMermaid('flowchart TD\n  A -->');
    expect(result.ok).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].ruleId).toBe('mermaid');
    expect(result.errors[0].line).toBe(2);
    expect(result.errors[0].column).toBe(4);
    expect(result.errors[0].message).toMatch(/end of the diagram/);
  });

  it('reports semantic findings as warnings without failing', async () => {
    const result = await validateMermaid('flowchart TD\n  A-->B\n  A-->B');
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings[0].ruleId).toBe('no-duplicate-edges');
    expect(result.warnings[0].line).toBe(3);
  });

  it('rejects an empty diagram', async () => {
    const result = await validateMermaid('');
    expect(result.ok).toBe(false);
    expect(result.errors[0].message).toMatch(/empty/);
  });
});

describe('MCP server', () => {
  it('lists validate_mermaid with a diagram input', async () => {
    await withServer(async (send, waitFor) => {
      await send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      const { result } = await waitFor(2);
      const tool = result?.tools?.find((t) => t.name === 'validate_mermaid');
      expect(tool).toBeDefined();
      expect(tool?.description).toMatch(/raw mermaid/i);
      expect(tool?.inputSchema?.properties).toHaveProperty('diagram');
      expect(tool?.inputSchema?.required).toContain('diagram');
    });
  });

  it('calls validate_mermaid and returns structured content', async () => {
    await withServer(async (send, waitFor) => {
      const args = { diagram: 'flowchart TD\n  A --> B' };
      await send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'validate_mermaid', arguments: args },
      });
      const { result } = await waitFor(3);
      expect(result?.isError).toBeFalsy();
      expect(result?.structuredContent).toEqual({
        ok: true,
        errors: [],
        warnings: [],
      });
      expect(JSON.parse(result?.content?.[0]?.text ?? '{}')).toEqual({
        ok: true,
        errors: [],
        warnings: [],
      });
    });
  });

  it('returns an error result for an invalid diagram', async () => {
    await withServer(async (send, waitFor) => {
      await send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'validate_mermaid',
          arguments: { diagram: 'flowchart TD\n  A -->' },
        },
      });
      const { result } = await waitFor(4);
      const structured = result?.structuredContent as {
        ok: boolean;
        errors: Array<{ ruleId: string; line: number }>;
      };
      expect(structured.ok).toBe(false);
      expect(structured.errors[0].ruleId).toBe('mermaid');
      expect(structured.errors[0].line).toBe(2);
    });
  });
});
