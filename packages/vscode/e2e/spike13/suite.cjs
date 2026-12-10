// SPIKE (#229, #184): runs inside the VS Code extension host. Opens each case
// document in an editor and reports the diagnostics VS Code holds for it,
// grouped by the extension that produced them, then exercises quick-fix, hover
// and rename through VS Code's own commands.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const F = '```';
const md = (body) => `# Title\n\n${F}mermaid\n${body}\n${F}\n\nAfter.\n`;

const CASES = [
  ['unclosed bracket (.mmd)', 'a.mmd', 'flowchart TD\n  A[open --> B\n'],
  ['unclosed bracket (Markdown)', 'a.md', md('flowchart TD\n  A[open --> B')],
  [
    'duplicate edge and self-loop',
    'j.md',
    md('flowchart TD\n  A --> B\n  A --> B\n  C --> C'),
  ],
  [
    'duplicate gitGraph commit id',
    'l.md',
    md('gitGraph\n  commit id: "a"\n  commit id: "a"'),
  ],
  [
    'style for an unknown node',
    'm.md',
    md('flowchart TD\n  A --> B\n  style Z fill:#f00'),
  ],
  ['arrow typo', 'o.md', md('flowchart TD\n  A -> B')],
  [
    'suppressed duplicate edge',
    'n.md',
    md(
      'flowchart TD\n  A --> B\n  %% mermaid-lint-disable-next-line no-duplicate-edges: drawn twice on purpose\n  A --> B',
    ),
  ],
  ['unclosed fence', 'g.md', `# T\n\n${F}mermaid\nflowchart TD\n  A --> B\n`],
  ['valid diagram', 'v.md', md('flowchart TD\n  A --> B')],
];

const SEVERITY = ['error', 'warning', 'info', 'hint'];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const show = (d) =>
  `${d.range.start.line + 1}:${d.range.start.character + 1}-` +
  `${d.range.end.line + 1}:${d.range.end.character + 1} ${SEVERITY[d.severity]} ` +
  `${String(d.message).split('\n')[0].slice(0, 70)}`;

/** Diagnostics for `uri` once they have stopped changing for 1.5 s. */
async function settled(uri) {
  let last = '';
  let stableSince = Date.now();
  const deadline = Date.now() + 20000;
  for (;;) {
    const now = vscode.languages.getDiagnostics(uri);
    const key = JSON.stringify(now.map((d) => [d.source, d.message, d.range]));
    if (key !== last) {
      last = key;
      stableSince = Date.now();
    }
    if (Date.now() - stableSince > 1500 || Date.now() > deadline) return now;
    await sleep(150);
  }
}

