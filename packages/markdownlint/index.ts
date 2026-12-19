import {
  ALL_RULE_IDS,
  type BlockFixOptions,
  type Diagnostic,
  FIXABLE_RULE_IDS,
  type FenceMarker,
  type FormatOptions,
  type MermaidSetting,
  type ResolvedRules,
  type RuleId,
  bodyLineToFileLine,
  coversMermaidWarnings,
  defaultSeverityOn,
  extractMermaidBlocks,
  fixBlockBody,
  formatText,
  isFenceMarker,
  isMermaidSetting,
  lintMarkdown,
  mermaidMajorOf,
  mermaidSource,
  overlappingMermaidWarnings,
  resolveRules,
  validateConfig,
  withRelated,
} from '@mermaid-lint/core';
import type { Rule, RuleOnError, RuleParams } from 'markdownlint';

// One markdownlint rule per core check (mirroring ESLint / textlint / markdownlint
// itself, which all use one rule per check rather than severity buckets). Each
// rule's NAME mirrors its core rule id (`mermaid-<id>`, plus `mermaid-syntax` for
// the parse check, and `mermaid-warnings` as itself rather than doubled), so there's no separate numbering scheme to maintain — the
// only stability contract is core's rule ids, which the CLI already depends on.
//
// markdownlint has no severity levels (a rule reports or it doesn't) and a rule
// runs only when registered in `customRules` and enabled in config. So core's
// `off`/`warn`/`error` axis collapses to "registered + enabled" here: the shared
// validation runs every core rule, and each markdownlint rule surfaces only the
// diagnostics tagged with its own `ruleId`. Which checks you get is decided by
// which rules you register — not by a config map.

/**
 * Whether mermaid 13 reports a rule's defect itself, as a warning, and the
 * rule is `off` by default there for that reason (`venn-no-sets`, which
 * mermaid 13 reports as `mermaid/VENN_EMPTY`).
 */
function mermaid13ReportsIt(id: RuleId): boolean {
  return (
    defaultSeverityOn(id, 13) === 'off' &&
    defaultSeverityOn(id, 12) !== 'off' &&
    overlappingMermaidWarnings(id).length > 0
  );
}

/**
 * Turn every core semantic rule to a surfacing severity for the shared pass
 * (its `rules` configuration, adjusted per document by `rulesFor`).
 * Severity is irrelevant downstream — each rule filters by `ruleId` and reports
 * whatever it owns — so registration, not severity, is the real gate. A rule
 * `off` by default on mermaid 13 for being no defect there
 * (`frontmatter-must-be-first`) runs there too, and registering it is what
 * turns it on.
 *
 * The rules mermaid 13 reports itself are left at their defaults: off on 13,
 * where `mermaid-warnings` reports the defect, and on with mermaid 12. Which
 * rules are registered is unknown here, and with the rule on, core would drop
 * mermaid's warning for it, so `recommended`, which leaves the rule out, would
 * report the defect nowhere.
 */
const ALL_ON: Readonly<Record<string, 'error'>> = Object.fromEntries(
  ALL_RULE_IDS.filter((id) => !mermaid13ReportsIt(id)).map((id) => [
    id,
    'error',
  ]),
);

/**
 * Read an optional `fences` array from a rule's markdownlint config, e.g.
 * `{ "mermaid-syntax": { "fences": ["backtick"] } }`. Invalid values fall back
 * to the CommonMark default (both backtick and tilde) so a typo never silently
 * disables linting.
 */
function readFences(config: unknown): FenceMarker[] | undefined {
  if (typeof config !== 'object' || config === null) return undefined;
  const { fences } = config as { fences?: unknown };
  if (!Array.isArray(fences) || !fences.every(isFenceMarker)) return undefined;
  return fences;
}

/**
 * Read an optional `mermaid` setting from a rule's markdownlint config, e.g.
 * `{ "mermaid-syntax": { "mermaid": "project" } }`. Unlike a bad `fences`
 * value, a bad `mermaid` throws: falling back to the bundled copy would let a
 * typo such as `"Project"` lint with it while the user believes their own
 * `mermaid` decided.
 */
function readMermaid(
  ruleName: string,
  config: unknown,
): MermaidSetting | undefined {
  if (typeof config !== 'object' || config === null) return undefined;
  const { mermaid } = config as { mermaid?: unknown };
  if (mermaid === undefined || isMermaidSetting(mermaid)) return mermaid;
  throw new Error(
    `${ruleName}: mermaid must be "bundled" or "project", got: ${JSON.stringify(mermaid)}`,
  );
}

