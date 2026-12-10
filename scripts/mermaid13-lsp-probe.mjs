#!/usr/bin/env node
// SPIKE (#229, #184): compares upstream's mermaid 13 language server with the
// diagnostics path of mermaid-lint-vscode.
//
// The extension's diagnostics are core's `lintMarkdown` with the project's
// rules, so that is what stands in for the extension here; no VS Code host is
// started. Upstream's server (`@mermaid-js/language-server`, a root dev
// dependency) is started over stdio with the Markdown opt-in and driven with
// real LSP messages.
//
// For each case document the probe prints what each side reports, then the
// capabilities the server advertises, then how long each side takes to answer
// an edit. Run `pnpm -r build` first.
//
// Usage:
//   node scripts/mermaid13-lsp-probe.mjs [--edits <n>]
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIST = join(ROOT, 'packages/core/dist');

const args = process.argv.slice(2);
let edits = 30;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--edits') edits = Number(args[++i]);
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

if (!existsSync(join(CORE_DIST, 'index.js'))) {
  console.error('packages/core/dist not found; run `pnpm -r build` first.');
  process.exit(2);
}
const core = await import(pathToFileURL(join(CORE_DIST, 'index.js')).href);

// ---------------------------------------------------------------------------
// Case documents. Each isolates one thing an editor integration has to get
// right; `md` wraps a diagram in a fence under two lines of prose.
// ---------------------------------------------------------------------------

const F = '```';
const md = (body, open = `${F}mermaid`, close = F) =>
  `# Title\n\n${open}\n${body}\n${close}\n\nAfter.\n`;

const CASES = [
  ['mmd: unclosed bracket', 'a.mmd', 'flowchart TD\n  A[open --> B\n'],
  ['mmd: valid', 'b.mmd', 'flowchart TD\n  A --> B\n'],
  ['md: unclosed bracket', 'a.md', md('flowchart TD\n  A[open --> B')],
  [
    'md: second fence broken',
    'b.md',
    `${md('flowchart TD\n  A --> B')}\n${md('sequenceDiagram\n  A->>B hi')}`,
  ],
  [
    'md: tilde fence',
    'c.md',
    md('flowchart TD\n  A[open --> B', '~~~mermaid', '~~~'),
  ],
  [
    'md: fence in a list item',
    'd.md',
    `1. Step:\n\n   ${F}mermaid\n   flowchart TD\n     A[open --> B\n   ${F}\n`,
  ],
  [
    'md: fence in a block quote',
    'e.md',
    `> ${F}mermaid\n> flowchart TD\n>   A[open --> B\n> ${F}\n`,
  ],
  [
    'md: front matter above the defect',
    'f.md',
    md('---\ntitle: T\n---\n%% note\nflowchart TD\n  A[open --> B'),
  ],
  [
    'md: unclosed fence',
    'g.md',
    `# T\n\n${F}mermaid\nflowchart TD\n  A --> B\n`,
  ],
  ['md: empty fence', 'h.md', md('')],
  ['md: unknown diagram type', 'i.md', md('flowchrt TD\n  A --> B')],
  [
    'md: duplicate edge and self-loop',
    'j.md',
    md('flowchart TD\n  A --> B\n  A --> B\n  C --> C'),
  ],
  [
    'md: duplicate participant',
    'k.md',
    md('sequenceDiagram\n  participant A\n  participant A\n  A->>B: hi'),
  ],
  [
    'md: duplicate gitGraph commit id',
    'l.md',
    md('gitGraph\n  commit id: "a"\n  commit id: "a"'),
  ],
  [
    'md: style for an unknown node',
    'm.md',
    md('flowchart TD\n  A --> B\n  style Z fill:#f00'),
  ],
  [
    'md: suppression directive',
    'n.md',
    md(
      'flowchart TD\n  A --> B\n  %% mermaid-lint-disable-next-line no-duplicate-edges: drawn twice on purpose\n  A --> B',
    ),
  ],
  ['md: fixable arrow typo', 'o.md', md('flowchart TD\n  A -> B')],
  [
    'md: CRLF line endings',
    'p.md',
    md('flowchart TD\n  A[open --> B').replace(/\n/g, '\r\n'),
  ],
];

// ---------------------------------------------------------------------------
// A minimal LSP client: Content-Length framing over the server's stdio.
// ---------------------------------------------------------------------------

const UPSTREAM_CLI = join(
  ROOT,
  'node_modules/@mermaid-js/language-server/dist/cli.js',
);
const RULES_SERVER = join(ROOT, 'scripts/lib/mermaid13-rules-server.mjs');

