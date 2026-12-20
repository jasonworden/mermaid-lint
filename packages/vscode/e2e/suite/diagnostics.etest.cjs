const path = require('node:path');
const vscode = require('vscode');
const { test } = require('zora');

// Shared with the human-facing demo: packages/vscode/demo/.
const DEMO_DIR = path.join(__dirname, '..', '..', 'demo');

function waitForDiagnostics(uri, predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      const d = vscode.languages.getDiagnostics(uri);
      if (predicate(d)) return resolve(d);
      if (Date.now() > deadline)
        return reject(new Error(`timeout; got ${JSON.stringify(d)}`));
      setTimeout(tick, 200);
    };
    tick();
  });
}

// "22.15.1" → [22, 15, 1]; compares as a tuple.
const parseVersion = (v) =>
  v
    .replace(/^[^\d]*/, '')
    .split('.')
    .map(Number);
const atLeast = (have, floor) => {
  for (let i = 0; i < 3; i++) {
    if (have[i] !== floor[i]) return have[i] > floor[i];
  }
  return true;
};

test('mermaid-lint-vscode (real VS Code host)', async (t) => {
  // The extension runs on the Node VS Code bundles, not the user's. engines.vscode
  // is chosen so that Node satisfies engines.node (what core and mermaid need);
  // run against the declared minimum (VSCODE_TEST_VERSION=min) this proves it.
  await t.test('extension host Node satisfies engines.node', (t) => {
    const { engines } = require(
      path.join(__dirname, '..', '..', 'package.json'),
    );
    const floor = parseVersion(engines.node);
    t.ok(
      atLeast(parseVersion(process.versions.node), floor),
      `VS Code ${vscode.version} host Node ${process.versions.node} >= ${floor.join('.')}`,
    );
  });

  await t.test(
    'flags an invalid .mmd file with an Error diagnostic',
    async (t) => {
      const uri = vscode.Uri.file(path.join(DEMO_DIR, 'bad.mmd'));
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
      const diags = await waitForDiagnostics(uri, (d) => d.length >= 1, 25000);
      t.eq(diags[0].severity, vscode.DiagnosticSeverity.Error, 'severity');
      t.eq(diags[0].source, 'mermaid-lint', 'source');
      t.eq(diags[0].range.start.line, 1, 'line (0-indexed body line 2)');
    },
  );

  await t.test(
    'lints a .mermaid file as one diagram, with the mermaid language',
    async (t) => {
      const uri = vscode.Uri.file(
        path.join(__dirname, '..', 'fixtures', 'mermaid-ext', 'bad.mermaid'),
      );
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
      t.eq(doc.languageId, 'mermaid', 'language');
      const diags = await waitForDiagnostics(uri, (d) => d.length >= 1, 25000);
      t.eq(diags[0].severity, vscode.DiagnosticSeverity.Error, 'severity');
      t.eq(diags[0].source, 'mermaid-lint', 'source');
      t.eq(diags[0].range.start.line, 1, 'line (0-indexed body line 2)');
    },
  );

  await t.test(
    'gives a mermaid warning its context as related information',
    async (t) => {
      const uri = vscode.Uri.file(
        path.join(__dirname, '..', 'fixtures', 'related', 'venn.mmd'),
      );
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
      const diags = await waitForDiagnostics(
        uri,
        (d) => d.some((x) => x.message.startsWith('mermaid/VENN_DUPLICATE')),
        25000,
      );
      const dup = diags.find((x) =>
        x.message.startsWith('mermaid/VENN_DUPLICATE'),
      );
      t.eq(dup.range.start.line, 3, 'line (0-indexed body line 4)');
      const [related] = dup.relatedInformation ?? [];
      t.ok(related, 'has related information');
      t.eq(related.location.uri.toString(), uri.toString(), 'same document');
      t.eq(related.location.range.start.line, 1, 'first declared on line 2');
      t.eq(related.message, 'First declared here: `set A`.', 'message');
    },
  );

  await t.test('reports no diagnostics for a valid .md file', async (t) => {
    const uri = vscode.Uri.file(path.join(DEMO_DIR, 'good.md'));
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);
    // give the extension time to (not) produce diagnostics
    await new Promise((r) => setTimeout(r, 4000));
    t.eq(vscode.languages.getDiagnostics(uri).length, 0, 'no diagnostics');
  });
});
