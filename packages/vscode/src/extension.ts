import { dirname } from 'node:path';
import type { MermaidSetting, RulesConfig } from '@mermaid-lint/core';
import * as vscode from 'vscode';
import { loadCore } from './core.js';
import {
  type MermaidDiagnostic,
  computeMermaidDiagnostics,
} from './diagnostics.js';
import { computeFix } from './fix.js';
import { computeFormatEdits } from './format.js';
import { resolveWorkspaceMermaid } from './mermaid-trust.js';

const SOURCE = 'mermaid-lint';
const FIX_ACTION_TITLE = 'Fix auto-fixable Mermaid issues';

function isEligible(doc: vscode.TextDocument): boolean {
  if (doc.uri.scheme !== 'file') return false;
  return doc.languageId === 'markdown' || doc.fileName.endsWith('.mmd');
}

function isMermaidFile(doc: vscode.TextDocument): boolean {
  return doc.languageId === 'mermaid' || doc.fileName.endsWith('.mmd');
}

function toRange(d: MermaidDiagnostic): vscode.Range {
  return new vscode.Range(d.startLine, d.startCol, d.endLine, d.endCol);
}

function toVscodeDiagnostic(d: MermaidDiagnostic): vscode.Diagnostic {
  const diag = new vscode.Diagnostic(
    toRange(d),
    d.message,
    d.severity === 'error'
      ? vscode.DiagnosticSeverity.Error
      : vscode.DiagnosticSeverity.Warning,
  );
  diag.source = SOURCE;
  return diag;
}