/**
 * Read an optional `render` switch from a rule's markdownlint config, e.g.
 * `{ "mermaid-syntax": { "render": true } }`: the render check. A value that
 * is not a boolean throws, as a bad `mermaid` does.
 */
function readRender(ruleName: string, config: unknown): boolean {
  if (typeof config !== 'object' || config === null) return false;
  const { render } = config as { render?: unknown };
  const problem = validateConfig({ render } as { render?: boolean });
  if (problem) throw new Error(`${ruleName}: ${problem}`);
  return render === true;
}

/**
 * The core rule ids registered and enabled for a document, keyed on its
 * `lines` array (see below). Each rule adds its id as its function starts.
 */
const activeRules = new WeakMap<readonly string[], Set<string>>();

function markActive(lines: readonly string[], ruleId: string): void {
  let ids = activeRules.get(lines);
  if (ids === undefined) {
    ids = new Set();
    activeRules.set(lines, ids);
  }
  ids.add(ruleId);
}

/**
 * {@link ALL_ON} for one document: a rule whose finding stands in for a
 * mermaid warning (`coversMermaidWarnings`) is `off` when it is not
 * registered and enabled, so core keeps the warning and `mermaid-warnings`
 * reports it, as the CLI does with that rule `off`. With the rule there, core
 * leaves the warning out and the rule reports the defect once.
 */
function rulesFor(ids: ReadonlySet<string> | undefined): ResolvedRules {
  // Through `resolveRules`, so a rule left out stays at its default for the
  // major that parses the block (see `ResolvedRules`).
  const rules: Record<string, 'error' | 'off'> = { ...ALL_ON };
  for (const id of ALL_RULE_IDS) {
    if (coversMermaidWarnings(id) && !mermaid13ReportsIt(id) && !ids?.has(id)) {
      rules[id] = 'off';
    }
  }
  return resolveRules({ rules });
}

/**
 * Resolves after every rule markdownlint is running on the document has
 * started. markdownlint starts each asynchronous rule in its own microtask,
 * all queued at once, so they have all run their first, synchronous step
 * before a macrotask does.
 */
const afterEveryRuleStarted = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

// Shared, memoized validation. markdownlint invokes each registered rule's
// function independently for a file, but validation (mermaid.js parsing every
// block) is expensive — re-running it per rule would be an N× cliff. markdownlint
// passes the SAME `lines` array reference to every rule for a given file, so we
// key an in-flight-Promise cache on that reference (via WeakMap, so the entry is
// GC'd with the file) with a small per-`fences`-`mermaid`-and-`render` sub-map. Net: one validation —
// and one document join — per file, no matter how many rules are registered.
// The pass waits until every rule has started, so it knows which are
// registered (see `rulesFor`).
const validationCache = new WeakMap<
  readonly string[],
  Map<string, Promise<Diagnostic[]>>
>();

function validateDocument(
  name: string,
  lines: readonly string[],
  fences: FenceMarker[] | undefined,
  mermaid: MermaidSetting | undefined,
  render: boolean,
): Promise<Diagnostic[]> {
  let byFences = validationCache.get(lines);
  if (!byFences) {
    byFences = new Map();
    validationCache.set(lines, byFences);
  }
  const fencesKey = fences ? [...fences].sort().join(',') : '*';
  const key = `${fencesKey}|${mermaid ?? 'bundled'}|${render}`;
  let pending = byFences.get(key);
  if (!pending) {
    // Read at lint time: the project is wherever the linter runs.
    const source = mermaidSource(mermaid, process.cwd());
    pending = afterEveryRuleStarted().then(() =>
      lintMarkdown(
        name,
        lines.join('\n'),
        { ...(fences ? { fences } : {}), mermaid: source, render },
        rulesFor(activeRules.get(lines)),
      ),
    );
    byFences.set(key, pending);
  }
  return pending;
}

/**
 * The part of a mermaid 13 warning's id (`mermaid/<CODE>`) after `mermaid/`,
 * or `undefined` for any other id.
 */
function mermaidCode(ruleId: string): string | undefined {
  return ruleId.startsWith('mermaid/')
    ? ruleId.slice('mermaid/'.length)
    : undefined;
}

