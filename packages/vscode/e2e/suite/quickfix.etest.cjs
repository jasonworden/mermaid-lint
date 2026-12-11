const path = require('node:path');
const vscode = require('vscode');
const { test } = require('zora');
const { executeCommand } = require('./host.cjs');

// The workspace runTest.cjs opens; its .mermaidlintrc leaves `fences` at the
// default (backtick and tilde).
const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures', 'fmt');
const FIX_ACTION_TITLE = 'Fix auto-fixable Mermaid issues';

test('mermaid-lint-vscode quick-fix (real VS Code host)', async (t) => {
  await vscode.extensions
    .getExtension('mermaid-lint.mermaid-lint-vscode')
    .activate();

  await t.test('offers the quick-fix on a ~~~mermaid block', async (t) => {
    const uri = vscode.Uri.file(path.join(FIXTURE_DIR, 'quickfix-tilde.md'));
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);
    const line = doc.getText().split('\n').indexOf('  A -> B');
    // The other suites run alongside this one, opening editors and setting
    // off their own code-action requests; while they do, the host now and
    // then answers without this provider's action, or cancels the request
    // (which `executeCommand` from host.cjs retries). Ask again briefly, as
    // the formatting suite does for its provider.
    let fix;
    for (let i = 0; i < 25 && !fix; i++) {
      const actions =
        (await executeCommand(
          'vscode.executeCodeActionProvider',
          uri,
          new vscode.Range(line, 0, line, 0),
          vscode.CodeActionKind.QuickFix.value,
        )) ?? [];
      fix = actions.find((a) => a.title === FIX_ACTION_TITLE);
      if (!fix) await new Promise((r) => setTimeout(r, 200));
    }
    t.ok(fix, 'quick-fix offered');
    if (!fix) return;
    const [[, edits]] = fix.edit.entries();
    t.eq(edits.length, 1, 'one whole-document edit');
    t.eq(
      edits[0].newText,
      doc.getText().replace('  A -> B', '  A --> B'),
      'arrow fixed inside the tilde fence; nothing else changed',
    );
  });
});
