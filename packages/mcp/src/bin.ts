#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

// stdout carries the protocol, so anything written for a human goes to stderr.
try {
  await createServer().connect(new StdioServerTransport());
} catch (err) {
  process.stderr.write(
    `mermaid-lint-mcp: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
}