/**
 * Report every diagnostic tagged with `ruleId` through markdownlint's onError.
 * The rules are a fixed list, so `mermaid-warnings` reports every mermaid 13
 * warning code (`mermaid/<CODE>`), with the code leading its detail.
 */
function reportMatching(
  diagnostics: Diagnostic[],
  ruleId: string,
  lines: readonly string[],
  onError: RuleOnError,
  fixes?: ReadonlyMap<number, LineFix>,
): void {
  for (const d of diagnostics) {
    const code = mermaidCode(d.ruleId);
    const owned =
      code === undefined ? d.ruleId === ruleId : ruleId === 'mermaid-warnings';
    if (!owned) continue;
    const errorLine = lines[d.line - 1] ?? '';
    const rangeLength = errorLine.length - d.column + 1;
    const detail = withRelated(
      code === undefined ? d.message : `${code}: ${d.message}`,
      d.related,
    );
    // A rule-backed fix rides on the rule's own finding at its line.
    const fix = fixes?.get(d.line);
    onError({
      lineNumber: d.line,
      detail: fix ? `${detail} — ${fixDetail(fix, 'auto-fixable')}` : detail,
      ...(rangeLength > 0 ? { range: [d.column, rangeLength] } : {}),
      ...(fix ? { fixInfo: wholeLineFixInfo(errorLine, fix.fixed) } : {}),
    });
  }
}

/**
 * A whole-line replacement at an absolute (1-indexed) document line: delete the
 * current line content and insert the mechanically-fixed version.
 */
interface LineFix {
  /** The document line as it currently reads (what gets deleted). */
  original: string;
  /** The corrected line content to insert. */
  fixed: string;
}

/**
 * markdownlint `fixInfo` that replaces a whole line: delete the entire current
 * line content from column 1 and insert the corrected text in its place. Both
 * autofix paths in `syntaxRule` (a fix riding on a parse error, and a standalone
 * auto-fixable finding) emit exactly this shape, so they share one builder.
 */
function wholeLineFixInfo(currentLine: string, fixed: string) {
  return { editColumn: 1, deleteCount: currentLine.length, insertText: fixed };
}

/**
 * The concrete `before → after` edit `--fix` would make on this line. Shared by
 * both autofix paths in `syntaxRule` so the wording cannot drift: a fix riding
 * on a parse error appends this to the parser's message, and a standalone
 * fixable finding uses it alone.
 */
function fixDetail(fix: LineFix, kind = 'auto-fixable syntax'): string {
  return `${kind} — \`${fix.original.trim()}\` → \`${fix.fixed.trim()}\` (run with --fix)`;
}

/**
 * Compute the mechanical, body-local autofixes for every Mermaid block in the
 * document, keyed by absolute document line: the same corrections the CLI's
 * `--fix` applies, never anything that changes a diagram's meaning. `opts`
 * picks which: the syntax check asks for the syntax fixes alone (normalizing
 * flowchart arrows, inserting missing sequence-message colons), and a rule
 * with a fix for that rule's alone, so each fix rides on its own finding.
 *
 * `fixBlockBody` is line-count preserving, so each changed body line maps to
 * exactly one document line; structural fixes (closing an unclosed fence) are
 * intentionally left to the CLI and skipped here.
 */
function computeBlockFixes(
  name: string,
  lines: readonly string[],
  fences: FenceMarker[] | undefined,
  opts: BlockFixOptions,
): Map<number, LineFix> {
  const fixes = new Map<number, LineFix>();
  const blocks = extractMermaidBlocks(
    name,
    lines.join('\n'),
    fences ? { fences } : {},
  );
  for (const block of blocks) {
    const fixedBody = fixBlockBody(block.body, {
      ...opts,
      fileDirectives: block.fileDirectives,
    });
    if (fixedBody === block.body) continue;
    const original = block.body.split('\n');
    const fixed = fixedBody.split('\n');
    // Guard: only map fixes when the rewrite preserved the line count, so a
    // changed line lines up one-to-one with a document line.
    if (original.length !== fixed.length) continue;
    for (let k = 0; k < original.length; k++) {
      if (original[k] !== fixed[k]) {
        // Core owns the body→file mapping, so autofix line keys land on the
        // same lines its diagnostics do.
        fixes.set(bodyLineToFileLine(block, k + 1), {
          original: original[k],
          fixed: fixed[k],
        });
      }
    }
  }
  return fixes;
}