function startServer(initializationOptions, entry = UPSTREAM_CLI) {
  if (!existsSync(UPSTREAM_CLI)) {
    console.error('@mermaid-js/language-server not found; run `pnpm install`.');
    process.exit(2);
  }
  const child = spawn(process.execPath, [entry, '--stdio'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buffer = Buffer.alloc(0);
  let nextId = 1;
  const pending = new Map();
  const diagnostics = new Map();
  const waiters = new Map();

  child.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd < 0) return;
      const length = Number(
        /Content-Length: (\d+)/i.exec(buffer.subarray(0, headerEnd))?.[1],
      );
      if (buffer.length < headerEnd + 4 + length) return;
      const message = JSON.parse(
        buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString(),
      );
      buffer = buffer.subarray(headerEnd + 4 + length);
      if (message.id !== undefined && message.method === undefined) {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      } else if (message.method === 'textDocument/publishDiagnostics') {
        const { uri } = message.params;
        diagnostics.set(uri, message.params);
        waiters.get(uri)?.(message.params);
        waiters.delete(uri);
      } else if (message.id !== undefined) {
        // A request from the server (e.g. client/registerCapability).
        send({ jsonrpc: '2.0', id: message.id, result: null });
      }
    }
  });

  function send(message) {
    const body = Buffer.from(JSON.stringify(message));
    child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    child.stdin.write(body);
  }
  const request = (method, params) =>
    new Promise((done) => {
      const id = nextId++;
      pending.set(id, done);
      send({ jsonrpc: '2.0', id, method, params });
    });
  const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
  /** The next diagnostics pushed for `uri`, or `null` after `ms` of silence. */
  const nextDiagnostics = (uri, ms = 1500) =>
    new Promise((done) => {
      const timer = setTimeout(() => {
        waiters.delete(uri);
        done(null);
      }, ms);
      waiters.set(uri, (params) => {
        clearTimeout(timer);
        done(params);
      });
    });

  return {
    request,
    notify,
    nextDiagnostics,
    async initialize() {
      const reply = await request('initialize', {
        processId: process.pid,
        rootUri: null,
        capabilities: {
          textDocument: {
            publishDiagnostics: { relatedInformation: true },
            hover: { contentFormat: ['markdown', 'plaintext'] },
            codeAction: {},
          },
        },
        initializationOptions,
      });
      notify('initialized', {});
      return reply.result;
    },
    async stop() {
      await request('shutdown', null);
      notify('exit', null);
    },
  };
}

// ---------------------------------------------------------------------------

const oneLine = (s) => s.split('\n')[0].slice(0, 76);

/** What the extension shows: `lintMarkdown`, 1-indexed, default rules. */
async function ours(file, text) {
  const found = await core.lintMarkdown(file, text);
  return found.map(
    (d) =>
      `${d.line}:${d.column ?? '-'} ${d.severity} [${d.ruleId}] ${oneLine(d.message)}${d.fixable ? ' (quick-fix)' : ''}`,
  );
}

const SEVERITY = { 1: 'error', 2: 'warning', 3: 'info', 4: 'hint' };
/** Upstream's diagnostics, converted to 1-indexed to read beside ours. */
const theirs = (params) =>
  params.diagnostics.map((d) => {
    const { start, end } = d.range;
    const related = d.relatedInformation?.length
      ? ` (+${d.relatedInformation.length} related)`
      : '';
    return (
      `${start.line + 1}:${start.character + 1}-${end.line + 1}:${end.character + 1} ` +
      `${SEVERITY[d.severity]} [${d.code}] ${oneLine(d.message)}${related}`
    );
  });

const languageId = (file) => (file.endsWith('.md') ? 'markdown' : 'mermaid');
const uriOf = (file) => `file:///probe/${file}`;

const startedAt = performance.now();
const server = startServer({ mermaid: { markdown: true } });
const init = await server.initialize();
const startupMs = performance.now() - startedAt;

console.log('== diagnostics, case by case ==');
for (const [name, file, text] of CASES) {
  const uri = uriOf(file);
  const waiting = server.nextDiagnostics(uri);
  server.notify('textDocument/didOpen', {
    textDocument: { uri, languageId: languageId(file), version: 1, text },
  });
  const pushed = await waiting;
  console.log(`\n${name}`);
  const mine = await ours(file, text);
  console.log(`  extension: ${mine.length ? '' : '(nothing)'}`);
  for (const line of mine) console.log(`    ${line}`);
  if (!pushed) {
    console.log('  upstream:  (no diagnostics pushed)');
    continue;
  }
  const upstream = theirs(pushed);
  console.log(`  upstream:  ${upstream.length ? '' : '(nothing)'}`);
  for (const line of upstream) console.log(`    ${line}`);
}

console.log('\n== what the server advertises ==');
const caps = init.capabilities;
for (const key of Object.keys(caps).sort()) {
  const value = caps[key];
  console.log(
    `  ${key}: ${typeof value === 'object' ? JSON.stringify(value).slice(0, 90) : value}`,
  );
}
console.log(`  codeActionProvider: ${caps.codeActionProvider ?? '(absent)'}`);