export function activate(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection(SOURCE);
  context.subscriptions.push(collection);

  // The subset of the mermaid-lint config the extension reads from a config
  // file. `rules` is threaded so the editor honors per-rule severity exactly
  // like the CLI does.
  type FolderConfig = {
    semantic?: boolean;
    strict?: boolean;
    fences?: ('backtick' | 'tilde')[];
    rules?: RulesConfig;
    fmt?: { indent?: number | 'tab' };
    mermaid?: MermaidSetting;
    /** Directory of the config file, where a project's mermaid is found. */
    configDir?: string;
  };

  // Per-folder config cache; cleared when a config file changes.
  const configCache = new Map<string, Promise<FolderConfig>>();
  function getConfig(doc: vscode.TextDocument): Promise<FolderConfig> {
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const key = folder?.uri.fsPath ?? '';
    let cached = configCache.get(key);
    if (!cached) {
      // Reach findConfig through the dynamic-import bridge so the bundle never
      // statically require()s the ESM-only core (which would crash at load).
      // A JavaScript config runs the project's code, so an untrusted workspace
      // never loads one (findConfig refuses it, and the catch below falls back
      // to defaults); granting trust clears this cache.
      cached = loadCore()
        .then(({ findConfig }) =>
          findConfig(folder?.uri.fsPath, {
            javascript: vscode.workspace.isTrusted,
          }),
        )
        .then(
          (found): FolderConfig =>
            found ? { ...found.config, configDir: dirname(found.path) } : {},
        )
        .catch(() => ({}));
      configCache.set(key, cached);
    }
    return cached;
  }

  // "mermaid": "project" runs the project's code, so it is honored only in a
  // trusted workspace. An untrusted one validates with the bundled copy and
  // says so, once per workspace folder.
  const warnedUntrusted = new Set<string>();
  async function mermaidFor(doc: vscode.TextDocument, cfg: FolderConfig) {
    const { getEngineVersions } = await loadCore();
    const { source, warning } = resolveWorkspaceMermaid(
      cfg.mermaid,
      cfg.configDir,
      vscode.workspace.isTrusted,
      getEngineVersions().mermaid,
    );
    const key = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath ?? '';
    if (warning && !warnedUntrusted.has(key)) {
      warnedUntrusted.add(key);
      void vscode.window.showWarningMessage(warning);
    }
    return source;
  }

  const debounceTimers = new Map<string, NodeJS.Timeout>();
  function debounceMs(): number {
    return vscode.workspace
      .getConfiguration('mermaidLint')
      .get<number>('delay', 300);
  }
  function enabled(): boolean {
    return vscode.workspace
      .getConfiguration('mermaidLint')
      .get<boolean>('enable', true);
  }

  async function validate(doc: vscode.TextDocument): Promise<void> {
    if (!enabled() || !isEligible(doc)) {
      collection.delete(doc.uri);
      return;
    }
    const versionAtStart = doc.version;
    const cfg = await getConfig(doc);
    const diags = await computeMermaidDiagnostics(doc.fileName, doc.getText(), {
      semantic: cfg.semantic,
      strict: cfg.strict,
      fences: cfg.fences,
      rules: cfg.rules,
      mermaid: await mermaidFor(doc, cfg),
    });
    // Drop stale results: a newer edit superseded this run.
    if (doc.version !== versionAtStart) return;
    collection.set(doc.uri, diags.map(toVscodeDiagnostic));
  }

  function scheduleValidate(doc: vscode.TextDocument): void {
    // Skip ineligible docs up front so edits to unrelated files don't churn
    // debounce timers (validate() re-checks eligibility too).
    if (!isEligible(doc)) return;
    const key = doc.uri.toString();
    const existing = debounceTimers.get(key);
    if (existing) clearTimeout(existing);
    debounceTimers.set(
      key,
      setTimeout(() => {
        debounceTimers.delete(key);
        void validate(doc);
      }, debounceMs()),
    );
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => void validate(doc)),
    vscode.workspace.onDidChangeTextDocument((e) =>
      scheduleValidate(e.document),
    ),
    vscode.workspace.onDidSaveTextDocument((doc) => void validate(doc)),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const key = doc.uri.toString();
      const t = debounceTimers.get(key);
      if (t) clearTimeout(t);
      debounceTimers.delete(key);
      collection.delete(doc.uri);
    }),
  );

  // Re-lint when a mermaid-lint config file changes.
  const configWatcher = vscode.workspace.createFileSystemWatcher(
    '**/{.mermaidlintrc,.mermaidlintrc.*,mermaid-lint.config.*,package.json}',
  );
  const clearAndRelint = (): void => {
    configCache.clear();
    for (const doc of vscode.workspace.textDocuments) void validate(doc);
  };
  configWatcher.onDidChange(clearAndRelint);
  configWatcher.onDidCreate(clearAndRelint);
  configWatcher.onDidDelete(clearAndRelint);
  context.subscriptions.push(
    configWatcher,
    // Trust can only be granted, never revoked, within a session: re-lint so
    // a "mermaid": "project" setting takes effect.
    vscode.workspace.onDidGrantWorkspaceTrust(clearAndRelint),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('mermaidLint.lintAllOpen', () => {
      for (const doc of vscode.workspace.textDocuments) void validate(doc);
    }),
  );

  // Quick-fix: apply core's fixText to the whole document, with the project
  // config's `fences`, as `mermaid-lint --fix` does.
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      [
        { scheme: 'file', language: 'markdown' },
        { scheme: 'file', pattern: '**/*.mmd' },
      ],
      {
        async provideCodeActions(doc) {
          // No text guard here: core's fixText finds the blocks with the
          // config's fences (tilde included), and diagnostics have already
          // loaded core for any Markdown file that is open.
          const cfg = await getConfig(doc);
          const fixed = await computeFix(doc.fileName, doc.getText(), {
            fences: cfg.fences,
          });
          if (fixed === null) return [];
          const action = new vscode.CodeAction(
            FIX_ACTION_TITLE,
            vscode.CodeActionKind.QuickFix,
          );
          const edit = new vscode.WorkspaceEdit();
          const fullRange = new vscode.Range(
            doc.positionAt(0),
            doc.positionAt(doc.getText().length),
          );
          edit.replace(doc.uri, fullRange, fixed);
          action.edit = edit;
          action.isPreferred = true;
          return [action];
        },
      },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
  );

  // Formatting: core's formatText, the same layout `mermaid-lint fmt` writes,
  // with the project config's `fences` and `fmt.indent`. The indent comes from
  // the config (or formatText's default), never the editor's tab size, so the
  // editor and `mermaid-lint fmt --check` in CI agree.
  async function formatEdits(
    doc: vscode.TextDocument,
    range?: vscode.Range,
  ): Promise<vscode.TextEdit[]> {
    const text = doc.getText();
    const mmd = isMermaidFile(doc);
    // Cheap guard: avoid loading core for Markdown files with no Mermaid.
    if (!mmd && !/(?:```|~~~)\s*mermaid/.test(text)) return [];
    const cfg = await getConfig(doc);
    // An invalid fmt.indent would lay the diagram out wrong rather than fail,
    // so refuse, as `mermaid-lint fmt` does, instead of guessing.
    const problem = (await loadCore()).validateConfig(cfg);
    if (problem) {
      void vscode.window.showWarningMessage(
        `Mermaid Lint: not formatting, the mermaid-lint config is invalid: ${problem}`,
      );
      return [];
    }
    // A `mermaid` document not saved as .mmd (untitled, say) is still one
    // diagram; core picks that mode from the extension.
    const path =
      mmd && !doc.fileName.endsWith('.mmd')
        ? `${doc.fileName}.mmd`
        : doc.fileName;
    const edits = await computeFormatEdits(path, text, {
      fences: cfg.fences,
      indent: cfg.fmt?.indent,
      range: range && { startLine: range.start.line, endLine: range.end.line },
    });
    return edits.map(
      (e) =>
        new vscode.TextEdit(
          new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)),
          e.newText,
        ),
    );
  }

  const formatter: vscode.DocumentFormattingEditProvider &
    vscode.DocumentRangeFormattingEditProvider = {
    provideDocumentFormattingEdits: (doc) => formatEdits(doc),
    provideDocumentRangeFormattingEdits: (doc, range) =>
      formatEdits(doc, range),
  };

  // .mmd files: always. A .mmd file is nothing but a diagram, so this
  // extension is the natural formatter for it.
  const mmdSelector: vscode.DocumentSelector = [
    { language: 'mermaid' },
    { pattern: '**/*.mmd' },
  ];
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider(
      mmdSelector,
      formatter,
    ),
    vscode.languages.registerDocumentRangeFormattingEditProvider(
      mmdSelector,
      formatter,
    ),
  );

  // Markdown: only when `mermaidLint.format.markdown` is on. VS Code runs one
  // formatter per document, and a second Markdown formatter makes Format
  // Document (and format on save) stop and ask which to use for anyone who
  // already formats Markdown with Prettier or similar and never set a
  // default. The command below formats the diagrams without that choice.
  let markdownFormatter: vscode.Disposable | undefined;
  function syncMarkdownFormatter(): void {
    const on = vscode.workspace
      .getConfiguration('mermaidLint')
      .get<boolean>('format.markdown', false);
    if (on && !markdownFormatter) {
      const selector: vscode.DocumentSelector = { language: 'markdown' };
      markdownFormatter = vscode.Disposable.from(
        vscode.languages.registerDocumentFormattingEditProvider(
          selector,
          formatter,
        ),
        vscode.languages.registerDocumentRangeFormattingEditProvider(
          selector,
          formatter,
        ),
      );
    } else if (!on && markdownFormatter) {
      markdownFormatter.dispose();
      markdownFormatter = undefined;
    }
  }
  syncMarkdownFormatter();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mermaidLint.format.markdown')) {
        syncMarkdownFormatter();
      }
    }),
    { dispose: () => markdownFormatter?.dispose() },
  );

  // Format only the Mermaid diagrams in the active file, whatever formatter
  // the file's language uses.
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'mermaidLint.formatDiagrams',
      async (): Promise<boolean> => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) return false;
        const doc = editor.document;
        if (doc.languageId !== 'markdown' && !isMermaidFile(doc)) return false;
        const edits = await formatEdits(doc);
        if (edits.length === 0) return false;
        const edit = new vscode.WorkspaceEdit();
        edit.set(doc.uri, edits);
        return vscode.workspace.applyEdit(edit);
      },
    ),
  );

  // Lint everything already open at activation.
  for (const doc of vscode.workspace.textDocuments) void validate(doc);
}

export function deactivate(): void {}
