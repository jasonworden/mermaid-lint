#!/usr/bin/env node
// SPIKE (#229, #184): upstream's language server with mermaid-lint's semantic
// rules added. Started by mermaid13-lsp-probe.mjs; speaks LSP over stdio.
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from '@mermaid-js/language-server';
import { rulesFacets } from './mermaid13-rules-facets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const core = await import(
  pathToFileURL(join(ROOT, 'packages/core/dist/index.js')).href
);

// `vscode-languageserver` is upstream's dependency, not ours, so it is
// resolved from where the server package is installed.
const serverDir = realpathSync(
  join(ROOT, 'node_modules/@mermaid-js/language-server'),
);
const { createConnection, ProposedFeatures } = createRequire(
  join(serverDir, 'package.json'),
)('vscode-languageserver/node');

startServer(
  createConnection(ProposedFeatures.all, process.stdin, process.stdout),
  {
    facets: rulesFacets(core),
  },
);
