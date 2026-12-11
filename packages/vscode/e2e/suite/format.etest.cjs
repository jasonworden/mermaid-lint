const path = require('node:path');
const vscode = require('vscode');
const { test } = require('zora');
const { executeCommand } = require('./host.cjs');

// The workspace runTest.cjs opens; its .mermaidlintrc sets fmt.indent to 2.
const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures', 'fmt');
const OPTIONS = { tabSize: 4, insertSpaces: true };

async function open(name) {
  const uri = vscode.Uri.file(path.join(FIXTURE_DIR, name));
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc);
  return doc;
}

async function formatEdits(doc) {
  return (
    (await executeCommand(
      'vscode.executeFormatDocumentProvider',
      doc.uri,
      OPTIONS,
    )) ?? []
  );
}

// What the document would read after the edits, without touching it.
function applied(doc, edits) {
  const text = doc.getText();
  const ordered = [...edits].sort(
    (a, b) => doc.offsetAt(b.range.start) - doc.offsetAt(a.range.start),
  );
  let out = text;
  for (const e of ordered) {
    out =
      out.slice(0, doc.offsetAt(e.range.start)) +
      e.newText +
      out.slice(doc.offsetAt(e.range.end));
  }
  return out;
}

// Put a document back to `original` and save it, so the fixture on disk ends
// as it started and no dirty editor is left behind.
async function restore(doc, original) {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    doc.uri,
    new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)),
    original,
  );
  await vscode.workspace.applyEdit(edit);
  await doc.save();
}

async function setMarkdownFormatting(on) {
  await vscode.workspace
    .getConfiguration('mermaidLint')
    .update('format.markdown', on, vscode.ConfigurationTarget.Global);
}

test('mermaid-lint-vscode formatting (real VS Code host)', async (t) => {
  // Providers register during activation, which opening a file only starts;
  // without this the first request can beat them and see no formatter, and
  // the "no Markdown formatter" check below would pass for the wrong reason.
  await vscode.extensions
    .getExtension('mermaid-lint.mermaid-lint-vscode')
    .activate();

  await t.test('Format Document on a .mmd file uses fmt.indent', async (t) => {
    const doc = await open('unformatted.mmd');
    const edits = await formatEdits(doc);
    t.ok(edits.length > 0, 'returns edits');
    t.eq(
      applied(doc, edits),
      'flowchart LR\n  subgraph S\n    A --> B\n  end\n',
      'laid out with 2-space indent from .mermaidlintrc, not the editor tabSize',
    );
  });

  await t.test(
    'Markdown is not formatted unless mermaidLint.format.markdown is on',
    async (t) => {
      const doc = await open('unformatted.md');
      t.eq((await formatEdits(doc)).length, 0, 'no provider for Markdown');
    },
  );

  await t.test(
    'Format Document on Markdown formats only the Mermaid block',
    async (t) => {
      await setMarkdownFormatting(true);
      try {
        const doc = await open('unformatted.md');
        // The provider registers on the configuration change event.
        let edits = [];
        for (let i = 0; i < 25 && edits.length === 0; i++) {
          edits = await formatEdits(doc);
          if (edits.length === 0) await new Promise((r) => setTimeout(r, 200));
        }
        const original = doc.getText();
        const formatted = applied(doc, edits);
        t.eq(
          formatted,
          original.replace(
            'sequenceDiagram\nloop every minute\nA->>B: ping\nend',
            'sequenceDiagram\n  loop every minute\n    A->>B: ping\n  end',
          ),
          'block re-indented with fmt.indent; prose untouched',
        );
      } finally {
        await setMarkdownFormatting(undefined);
      }
    },
  );

  await t.test(
    'the format command works on Markdown with the setting off',
    async (t) => {
      const doc = await open('unformatted.md');
      const original = doc.getText();
      const applied = await vscode.commands.executeCommand(
        'mermaidLint.formatDiagrams',
      );
      t.ok(applied, 'command applied an edit');
      t.ok(
        doc.getText().includes('  loop every minute\n    A->>B: ping'),
        'block formatted',
      );
      await restore(doc, original);
      t.eq(doc.getText(), original, 'restored');
    },
  );
});
