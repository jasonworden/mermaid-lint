import { dirname } from 'node:path';
import type { MermaidSetting, RulesConfig } from '@mermaid-lint/core';
import * as vscode from 'vscode';
import { loadCore } from './core.js';
import {
  type MermaidDiagnostic,
  type MermaidRelated,
  computeMermaidDiagnostics,
  configErrorDiagnostics,
  isDiagramFile,
} from './diagnostics.js';
import { computeFix } from './fix.js';
import { computeFormatEdits } from './format.js';
import {
  findMermaidOwner,
  jsConfigRefusal,
  resolveWorkspaceMermaid,
} from './mermaid-trust.js';

const SOURCE = 'mermaid-lint';
const FIX_ACTION_TITLE = 'Fix auto-fixable Mermaid issues';

function isEligible(doc: vscode.TextDocument): boolean {
  if (doc.uri.scheme !== 'file') return false;
  return doc.languageId === 'markdown' || isDiagramFile(doc.fileName);
}

function isMermaidFile(doc: vscode.TextDocument): boolean {
  return doc.languageId === 'mermaid' || isDiagramFile(doc.fileName);
}

function toRange(d: MermaidRelated): vscode.Range {
  return new vscode.Range(d.startLine, d.startCol, d.endLine, d.endCol);
}

/** The diagnostic to show for `d`, its related locations in the same `uri`. */
function toVscodeDiagnostic(
  uri: vscode.Uri,
  d: MermaidDiagnostic,
): vscode.Diagnostic {
  const diag = new vscode.Diagnostic(
    toRange(d),
    d.message,
    d.severity === 'error'
      ? vscode.DiagnosticSeverity.Error
      : vscode.DiagnosticSeverity.Warning,
  );
  diag.source = SOURCE;
  if (d.related !== undefined) {
    diag.relatedInformation = d.related.map(
      (r) =>
        new vscode.DiagnosticRelatedInformation(
          new vscode.Location(uri, toRange(r)),
          r.message,
        ),
    );
  }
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
    render?: boolean;
    /** The config file, whose directory is where a project's mermaid is found. */
    configPath?: string;
  };

  // A warning is shown once per workspace folder and message.
  const warned = new Set<string>();
  function warnOnce(folderKey: string, message: string): void {
    const key = `${folderKey}\n${message}`;
    if (warned.has(key)) return;
    warned.add(key);
    void vscode.window.showWarningMessage(message);
  }

  // Per-folder config cache; cleared when a config file changes or trust is
  // granted.
  const configCache = new Map<string, Promise<FolderConfig>>();
  function getConfig(doc: vscode.TextDocument): Promise<FolderConfig> {
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const key = folder?.uri.fsPath ?? '';
    let cached = configCache.get(key);
    if (!cached) {
      cached = loadFolderConfig(folder?.uri.fsPath).catch(() => ({}));
      configCache.set(key, cached);
    }
    return cached;
  }

  // Reach findConfig through the dynamic-import bridge so the bundle never
  // statically require()s the ESM-only core (which would crash at load).
  // A JavaScript config runs the project's code, so the first search refuses
  // one; it is loaded only from inside a trusted folder (the search walks up
  // past the folder), and otherwise defaults are used, with a warning.
  async function loadFolderConfig(
    folder: string | undefined,
  ): Promise<FolderConfig> {
    const { findConfig, JavaScriptConfigError } = await loadCore();
    let found: Awaited<ReturnType<typeof findConfig>>;
    try {
      found = await findConfig(folder, { javascript: false });
    } catch (err: unknown) {
      if (!(err instanceof JavaScriptConfigError)) throw err;
      const refusal = jsConfigRefusal(
        err.path,
        folder,
        vscode.workspace.isTrusted,
      );
      if (refusal) {
        warnOnce(folder ?? '', refusal);
        return {};
      }
      found = await findConfig(folder);
    }
    return found ? { ...found.config, configPath: found.path } : {};
  }

  // "mermaid": "project" runs the project's code, so it is honored only in a
  // trusted workspace, from a config (and a mermaid) inside the file's
  // workspace folder. Otherwise the bundled copy is used, with a warning.
  async function mermaidFor(doc: vscode.TextDocument, cfg: FolderConfig) {
    const { getEngineVersions } = await loadCore();
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath;
    const { source, warning } = resolveWorkspaceMermaid({
      setting: cfg.mermaid,
      configPath: cfg.configPath,
      folder,
      trusted: vscode.workspace.isTrusted,
      bundledVersion: getEngineVersions().mermaid,
      mermaidOwner:
        cfg.mermaid === 'project' && cfg.configPath
          ? findMermaidOwner(dirname(cfg.configPath))
          : undefined,
    });
    if (warning) warnOnce(folder ?? '', warning);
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
    // An invalid setting is a config error, as in the CLI and MCP server:
    // one diagnostic on line 1, not a lint with a value silently ignored.
    // Only on a document with a diagram, so a Markdown file with nothing to
    // lint is left alone.
    const problem = (await loadCore()).validateConfig(cfg);
    if (problem) {
      const diags = await configErrorDiagnostics(
        doc.fileName,
        doc.getText(),
        problem,
      );
      if (doc.version !== versionAtStart) return;
      collection.set(
        doc.uri,
        diags.map((d) => toVscodeDiagnostic(doc.uri, d)),
      );
      return;
    }
    const diags = await computeMermaidDiagnostics(doc.fileName, doc.getText(), {
      semantic: cfg.semantic,
      strict: cfg.strict,
      fences: cfg.fences,
      rules: cfg.rules,
      mermaid: await mermaidFor(doc, cfg),
      render: cfg.render,
    });
    // Drop stale results: a newer edit superseded this run.
    if (doc.version !== versionAtStart) return;
    collection.set(
      doc.uri,
      diags.map((d) => toVscodeDiagnostic(doc.uri, d)),
    );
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
  // config's `fences` and `rules`, as `mermaid-lint --fix` does.
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      [
        { scheme: 'file', language: 'markdown' },
        { scheme: 'file', pattern: '**/*.{mmd,mermaid}' },
      ],
      {
        async provideCodeActions(doc) {
          // No text guard here: core's fixText finds the blocks with the
          // config's fences (tilde included), and diagnostics have already
          // loaded core for any Markdown file that is open.
          const cfg = await getConfig(doc);
          const fixed = await computeFix(doc.fileName, doc.getText(), {
            fences: cfg.fences,
            rules: cfg.rules,
            semantic: cfg.semantic,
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
    // A `mermaid` document not saved as .mmd or .mermaid (untitled, say) is
    // still one diagram; core picks that mode from the extension.
    const path =
      mmd && !isDiagramFile(doc.fileName)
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

  // .mmd and .mermaid files: always. Such a file is nothing but a diagram,
  // so this extension is the natural formatter for it.
  const mmdSelector: vscode.DocumentSelector = [
    { language: 'mermaid' },
    { pattern: '**/*.{mmd,mermaid}' },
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