/**
 * Build a markdownlint rule that surfaces the diagnostics core tags with a given
 * `ruleId`. `parser: 'none'` skips markdownlint's markdown-it requirement (core
 * does its own extraction); `asynchronous: true` lets it await core's validator.
 */
function makeRule(name: string, ruleId: string, description: string): Rule {
  return {
    names: [name],
    description,
    tags: ['mermaid-diagram', 'code'],
    parser: 'none',
    asynchronous: true,
    function: async (
      params: RuleParams,
      onError: RuleOnError,
    ): Promise<void> => {
      // First, before any await: the shared pass reads it.
      markActive(params.lines, ruleId);
      const fences = readFences(params.config);
      const diagnostics = await validateDocument(
        params.name,
        params.lines,
        fences,
        readMermaid(name, params.config),
        readRender(name, params.config),
      );
      const fixes = FIXABLE.has(ruleId)
        ? computeBlockFixes(params.name, params.lines, fences, {
            rules: onlyRule(ruleId as RuleId),
            // The rule runs on the major that validates, and so does its fix.
            major: mermaidMajorOf(
              mermaidSource(readMermaid(name, params.config), process.cwd()),
            ),
            syntax: false,
          })
        : undefined;
      reportMatching(diagnostics, ruleId, params.lines, onError, fixes);
    },
  };
}

/** The rules whose findings carry a fix. */
const FIXABLE: ReadonlySet<string> = new Set(FIXABLE_RULE_IDS);

/** Every rule off: the syntax check offers the syntax fixes alone. */
const NO_RULES = resolveRules({ semantic: false });

/**
 * One rule on: its fixes alone, for its own findings. Registering the rule
 * is what turns it on here, as for its findings; a suppression directive
 * still holds the fix back where it holds the finding back.
 */
function onlyRule(id: RuleId): ResolvedRules {
  const rules: Record<string, 'error' | 'off'> = {};
  for (const other of ALL_RULE_IDS)
    rules[other] = other === id ? 'error' : 'off';
  return resolveRules({ rules });
}

