import { indentWithTab } from '@codemirror/commands';
// The playground page's behaviour. Everything that judges or rewrites the text
// is core's (`@mermaid-lint/core/browser`): this file only gathers input,
// calls it, and shows what came back.
import {
  type Diagnostic as CmDiagnostic,
  setDiagnostics,
} from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { resolveMermaidConfig } from '@merfolk-js/astro-mermaid-kit/mermaid-config';
import {
  type Diagnostic,
  type MermaidLintConfig,
  extractMermaidBlocks,
  fixAndFormat,
  fixText,
  formatTextWithReport,
  lintDocument,
  resolveRules,
  validateConfig,
} from '@mermaid-lint/core/browser';
import { basicSetup } from 'codemirror';
import { MERMAID_OPTIONS } from '../mermaid-options';
import type { PlaygroundExample } from './examples';
import {
  LONG_LINK,
  type Mode,
  type PlaygroundState,
  decodeState,
  encodeState,
} from './share';

/** The `ruleId` core gives a diagram mermaid.js cannot parse. */
const SYNTAX_RULE = 'mermaid';

/** The colour mode Starlight's theme switch has set, as the kit reads it. */
const currentMode = (): 'light' | 'dark' =>
  document.documentElement.matches("html[data-theme='dark']")
    ? 'dark'
    : 'light';

const root = document.querySelector<HTMLElement>('.playground');
if (root) void start(root);