// Hover inside a fence, to show the Markdown opt-in maps positions both ways.
const hoverDoc = uriOf('a.md');
const hover = await server.request('textDocument/hover', {
  textDocument: { uri: hoverDoc },
  position: { line: 3, character: 3 },
});
console.log(
  `\n  hover on \`flowchart\` in a Markdown fence: ${
    hover.result
      ? oneLine(
          typeof hover.result.contents === 'string'
            ? hover.result.contents
            : (hover.result.contents.value ?? ''),
        )
      : '(nothing)'
  }`,
);

// Without the opt-in the server should say nothing about Markdown at all.
const plain = startServer({});
await plain.initialize();
const [, , brokenMd] = CASES.find(([, file]) => file === 'a.md');
const plainUri = uriOf('a.md');
const plainWait = plain.nextDiagnostics(plainUri, 1000);
plain.notify('textDocument/didOpen', {
  textDocument: {
    uri: plainUri,
    languageId: 'markdown',
    version: 1,
    text: brokenMd,
  },
});
const plainPushed = await plainWait;
console.log(
  `  broken Markdown fence without \`mermaid.markdown\`: ${
    plainPushed?.diagnostics.length
      ? `${plainPushed.diagnostics.length} diagnostic(s)`
      : 'nothing reported'
  }`,
);
await plain.stop();

// ---------------------------------------------------------------------------
// Option 2 of #184: one server carrying both. Upstream's server is started
// with facet rows that add mermaid-lint's rules to each diagram's parse.
// ---------------------------------------------------------------------------

console.log("\n== upstream's server with mermaid-lint's rules added ==");
const combined = startServer({ mermaid: { markdown: true } }, RULES_SERVER);
const combinedInit = await combined.initialize();
for (const file of ['a.md', 'j.md', 'k.md', 'l.md', 'm.md', 'n.md']) {
  const [name, , text] = CASES.find(([, f]) => f === file);
  const uri = uriOf(file);
  const pushedSoon = combined.nextDiagnostics(uri);
  combined.notify('textDocument/didOpen', {
    textDocument: { uri, languageId: 'markdown', version: 1, text },
  });
  const pushed = await pushedSoon;
  console.log(`\n${name}`);
  const lines = pushed ? theirs(pushed) : [];
  if (!lines.length) console.log('    (nothing)');
  for (const line of lines) console.log(`    ${line}`);
}
const combinedRename = await combined.request('textDocument/rename', {
  textDocument: { uri: uriOf('j.md') },
  position: { line: 4, character: 2 },
  newName: 'Start',
});
const renameEdits = Object.values(combinedRename.result?.changes ?? {}).flat();
console.log(
  `\n  rename of node \`A\` still works: ${renameEdits.length} edit(s); ` +
    `hover advertised: ${combinedInit.capabilities.hoverProvider === true}`,
);
await combined.stop();

// ---------------------------------------------------------------------------
// Edit latency: a Markdown document of 20 fences, one of them broken, with a
// one-character edit per round. The extension's own debounce (300 ms by
// default) is not included in its figure.
// ---------------------------------------------------------------------------

const big = Array.from({ length: 20 }, (_, i) =>
  md(
    i === 11
      ? 'classDiagram\n  class A {\n    +foo()\n  class B'
      : `flowchart TD\n  A${i} --> B${i}\n  B${i} --> C${i}[Label ${i}]`,
  ),
).join('\n');
const bigUri = uriOf('big.md');
let waiting = server.nextDiagnostics(bigUri);
server.notify('textDocument/didOpen', {
  textDocument: { uri: bigUri, languageId: 'markdown', version: 1, text: big },
});
await waiting;
await core.lintMarkdown('big.md', big);

const median = (values) =>
  [...values].sort((a, b) => a - b)[values.length >> 1];
const upstreamMs = [];
const oursMs = [];
for (let i = 0; i < edits; i++) {
  const text = `${big}\nedit ${i}\n`;
  waiting = server.nextDiagnostics(bigUri, 5000);
  let start = performance.now();
  server.notify('textDocument/didChange', {
    textDocument: { uri: bigUri, version: i + 2 },
    contentChanges: [{ text }],
  });
  await waiting;
  upstreamMs.push(performance.now() - start);
  start = performance.now();
  await core.lintMarkdown('big.md', text);
  oursMs.push(performance.now() - start);
}
console.log('\n== speed ==');
console.log(
  `  upstream server, spawn to initialized: ${startupMs.toFixed(0)} ms`,
);
console.log(
  `  one edit to a 20-fence Markdown file, median of ${edits}: ` +
    `extension (lintMarkdown) ${median(oursMs).toFixed(1)} ms, ` +
    `upstream (didChange to publishDiagnostics) ${median(upstreamMs).toFixed(1)} ms`,
);

await server.stop();