/** One-line description per semantic rule, for markdownlint's rule listing. */
const RULE_DESCRIPTIONS: Record<RuleId, string> = {
  'duplicate-ids': 'Mermaid: node id reused with a conflicting label',
  'prefer-flowchart':
    "Mermaid: prefer 'flowchart' over the legacy 'graph' keyword",
  'require-direction': 'Mermaid: diagram has no explicit direction',
  'no-experimental': 'Mermaid: experimental diagram type with unstable syntax',
  'xychart-missing-x-axis': 'Mermaid: an XY chart has no x-axis',
  'xychart-missing-y-axis': 'Mermaid: an XY chart has no y-axis',
  'xychart-no-series': 'Mermaid: an XY chart has no data series',
  'xychart-series-length-mismatch':
    'Mermaid: XY chart series lengths do not agree',
  'radar-no-curves': 'Mermaid: a radar chart has no curves',
  'radar-curve-length-mismatch':
    'Mermaid: a radar curve has a different value count than the axes',
  'radar-min-above-max':
    'Mermaid: radar-beta min is above max, so every value is drawn on the rim',
  'radar-duplicate-axis':
    'Mermaid: a radar chart declares the same axis label twice',
  'treemap-zero-value': 'Mermaid: a treemap leaf has a value of 0',
  'treemap-no-leaves': 'Mermaid: a treemap has no leaf values',
  'treemap-duplicate-sibling':
    'Mermaid: a treemap node duplicates a sibling label',
  'treemap-branch-with-value':
    'Mermaid: a treemap node has both a value and indented rows',
  'sankey-non-positive-value':
    'Mermaid: a sankey link has a non-positive value',
  'sankey-duplicate-link': 'Mermaid: a sankey link is defined more than once',
  'sankey-self-loop': 'Mermaid: a sankey link points to itself',
  'block-no-blocks': 'Mermaid: a block diagram has no block declarations',
  'block-labelled-edge-start':
    'Mermaid: a block edge with a start arrowhead before its label draws only the end arrowhead',
  'packet-no-fields': 'Mermaid: a packet diagram has no fields',
  'packet-empty-labels': 'Mermaid: a packet field has an empty label',
  'architecture-no-elements':
    'Mermaid: an architecture diagram has no declared elements',
  'architecture-no-edges':
    'Mermaid: an architecture diagram has no declared edges',
  'architecture-duplicate-edge':
    'Mermaid: an architecture edge is defined more than once',
  'no-duplicate-edges': 'Mermaid: the same edge is defined more than once',
  'no-self-loop': 'Mermaid: a node has an edge to itself',
  'no-empty-labels': 'Mermaid: a node has an empty label',
  'no-orphan-nodes': 'Mermaid: a node is declared but never connected',
  'no-duplicate-node-declarations':
    'Mermaid: a node is declared more than once with the same label',
  'agentflow-node-shares-flow-id':
    "Mermaid: an agentflow node shares a flow's id and is not drawn",
  'node-in-two-containers':
    'Mermaid: a node listed again in a later subgraph stays in the first one',
  'no-activate-without-deactivate':
    'Mermaid: activation without a matching deactivation',
  'prefer-explicit-participants':
    'Mermaid: participant used before being declared',
  'sequence-duplicate-participant':
    'Mermaid: a sequence participant is declared more than once',
  'sequence-link-label-cut':
    'Mermaid: a sequence link has no @, or no blank before it',
  'class-duplicate-class': 'Mermaid: a class is declared more than once',
  'no-duplicate-methods': 'Mermaid: a class declares a duplicate method',
  'pie-duplicate-label': 'Mermaid: a pie slice label is defined more than once',
  'pie-zero-value': 'Mermaid: a pie slice has a value of 0',
  'pie-no-data': 'Mermaid: a pie chart has no data slices',
  'state-duplicate-state': 'Mermaid: a state is declared more than once',
  'state-duplicate-transition':
    'Mermaid: the same state transition is defined more than once',
  'state-empty-composite': 'Mermaid: a composite state has an empty body',
  'state-self-transition': 'Mermaid: a state has a transition to itself',
  'state-truncated-text':
    'Mermaid: mermaid cuts text from a state note or a described state',
  'er-duplicate-attribute':
    'Mermaid: an entity declares a duplicate attribute name',
  'er-duplicate-entity':
    'Mermaid: an entity attribute block is defined more than once',
  'er-standalone-entity': 'Mermaid: an entity has a block but no relationship',
  'gantt-duplicate-task-id':
    'Mermaid: a gantt task id is defined more than once',
  'gantt-undefined-dependency':
    'Mermaid: a gantt task depends on an undefined task id',
  'gantt-empty-section': 'Mermaid: a gantt section has no tasks',
  'gantt-date-format-replaced':
    'Mermaid: a second gantt dateFormat re-reads every task with the new format',
  'gantt-ignored-exclude':
    'Mermaid: mermaid ignores a word in a gantt excludes list',
  'requirement-duplicate-name':
    'Mermaid: a requirement or element name is defined more than once',
  'requirement-duplicate-id':
    'Mermaid: a requirement id is defined more than once',
  'requirement-undefined-reference':
    'Mermaid: a requirement relationship endpoint is undefined',
  'journey-empty-section': 'Mermaid: a journey section has no tasks',
  'journey-score-out-of-range':
    'Mermaid: a journey task score is outside the 1-5 range',
  'journey-task-without-actor': 'Mermaid: a journey task has no actor',
  'journey-no-tasks': 'Mermaid: a journey has no tasks',
  'mindmap-duplicate-sibling':
    'Mermaid: a mindmap node duplicates a sibling under the same parent',
  'mindmap-no-nodes': 'Mermaid: a mindmap has no nodes',
  'mindmap-deep-nesting': 'Mermaid: a mindmap node is nested too deeply',
  'timeline-empty-section': 'Mermaid: a timeline section has no entries',
  'timeline-empty-event': 'Mermaid: a timeline period has an empty event',
  'timeline-no-entries': 'Mermaid: a timeline has no sections or time periods',
  'gitgraph-duplicate-commit-id':
    'Mermaid: a gitGraph commit id is used more than once',
  'gitgraph-duplicate-tag': 'Mermaid: a gitGraph tag is used more than once',
  'gitgraph-no-commits': 'Mermaid: a gitGraph has no commits',
  'quadrant-duplicate-point':
    'Mermaid: a quadrantChart data point label is defined more than once',
  'quadrant-no-points': 'Mermaid: a quadrantChart has no data points',
  'quadrant-missing-x-axis': 'Mermaid: a quadrantChart has no x-axis label',
  'quadrant-missing-y-axis': 'Mermaid: a quadrantChart has no y-axis label',
  'quadrant-color-without-hash':
    'Mermaid: a quadrant colour has no #, so mermaid 12 does not draw it',
  'quadrant-duplicate-quadrant':
    'Mermaid: a quadrantChart region is labeled more than once',
  'c4-duplicate-id': 'Mermaid: a C4 element or boundary id is reused',
  'c4-undefined-relationship-endpoint':
    'Mermaid: a C4 relationship references an undefined endpoint',
  'c4-undefined-element-style':
    'Mermaid: a C4 element style references an undefined id',
  'c4-undefined-relationship-style-endpoint':
    'Mermaid: a C4 relationship style references an undefined endpoint',
  'wardley-undefined-component':
    'Mermaid: a Wardley link or evolve names an undeclared component',
  'wardley-orphan-component':
    'Mermaid: a Wardley component is never referenced',
  'wardley-no-components': 'Mermaid: a Wardley map has no components',
  'wardley-mixed-coordinate-scale':
    'Mermaid: a Wardley map mixes decimal and percentage coordinates',
  'wardley-duplicate-component':
    'Mermaid: a Wardley component or anchor name is declared twice',
  'eventmodeling-undefined-frame':
    'Mermaid: an event modeling frame is sourced from an undeclared frame id',
  'eventmodeling-invalid-flow':
    'Mermaid: an event modeling frame is sourced from a type it may not receive from',
  'kanban-duplicate-column':
    'Mermaid: a Kanban column id is already used by another column or a card',
  'kanban-duplicate-task-id':
    'Mermaid: a Kanban card id is already used by another card or a column',
  'kanban-empty-column': 'Mermaid: a Kanban column has no cards',
  'kanban-no-columns': 'Mermaid: a Kanban board has no columns',
  'venn-duplicate-set': 'Mermaid: a Venn set is declared more than once',
  'venn-non-positive-size':
    'Mermaid: a Venn set or union has a size of zero or less',
  'venn-single-set': 'Mermaid: a Venn diagram declares only one set',
  'venn-self-union': 'Mermaid: a Venn union names the same set more than once',
  'venn-no-sets': 'Mermaid: a Venn diagram declares no set and does not render',
  'venn-duplicate-union':
    'Mermaid: a Venn intersection is declared more than once',
  'treeview-no-nodes': 'Mermaid: a tree view has no nodes',
  'treeview-duplicate-sibling':
    'Mermaid: a tree view node repeats a sibling label under the same parent',
  'ishikawa-no-causes': 'Mermaid: an Ishikawa problem has no causes',
  'ishikawa-empty-category': 'Mermaid: an Ishikawa category has no causes',
  'ishikawa-deep-nesting': 'Mermaid: an Ishikawa node is nested too deeply',
  'ishikawa-duplicate-sibling':
    'Mermaid: an Ishikawa node duplicates a sibling under the same parent',
  'frontmatter-must-be-first':
    'Mermaid: something precedes the YAML frontmatter, so the diagram will not render',
  'suppression-unknown-rule':
    'Mermaid: a suppression directive names a rule id that does not exist',
  'suppression-unused':
    'Mermaid: a suppression directive suppressed no finding',
  'suppression-malformed':
    'Mermaid: a suppression directive is missing its reason, names no rules, or closes nothing',
  'click-target-not-found':
    'Mermaid: a click target is a local relative path that does not exist',
  'direction-text-drops-line':
    'Mermaid: a line with "direction LR" in its text is read as a direction statement and not drawn',
  'undefined-target':
    'Mermaid: a note, style, class or click names an id the diagram does not have',
  'setting-replaced':
    'Mermaid: a setting is written again and mermaid keeps only the last one',
  'trailing-comment-drawn':
    'Mermaid: a trailing %% comment is drawn as part of the statement',
  'keyword-case-ignored':
    'Mermaid: mermaid ignores a word it reads in one case only',
  'railroad-duplicate-rule':
    'Mermaid: a railroad grammar rule is defined more than once',
  'zenuml-late-alias':
    'Mermaid: a ZenUML alias is declared below the first message',
  'zenuml-empty-group': 'Mermaid: a ZenUML group has no participants',
  'zenuml-redeclared-participant':
    'Mermaid: a ZenUML participant is declared again with a different attribute',
  'zenuml-participant-in-two-groups':
    'Mermaid: a ZenUML participant is listed in two groups',
  'yaml-folded-line-break':
    'Mermaid: a YAML folded block scalar keeps a line break, drawn as a visible \\n',
  'embedded-config-ignored':
    "Mermaid: an embedded diagram's config sets a key mermaid drops",
  'require-acc-title': 'Mermaid: a diagram has no accTitle for screen readers',
  'low-contrast-style':
    'Mermaid: a classDef or style sets fill and color with too little contrast',
  'unclosed-acc-descr':
    'Mermaid: an accDescr block is never closed, or is closed by a later block',
  'mermaid-warnings': 'Mermaid: mermaid 13 warns about a diagram it parses',
};

