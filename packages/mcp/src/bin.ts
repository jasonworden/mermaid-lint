#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

const USAGE = `Usage: mermaid-lint-mcp [--allow-js-config]

Serves the validate_mermaid and fix_mermaid tools over MCP (stdio).

  --allow-js-config  Run a project's JavaScript mermaid-lint config
                     (mermaid-lint.config.js, .mermaidlintrc.js, ...). Off by
                     default: JSON configs are honored, and a call in a project
                     with a JavaScript config fails until this is set.
  -h, --help         Show this help.
`;

// stdout carries the protocol, so anything written for a human goes to stderr.
let allowJsConfig = false;
try {
  const { values } = parseArgs({
    options: {
      'allow-js-config': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    process.stderr.write(USAGE);
    process.exit(0);
  }
  allowJsConfig = values['allow-js-config'] === true;
} catch (err) {
  process.stderr.write(
    `mermaid-lint-mcp: ${err instanceof Error ? err.message : String(err)}\n\n${USAGE}`,
  );
  process.exit(2);
}

try {
  await createServer({ allowJsConfig }).connect(new StdioServerTransport());
} catch (err) {
  process.stderr.write(
    `mermaid-lint-mcp: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
}