async function start(root: HTMLElement) {
  const $ = <T extends HTMLElement>(sel: string) => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`playground: missing ${sel}`);
    return el;
  };
  const editorHost = $('[data-editor]');
  const findingsList = $<HTMLOListElement>('[data-findings]');
  const summary = $('[data-summary]');
  const preview = $('[data-preview]');
  const previewNote = $('[data-preview-note]');
  const formatStatus = $('[data-format-status]');
  const reviewBar = $('[data-review-bar]');
  const reviewTitle = $('[data-review-title]');
  const diffBox = $('[data-diff]');
  const configBox = $<HTMLTextAreaElement>('[data-config]');
  const configError = $('[data-config-error]');
  const strictBox = $<HTMLInputElement>('[data-strict]');
  const notice = $('[data-notice]');
  const exampleButtons = [
    ...root.querySelectorAll<HTMLButtonElement>('[data-example]'),
  ];
  const exampleFilter = $<HTMLInputElement>('[data-example-filter]');
  const exampleEmpty = $('[data-example-empty]');
  const examplesToggle = $<HTMLButtonElement>(
    '[data-action="toggle-examples"]',
  );
  const buttons = {
    fix: $<HTMLButtonElement>('[data-action="fix"]'),
    format: $<HTMLButtonElement>('[data-action="format"]'),
    tidy: $<HTMLButtonElement>('[data-action="tidy"]'),
    share: $<HTMLButtonElement>('[data-action="share"]'),
  };
  const modeButtons = [
    ...root.querySelectorAll<HTMLButtonElement>('[data-mode]'),
  ];

  const examples: PlaygroundExample[] = JSON.parse(
    $('[data-examples-json]').textContent ?? '[]',
  );

  let mode: Mode = 'md';
  /** The last config that passed `validateConfig`; it stays in force. */
  let config: MermaidLintConfig = {};
  let run = 0;

  const path = () => (mode === 'mmd' ? 'playground.mmd' : 'playground.md');
  const lintOptions = () => (config.fences ? { fences: config.fences } : {});
  const formatOptions = () => ({
    path: path(),
    fences: config.fences,
    indent: config.fmt?.indent,
  });

  // --- Editor -------------------------------------------------------------

  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), 250);
  };

  const view = new EditorView({
    parent: editorHost,
    state: EditorState.create({
      doc: '',
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        EditorView.contentAttributes.of({
          // Tab indents here, so say how to leave by keyboard.
          'aria-label':
            'Diagram or Markdown to check. Press Escape, then Tab, to leave the editor.',
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            // The reviewed change was computed from the text as it was.
            endReview();
            schedule();
          } else if (update.selectionSet) void renderPreview(lastDiagnostics);
          // (renderPreview does nothing when the cursor is still in the same
          // diagram; see `previewKey`.)
        }),
      ],
    }),
  });

  const text = () => view.state.doc.toString();

  /** Replace the whole text as one edit, so one undo restores it. */
  function setText(next: string) {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
      selection: { anchor: 0 },
    });
  }

  // --- Tabs -----------------------------------------------------------------

  type Tab = 'results' | 'review' | 'config';
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-panel]')];

  function showTab(tab: Tab) {
    for (const button of tabs) {
      button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    }
    for (const panel of panels) panel.hidden = panel.dataset.panel !== tab;
  }

  for (const button of tabs) {
    button.addEventListener('click', () => showTab(button.dataset.tab as Tab));
  }

  // --- Keeping the text across a visit to another page ----------------------

  // A finding links to its rule's page, in this tab as every link inside the
  // site does. The text is kept for the tab so Back (or a reload) brings it
  // back; opening the playground afresh starts from the example again.
  const STORE = 'mermaid-lint-playground';

  function remember(source: string) {
    try {
      const state: PlaygroundState = {
        mode,
        text: source,
        config: configBox.value.trim() || '{}',
      };
      sessionStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      // No storage (private mode, a full quota): nothing is kept.
    }
  }

  function remembered(): PlaygroundState | undefined {
    const [entry] = performance.getEntriesByType('navigation') as
      | PerformanceNavigationTiming[]
      | [];
    if (entry?.type !== 'back_forward' && entry?.type !== 'reload') return;
    try {
      const state: unknown = JSON.parse(sessionStorage.getItem(STORE) ?? '');
      if (typeof state !== 'object' || state === null) return;
      const { mode, text, config } = state as Record<string, unknown>;
      if (
        (mode === 'mmd' || mode === 'md') &&
        typeof text === 'string' &&
        typeof config === 'string'
      ) {
        return { mode, text, config };
      }
    } catch {
      // Nothing kept, or not readable.
    }
    return undefined;
  }

  // --- Lint ---------------------------------------------------------------

  type Found = Diagnostic & { blockLine?: number };
  let lastDiagnostics: Found[] = [];

  function failed(found: Found[]): boolean {
    return found.some(
      (d) =>
        d.severity === 'error' || (config.strict && d.severity === 'warning'),
    );
  }

  async function refresh() {
    const mine = ++run;
    const source = text();
    updateFormatStatus(source);
    remember(source);
    // Before the lint, not after: Fix and Format need no engine, so they
    // stay usable when one fails to load.
    updateButtons(source);
    let found: Found[];
    try {
      const rules = resolveRules({
        rules: config.rules,
        semantic: config.semantic,
      });
      const result = await lintDocument(path(), source, lintOptions(), rules);
      found = [
        ...result.document,
        ...result.blocks.flatMap((b) =>
          b.diagnostics.map((d) => ({ ...d, blockLine: b.block.line })),
        ),
      ].sort((a, b) => a.line - b.line || a.column - b.column);
      if (mine !== run) return;
      root.dataset.state = 'ready';
      const blocks = result.blocks.length;
      if (blocks === 0) {
        summary.textContent =
          'No mermaid fence found. In Markdown mode, diagrams go in ```mermaid fences.';
      } else if (found.length === 0) {
        summary.textContent = `Valid: ${count(blocks, 'diagram')}, no findings.`;
      } else {
        const errors = found.filter((d) => d.severity === 'error').length;
        const warnings = found.length - errors;
        summary.textContent = `${failed(found) ? 'Fails' : 'Passes'}: ${count(errors, 'error')}, ${count(warnings, 'warning')} in ${count(blocks, 'diagram')}.`;
      }
      summary.dataset.verdict =
        blocks === 0 ? 'none' : failed(found) ? 'fail' : 'pass';
    } catch (err) {
      if (mine !== run) return;
      // An engine that did not load is an error to show, never a pass.
      root.dataset.state = 'error';
      summary.dataset.verdict = 'fail';
      summary.textContent = `The linter could not run: ${err instanceof Error ? err.message : String(err)}`;
      found = [];
      findingsList.replaceChildren(retryItem());
      view.dispatch(setDiagnostics(view.state, []));
      lastDiagnostics = [];
      return;
    }
    lastDiagnostics = found;
    showFindings(found);
    // Counts finished runs, so a test can wait for the one it caused.
    root.dataset.run = String(mine);
    view.dispatch(setDiagnostics(view.state, found.map(toCodeMirror)));
    void renderPreview(found);
  }

  function retryItem(): HTMLLIElement {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Retry';
    button.addEventListener('click', () => void refresh());
    li.append(button);
    return li;
  }

  function toCodeMirror(d: Diagnostic): CmDiagnostic {
    const doc = view.state.doc;
    const line = doc.line(Math.min(Math.max(d.line, 1), doc.lines));
    let from = Math.min(line.from + Math.max(d.column - 1, 0), line.to);
    if (from >= line.to) from = line.from;
    return {
      from,
      to: Math.max(line.to, from),
      severity: d.severity,
      message: d.message,
      source: d.ruleId,
    };
  }

  function showFindings(found: Found[]) {
    findingsList.replaceChildren(
      ...found.map((d) => {
        const li = document.createElement('li');
        li.className = `finding ${d.severity}`;

        const where = document.createElement('button');
        where.type = 'button';
        where.className = 'where';
        where.textContent = `${d.line}:${d.column}`;
        where.setAttribute(
          'aria-label',
          `Go to line ${d.line}, column ${d.column}`,
        );
        where.addEventListener('click', () => {
          const { from } = toCodeMirror(d);
          view.dispatch({ selection: { anchor: from }, scrollIntoView: true });
          view.focus();
        });

        const severity = document.createElement('span');
        severity.className = 'severity';
        severity.textContent = d.severity;

        const body = document.createElement('div');
        body.className = 'body';
        const message = document.createElement('p');
        message.className = 'message';
        message.textContent = d.message;
        body.append(message);
        if (d.suggestion) {
          const hint = document.createElement('p');
          hint.className = 'suggestion';
          hint.append(d.fixable ? 'Fix writes: ' : 'Did you mean: ');
          const code = document.createElement('code');
          code.textContent = d.suggestion;
          hint.append(code);
          body.append(hint);
        }
        if (d.ruleId !== SYNTAX_RULE) {
          const rule = document.createElement('a');
          rule.className = 'rule';
          rule.href = `/rules/${d.ruleId}/`;
          rule.textContent = d.ruleId;
          body.append(rule);
        }
        if (d.raw && d.raw !== d.message) {
          const details = document.createElement('details');
          const label = document.createElement('summary');
          label.textContent = 'What mermaid.js said';
          const raw = document.createElement('pre');
          raw.textContent = d.raw;
          details.append(label, raw);
          body.append(details);
        }
        li.append(where, severity, body);
        return li;
      }),
    );
  }

  // --- Preview ------------------------------------------------------------

  let previewRun = 0;
  /** What the preview last showed, so a cursor move alone redraws nothing. */
  let previewKey = '';

  async function renderPreview(found: Found[]) {
    const source = text();
    const blocks = extractMermaidBlocks(path(), source, lintOptions());
    if (blocks.length === 0) {
      previewRun++;
      previewKey = '';
      preview.replaceChildren();
      previewNote.textContent = 'Nothing to preview.';
      return;
    }
    // The block the cursor is in, else the first.
    const cursorLine = view.state.doc.lineAt(
      view.state.selection.main.head,
    ).number;
    const block =
      [...blocks].reverse().find((b) => b.line <= cursorLine) ?? blocks[0];
    // Only a parse failure stops the drawing. A semantic rule can be an error
    // too (`duplicate-ids` is by default), and those diagrams do render: that
    // they render wrong is what the rule is about.
    const broken = found.some(
      (d) => d.ruleId === SYNTAX_RULE && d.blockLine === block.line,
    );
    const key = JSON.stringify([
      block.line,
      block.body,
      broken,
      blocks.length,
      currentMode(),
    ]);
    if (key === previewKey) return;
    previewKey = key;
    const mine = ++previewRun;
    if (broken) {
      preview.replaceChildren();
      previewNote.textContent =
        'This diagram has a syntax error, so there is nothing to render yet.';
      return;
    }
    try {
      // mermaid 13, the version core validates with (the `mermaid-13` alias
      // is the same package core depends on), so the preview draws with the
      // parser that gave the verdict. The site's own figures are drawn by
      // astro-mermaid-kit, which still needs mermaid 12.
      const { default: mermaid } = await import('mermaid-13');
      // Set on every render: a share link carries someone else's diagram, so
      // the preview must never render with a looser level, whatever ran
      // before. `securityLevel` is one of mermaid's `secure` keys, which a
      // diagram's own directive or frontmatter cannot change.
      mermaid.initialize({
        ...resolveMermaidConfig(MERMAID_OPTIONS, currentMode()),
        securityLevel: 'strict',
      });
      const { svg } = await mermaid.render(`playground-${mine}`, block.body);
      if (mine !== previewRun) return;
      preview.innerHTML = svg;
      previewNote.textContent =
        blocks.length > 1
          ? `Diagram at line ${block.line} (the one your cursor is in), of ${blocks.length}.`
          : '';
    } catch (err) {
      if (mine !== previewRun) return;
      // Not remembered: the next run tries again.
      previewKey = '';
      preview.replaceChildren();
      previewNote.textContent = `Could not render: ${err instanceof Error ? err.message : String(err)}`;
      // mermaid leaves its error graphic in the body when a render fails.
      document.getElementById(`dplayground-${mine}`)?.remove();
    }
  }

  new MutationObserver(() => void renderPreview(lastDiagnostics)).observe(
    document.documentElement,
    { attributes: true, attributeFilter: ['data-theme'] },
  );

  // --- Format status and the three actions ---------------------------------

  const count = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? '' : 's'}`;

  function updateFormatStatus(source: string) {
    const report = formatTextWithReport(source, formatOptions());
    if (report.text !== source) {
      const lines = report.changes.reduce(
        (n, c) => n + Math.max(c.endLine - c.startLine + 1, c.lines.length),
        0,
      );
      formatStatus.textContent = `Format would change ${count(lines, 'line')}.`;
      formatStatus.dataset.formatted = 'false';
    } else if (report.skipped.length > 0) {
      formatStatus.textContent = `Not formatted: ${report.skipped.map((s) => `line ${s.line} (${s.reason})`).join(', ')}.`;
      formatStatus.dataset.formatted = 'skipped';
    } else {
      formatStatus.textContent = 'Formatted.';
      formatStatus.dataset.formatted = 'true';
    }
  }

  const results = {
    fix: (source: string) =>
      fixText(source, { path: path(), fences: config.fences }),
    format: (source: string) =>
      formatTextWithReport(source, formatOptions()).text,
    tidy: (source: string) => fixAndFormat(source, formatOptions()).text,
  };
  const labels = { fix: 'Fix', format: 'Format', tidy: 'Tidy' };
  const nothing = {
    fix: 'Nothing to fix',
    format: 'Already formatted',
    tidy: 'Nothing to tidy',
  };

  function updateButtons(source: string) {
    for (const action of ['fix', 'format', 'tidy'] as const) {
      const changes = results[action](source) !== source;
      buttons[action].disabled = !changes;
      buttons[action].title = changes ? '' : nothing[action];
    }
  }

  const applyButton = $<HTMLButtonElement>('[data-action="apply"]');
  reviewBar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      endReview();
      view.focus();
    }
  });

  /** A change waiting for Apply: what the text was, and what it would be. */
  let pending: { before: string; after: string } | undefined;
  const reviewTab = tabs.find((t) => t.dataset.tab === 'review');

  function endReview() {
    pending = undefined;
    reviewBar.hidden = true;
    if (reviewTab) reviewTab.hidden = true;
    if (reviewTab?.getAttribute('aria-selected') === 'true') showTab('results');
  }

  /** Show what `action` would write, as removed and added lines, to confirm. */
  function review(action: keyof typeof results, before: string, after: string) {
    const a = before.split('\n');
    const b = after.split('\n');
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
      start++;
    }
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
    }
    reviewTitle.textContent =
      endA - start <= 1
        ? `${labels[action]} would change line ${start + 1}. Apply it?`
        : `${labels[action]} would change lines ${start + 1} to ${endA}. Apply it?`;
    const rows: HTMLSpanElement[] = [];
    for (let i = start; i < Math.max(endA, endB); i++) {
      if (i < endA && i < endB && a[i] === b[i]) {
        rows.push(row(' ', a[i]));
        continue;
      }
      if (i < endA) rows.push(row('-', a[i]));
      if (i < endB) rows.push(row('+', b[i]));
    }
    diffBox.replaceChildren(...rows);
    pending = { before, after };
    if (reviewTab) reviewTab.hidden = false;
    showTab('review');
    reviewBar.hidden = false;
    // Focus goes to Apply: Enter applies, Escape cancels.
    applyButton.focus();
  }

  function row(sign: ' ' | '-' | '+', line: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = sign === '-' ? 'del' : sign === '+' ? 'add' : 'same';
    span.textContent = `${sign} ${line}\n`;
    return span;
  }

  for (const action of ['fix', 'format', 'tidy'] as const) {
    buttons[action].addEventListener('click', () => {
      const before = text();
      const after = results[action](before);
      if (after !== before) review(action, before, after);
    });
  }

  applyButton.addEventListener('click', () => {
    if (!pending) return;
    const { after } = pending;
    endReview();
    setText(after);
    say('Applied. Undo in the editor restores the text.');
    view.focus();
  });

  $<HTMLButtonElement>('[data-action="cancel"]').addEventListener(
    'click',
    endReview,
  );

  // --- Config ---------------------------------------------------------------

  /** Keys that need files or a project, which a browser tab has neither of. */
  const NO_EFFECT = ['files', 'ignore', 'extensions', 'format'];

  function readConfig() {
    const raw = configBox.value.trim() || '{}';
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      configError.textContent = `Not valid JSON: ${err instanceof Error ? err.message : String(err)}. Using the last valid config.`;
      return;
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      configError.textContent =
        'The config must be a JSON object. Using the last valid config.';
      return;
    }
    const candidate = parsed as MermaidLintConfig;
    const problem = validateConfig(candidate);
    if (problem) {
      configError.textContent = `${problem}. Using the last valid config.`;
      return;
    }
    const notes: string[] = [];
    if (candidate.mermaid === 'project') {
      notes.push(
        '"mermaid": "project" has no effect here: there is no project.',
      );
    }
    const unused = NO_EFFECT.filter((key) => key in candidate);
    if (unused.length > 0) {
      notes.push(`No effect in the playground: ${unused.join(', ')}.`);
    }
    configError.textContent = notes.join(' ');
    config = { ...candidate, mermaid: undefined };
    strictBox.checked = config.strict === true;
  }

  configBox.addEventListener('input', () => {
    // A reviewed change was computed with the config as it was.
    endReview();
    readConfig();
    schedule();
  });

  strictBox.addEventListener('change', () => {
    // The checkbox edits the JSON, so the two cannot disagree.
    let parsed: Record<string, unknown> = {};
    try {
      const value: unknown = JSON.parse(configBox.value.trim() || '{}');
      if (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
      ) {
        parsed = value as Record<string, unknown>;
      }
    } catch {
      // Unreadable JSON: start again from the config in force.
      parsed = { ...config };
    }
    if (strictBox.checked) parsed.strict = true;
    else parsed.strict = undefined;
    configBox.value = JSON.stringify(parsed, null, 2);
    endReview();
    readConfig();
    schedule();
  });

  $<HTMLButtonElement>('[data-action="copy-config"]').addEventListener(
    'click',
    () =>
      void copy(
        configBox.value.trim() || '{}',
        'Config copied.',
        'Could not copy; select the text to copy it.',
      ),
  );

  // --- Mode, examples, share ------------------------------------------------

  function setMode(next: Mode) {
    mode = next;
    for (const button of modeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === next));
    }
  }

  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      endReview();
      setMode(button.dataset.mode as Mode);
      schedule();
    });
  }

  function load(state: PlaygroundState) {
    setMode(state.mode);
    configBox.value = state.config;
    config = {};
    readConfig();
    setText(state.text);
    void refresh();
  }

  function loadExample(example: PlaygroundExample) {
    load({
      mode: example.mode,
      text: example.text,
      config: example.config ?? '{}',
    });
    for (const button of exampleButtons) {
      if (button.dataset.example === example.id) {
        button.setAttribute('aria-current', 'true');
      } else {
        button.removeAttribute('aria-current');
      }
    }
  }

  for (const button of exampleButtons) {
    button.addEventListener('click', () => {
      const example = examples.find((e) => e.id === button.dataset.example);
      if (example) loadExample(example);
    });
  }

  // The filter hides what does not match and opens the groups that still have
  // something, so a match is never inside a closed group.
  const exampleGroups = [
    ...root.querySelectorAll<HTMLDetailsElement>('[data-example-group]'),
  ];
  const openAtFirst = exampleGroups.map((group) => group.open);
  exampleFilter.addEventListener('input', () => {
    const query = exampleFilter.value.trim().toLowerCase();
    let shown = 0;
    exampleGroups.forEach((group, i) => {
      let inGroup = 0;
      for (const button of group.querySelectorAll('button')) {
        const match = (button.textContent ?? '').toLowerCase().includes(query);
        (button.parentElement as HTMLElement).hidden = !match;
        if (match) inGroup++;
      }
      group.hidden = inGroup === 0;
      group.open = query === '' ? openAtFirst[i] : inGroup > 0;
      shown += inGroup;
    });
    exampleEmpty.hidden = shown > 0;
  });

  function setExamplesOpen(open: boolean) {
    root.dataset.examples = open ? 'open' : 'closed';
    examplesToggle.setAttribute('aria-expanded', String(open));
    const label = open ? 'Hide examples' : 'Show examples';
    examplesToggle.setAttribute('aria-label', label);
    examplesToggle.title = label;
  }
  examplesToggle.addEventListener('click', () =>
    setExamplesOpen(root.dataset.examples === 'closed'),
  );
  // On a narrow screen the list would push the editor off the first screen.
  setExamplesOpen(!window.matchMedia('(max-width: 50rem)').matches);

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  function say(message: string) {
    notice.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notice.textContent = '';
    }, 6000);
  }

  /** For pages the Clipboard API refuses: an embedded frame, an old browser. */
  function copyWithSelection(value: string): boolean {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }

  async function copy(value: string, done: string, failed: string) {
    try {
      await navigator.clipboard.writeText(value);
      say(done);
    } catch {
      say(copyWithSelection(value) ? done : failed);
    }
  }

  buttons.share.addEventListener('click', async () => {
    let hash: string;
    try {
      hash = await encodeState({
        mode,
        text: text(),
        config: configBox.value.trim() || '{}',
      });
      history.replaceState(null, '', `#${hash}`);
    } catch {
      say('This text is too large to put in a link.');
      return;
    }
    const long = location.href.length > LONG_LINK;
    await copy(
      location.href,
      long
        ? 'Link copied. It is long; some apps cut links this size.'
        : 'Link copied.',
      'Could not copy; the link is in the address bar.',
    );
  });

  // --- Info popovers ----------------------------------------------------------

  // CSS shows them on hover and focus; Escape hides the open one, so it can be
  // dismissed without moving the pointer or the focus.
  for (const info of root.querySelectorAll<HTMLElement>('.info')) {
    info.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') info.dataset.dismissed = '';
    });
    for (const type of ['mouseleave', 'focusout'] as const) {
      info.addEventListener(type, () => delete info.dataset.dismissed);
    }
  }

  // --- First load -----------------------------------------------------------

  const shared = await decodeState(location.hash);
  const kept = shared ? undefined : remembered();
  if (shared) {
    load(shared);
  } else if (kept) {
    load(kept);
  } else {
    if (shared === null)
      say('That link could not be read; showing an example.');
    loadExample(examples[0]);
  }

  // Another playground link opened in this tab changes only the hash, which
  // does not reload the page. (Share sets the hash with `replaceState`, which
  // does not fire this.)
  window.addEventListener('hashchange', async () => {
    const next = await decodeState(location.hash);
    if (next) load(next);
    else if (next === null) say('That link could not be read.');
  });
}