/**
 * The parse / "won't render" check. Surfaces core's `ruleId: 'mermaid'` errors
 * and, uniquely among the rules, offers `markdownlint --fix` autofixes for the
 * mechanically-correctable ones (arrows, missing colons) via core's shared
 * `fixBlockBody`. A fix rides on the parse error when both land on the same
 * line, which is the usual case now that positions name the offending token
 * rather than the block header. Fixes on any *other* line — the parser reports
 * one error per block, so the rest of a multi-defect block lands here — surface
 * as their own findings, so a single `--fix` pass still corrects the whole
 * block. Either way the finding names the concrete `before → after` edit: the
 * parser's own wording ("Expecting 'SEMI', 'NEWLINE', …") does not tell a
 * reader what `--fix` would actually do.
 */
const syntaxRule: Rule = {
  names: ['mermaid-syntax'],
  description: 'Mermaid diagram syntax validation',
  tags: ['mermaid-diagram', 'code'],
  parser: 'none',
  asynchronous: true,
  function: async (params: RuleParams, onError: RuleOnError): Promise<void> => {
    const fences = readFences(params.config);
    const diagnostics = await validateDocument(
      params.name,
      params.lines,
      fences,
      readMermaid('mermaid-syntax', params.config),
      readRender('mermaid-syntax', params.config),
    );
    const fixes = computeBlockFixes(params.name, params.lines, fences, {
      rules: NO_RULES,
    });

    for (const d of diagnostics) {
      if (d.ruleId !== 'mermaid') continue;
      const errorLine = params.lines[d.line - 1] ?? '';
      const rangeLength = errorLine.length - d.column + 1;
      const fix = fixes.get(d.line);
      if (fix) fixes.delete(d.line);
      onError({
        lineNumber: d.line,
        detail: fix ? `${d.message} — ${fixDetail(fix)}` : d.message,
        ...(rangeLength > 0 ? { range: [d.column, rangeLength] } : {}),
        ...(fix ? { fixInfo: wholeLineFixInfo(errorLine, fix.fixed) } : {}),
      });
    }

    // Auto-fixable lines the parser didn't flag at this exact line: mermaid
    // reports one error per block, so in a block with several correctable lines
    // only one can ride on the parse error. Surface the rest as their own
    // fixable findings, self-explanatory without the parser's context.
    for (const [lineNumber, fix] of fixes) {
      const errorLine = params.lines[lineNumber - 1] ?? '';
      onError({
        lineNumber,
        detail: `Mermaid: ${fixDetail(fix)}`,
        range: [1, Math.max(errorLine.length, 1)],
        fixInfo: wholeLineFixInfo(errorLine, fix.fixed),
      });
    }
  },
};