async function run() {
  const mode = process.env.SPIKE_MODE;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlvsc-spike13-'));
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'NOT OK'} - ${what}`);
    if (!ok) failures.push(what);
  };
  console.log(`\n=== VS Code ${vscode.version}, mode: ${mode} ===`);

  // Warm both extensions: the first document pays for activation and for the
  // server's start, which would otherwise look like missing diagnostics.
  const found = {};
  for (let pass = 0; pass < 2; pass++) {
    for (const [name, file, text] of CASES) {
      const uri = vscode.Uri.file(path.join(dir, file));
      if (pass === 0) fs.writeFileSync(uri.fsPath, text);
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
      const diagnostics = await settled(uri);
      if (pass === 0) continue;
      found[file] = diagnostics;
      console.log(`\n${name}`);
      const bySource = {};
      for (const d of diagnostics) {
        const source = d.source ?? '?';
        bySource[source] = bySource[source] ?? [];
        bySource[source].push(d);
      }
      if (!diagnostics.length) console.log('  (nothing)');
      for (const [source, list] of Object.entries(bySource)) {
        console.log(`  ${source}:`);
        for (const d of list) console.log(`    ${show(d)}`);
      }
    }
  }

  const from = (file, source) => found[file].filter((d) => d.source === source);
  const others = (file) =>
    found[file].filter((d) => d.source !== 'mermaid-lint');
  console.log('');
  check(from('a.mmd', 'mermaid-lint').length === 1, 'extension flags the .mmd');
  check(from('a.md', 'mermaid-lint').length === 1, 'extension flags the fence');
  check(
    from('g.md', 'mermaid-lint').length === 1,
    'extension reports the unclosed fence',
  );
  check(found['v.md'].length === 0, 'a valid diagram gets nothing from anyone');
  check(
    from('n.md', 'mermaid-lint').length === 0,
    'extension honours the suppression directive',
  );

  // Quick-fix, through VS Code's own code-action command.
  const typo = vscode.Uri.file(path.join(dir, 'o.md'));
  const actions = await vscode.commands.executeCommand(
    'vscode.executeCodeActionProvider',
    typo,
    new vscode.Range(4, 0, 4, 10),
  );
  console.log(
    `quick-fixes offered on the arrow typo: ${
      (actions ?? []).map((a) => a.title).join(' | ') || '(none)'
    }`,
  );
  check(
    (actions ?? []).some((a) => /Mermaid/.test(a.title)),
    'extension offers its Mermaid quick-fix',
  );

  // Hover and rename inside a fence. Asked in every mode, so the run without a
  // server shows VS Code's built-in Markdown support answers neither.
  const edges = vscode.Uri.file(path.join(dir, 'j.md'));
  const hover = await vscode.commands.executeCommand(
    'vscode.executeHoverProvider',
    edges,
    new vscode.Position(3, 2),
  );
  let renamed = 0;
  try {
    const rename = await vscode.commands.executeCommand(
      'vscode.executeDocumentRenameProvider',
      edges,
      new vscode.Position(4, 2),
      'Start',
    );
    renamed = rename ? rename.entries().flatMap(([, e]) => e).length : 0;
  } catch {
    // No rename provider for the position.
  }
  console.log(
    `inside a fence: ${(hover ?? []).length} hover(s), ${renamed} rename edit(s)`,
  );
  if (mode === 'none') {
    check((hover ?? []).length === 0, 'no hover without a server');
    check(renamed === 0, 'no rename without a server');
    check(
      Object.values(found).every((list) =>
        list.every((d) => d.source === 'mermaid-lint'),
      ),
      'every diagnostic is from mermaid-lint',
    );
  }

  if (mode !== 'none') {
    check(others('a.mmd').length === 1, 'server flags the .mmd');
    check(others('a.md').length === 1, 'server flags the Markdown fence');
    check(
      others('a.md')[0]?.range.start.line === 4,
      'server puts the Markdown defect on file line 5',
    );
    check(
      others('g.md').length === 0,
      'server is silent on the unclosed fence',
    );
    check(
      others('m.md').some((d) => /unknown node/i.test(d.message)),
      'server warns about the unknown styled node',
    );
    check((hover ?? []).length >= 1, 'server answers hover inside a fence');
    check(
      renamed >= 2,
      `server renames node A in the fence (${renamed} edits)`,
    );
    const ruleHits = others('j.md').filter((d) =>
      /duplicate edge/.test(d.message),
    );
    if (mode === 'rules') {
      check(ruleHits.length === 1, 'server reports our duplicate-edge rule');
      // The same duplicate edge under a directive: reported on j.md just
      // above, so silence here is the directive at work.
      check(
        others('n.md').length === 0,
        'server honours the suppression directive',
      );
    } else {
      check(ruleHits.length === 0, 'server has no duplicate-edge warning');
    }
    // Both extensions live: is the same defect reported twice?
    console.log(
      `same syntax error from both, on a.md: ${found['a.md'].length} diagnostics ` +
        `(${found['a.md'].map((d) => d.source).join(', ')})`,
    );
    console.log(
      `duplicate edge on j.md reported by: ${
        found['j.md']
          .filter((d) => /duplicate edge/.test(d.message))
          .map((d) => d.source)
          .join(', ') || '(nobody)'
      }`,
    );
  }

  fs.rmSync(dir, { recursive: true, force: true });
  if (failures.length) throw new Error(`failed: ${failures.join('; ')}`);
}
module.exports = { run };