/**
 * Read the `indent` of the `mermaid-format` rule's config, e.g.
 * `{ "mermaid-format": { "indent": 2 } }`: the same values as `.mermaidlintrc`'s
 * `fmt.indent`, checked by core's `validateConfig`. Unlike a bad `fences`
 * value, a bad `indent` throws: falling back to the default would report every
 * diagram laid out at the width the user asked for.
 */
function readIndent(config: unknown): FormatOptions['indent'] {
  if (typeof config !== 'object' || config === null) return undefined;
  const { indent } = config as { indent?: unknown };
  const problem = validateConfig({ fmt: { indent } as FormatOptions });
  if (problem) {
    throw new Error(`mermaid-format: ${problem.replace(/^fmt\./, '')}`);
  }
  return indent as FormatOptions['indent'];
}

/**
 * Report-only: the Mermaid blocks `mermaid-lint fmt` would change, one finding
 * at each block's opening fence. It never offers `fixInfo`: formatting may
 * change a block's line count, and markdownlint's fixer maps fixes back line
 * by line (`fixBlockBody`'s contract), so the fix is `mermaid-lint fmt`.
 *
 * Whether a block would change is core's call, not this rule's: each block is
 * handed to `formatText` with the document text since the previous block
 * ended, so it is formatted, or left alone, exactly as `fmt` treats it in the
 * whole document. Not in `recommended`; on in `all`.
 */
const formatRule: Rule = {
  names: ['mermaid-format'],
  description:
    'Mermaid: diagram is not formatted as mermaid-lint fmt lays it out',
  tags: ['mermaid-diagram', 'code'],
  parser: 'none',
  asynchronous: true,
  function: async (params: RuleParams, onError: RuleOnError): Promise<void> => {
    const fences = readFences(params.config);
    const indent = readIndent(params.config);
    const blocks = extractMermaidBlocks(
      params.name,
      params.lines.join('\n'),
      fences ? { fences } : {},
    );
    let from = 0; // 0-based start of the text since the previous block ended
    for (const block of blocks) {
      if (block.body === '__UNCLOSED_FENCE__') break;
      // The closing fence's 1-based line, which is also the slice's end.
      const end =
        block.line +
        (block.body === '' ? 0 : block.body.split('\n').length) +
        1;
      const slice = params.lines.slice(from, end).join('\n');
      from = end;
      const opts = {
        path: params.name,
        fences,
        ...(indent === undefined ? {} : { indent }),
      };
      if (formatText(slice, opts) === slice) continue;
      onError({
        lineNumber: block.line,
        detail:
          'Mermaid: this diagram is not formatted (run `mermaid-lint fmt`)',
      });
    }
  },
};

/**
 * The markdownlint name of a core rule: `mermaid-<id>`, except
 * `mermaid-warnings`, which already starts with `mermaid-` and keeps its id
 * rather than become `mermaid-mermaid-warnings`.
 */
function markdownlintName(id: RuleId): string {
  return id === 'mermaid-warnings' ? id : `mermaid-${id}`;
}

const semanticRules = Object.fromEntries(
  ALL_RULE_IDS.map((id) => [
    id,
    makeRule(markdownlintName(id), id, RULE_DESCRIPTIONS[id]),
  ]),
) as Record<RuleId, Rule>;

/**
 * Every rule, addressable by id for cherry-picking:
 * `rules.syntax`, `rules['no-self-loop']`, …
 */
export const rules: { syntax: Rule; format: Rule } & Record<RuleId, Rule> = {
  syntax: syntaxRule,
  format: formatRule,
  ...semanticRules,
};

/**
 * Syntax + every core rule, including the `off`-by-default ones, + the
 * report-only `mermaid-format`.
 */
export const all: Rule[] = [
  syntaxRule,
  ...ALL_RULE_IDS.map((id) => semanticRules[id]),
  formatRule,
];

/**
 * Syntax + every core rule whose default severity on mermaid 13 isn't `off`
 * (i.e. core's default-on set, as the CLI lints with its bundled mermaid 13).
 * Which mermaid validates is read when a rule runs, not when this list is
 * registered, so the list cannot follow the major: a rule that runs on one
 * major only (`majors`) is in it and reports nothing on the other.
 * Excludes the higher-false-positive `off`-by-default rules
 * (`no-orphan-nodes`, `prefer-explicit-participants`), the portability check
 * `frontmatter-must-be-first` (`off` by default on mermaid 13; a project on
 * mermaid 12 registers it itself) and the report-only `mermaid-format` — opt
 * into those via `all` or by registering them individually. The rules mermaid
 * 13 reports itself (`venn-no-sets` and six more) are included for mermaid
 * 12; on 13 they report nothing and `mermaid-warnings` reports each defect.
 */
export const recommended: Rule[] = [
  syntaxRule,
  ...ALL_RULE_IDS.filter(
    (id) =>
      defaultSeverityOn(id, 13) !== 'off' ||
      // Off on 13 only because mermaid reports the defect there: on mermaid
      // 12 nothing else does, so the rule stays registered. On 13 it reports
      // nothing and `mermaid-warnings` reports the defect.
      (overlappingMermaidWarnings(id).length > 0 &&
        defaultSeverityOn(id, 12) !== 'off'),
  ).map((id) => semanticRules[id]),
];

// Default export is the `recommended` array. A markdownlint custom-rule module
// may export an array of rules, so `customRules: ["@mermaid-lint/markdownlint"]`
// registers this set directly with zero config.
export default recommended;
