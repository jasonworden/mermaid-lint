/**
 * The semantic-rule registry: stable rule ids, severities, their defaults, and
 * the resolution of user config into a concrete per-rule severity map.
 *
 * Severity follows Biome's model (https://biomejs.dev/linter/): it is per-rule,
 * `style` rules default to `warn`, and `error` is reserved for findings that are
 * unambiguously wrong with negligible false-positive risk. `strict` is not part
 * of resolution — it stays an exit-code/reporting concern that escalates `warn`
 * findings.
 *
 * @module
 */

import { RULE_EXAMPLES, RULE_EXAMPLE_GROUPS } from './rule-examples/index.js';

/**
 * Severity a rule can be configured to: `off` disables it, `warn` reports a
 * non-fatal finding, `error` reports a finding that fails the run (exit 1)
 * regardless of `strict`.
 *
 * @public
 */
export type RuleSeverity = 'off' | 'warn' | 'error';

/**
 * The severity an emitted finding can carry — a rule resolved to `off` emits
 * nothing, so a finding is always `warn` or `error`.
 *
 * @public
 */
export type EmittedSeverity = 'warn' | 'error';

/**
 * Stable id of a semantic rule.
 *
 * @public
 */
export type RuleId =
  | 'duplicate-ids'
  | 'prefer-flowchart'
  | 'require-direction'
  | 'no-experimental'
  | 'xychart-missing-x-axis'
  | 'xychart-missing-y-axis'
  | 'xychart-no-series'
  | 'xychart-series-length-mismatch'
  | 'radar-no-curves'
  | 'radar-curve-length-mismatch'
  | 'radar-duplicate-axis'
  | 'radar-min-above-max'
  | 'treemap-zero-value'
  | 'treemap-no-leaves'
  | 'treemap-duplicate-sibling'
  | 'treemap-branch-with-value'
  | 'sankey-non-positive-value'
  | 'sankey-duplicate-link'
  | 'sankey-self-loop'
  | 'block-no-blocks'
  | 'block-labelled-edge-start'
  | 'packet-no-fields'
  | 'packet-empty-labels'
  | 'architecture-no-elements'
  | 'architecture-no-edges'
  | 'architecture-duplicate-edge'
  | 'no-duplicate-edges'
  | 'no-self-loop'
  | 'no-empty-labels'
  | 'no-orphan-nodes'
  | 'no-duplicate-node-declarations'
  | 'agentflow-node-shares-flow-id'
  | 'node-in-two-containers'
  | 'no-activate-without-deactivate'
  | 'prefer-explicit-participants'
  | 'sequence-duplicate-participant'
  | 'sequence-link-label-cut'
  | 'class-duplicate-class'
  | 'no-duplicate-methods'
  | 'pie-duplicate-label'
  | 'pie-zero-value'
  | 'pie-no-data'
  | 'state-duplicate-state'
  | 'state-duplicate-transition'
  | 'state-empty-composite'
  | 'state-self-transition'
  | 'state-truncated-text'
  | 'er-duplicate-attribute'
  | 'er-duplicate-entity'
  | 'er-standalone-entity'
  | 'gantt-duplicate-task-id'
  | 'gantt-undefined-dependency'
  | 'gantt-empty-section'
  | 'gantt-ignored-exclude'
  | 'gantt-date-format-replaced'
  | 'requirement-duplicate-name'
  | 'requirement-duplicate-id'
  | 'requirement-undefined-reference'
  | 'journey-empty-section'
  | 'journey-score-out-of-range'
  | 'journey-task-without-actor'
  | 'journey-no-tasks'
  | 'mindmap-duplicate-sibling'
  | 'mindmap-no-nodes'
  | 'mindmap-deep-nesting'
  | 'timeline-empty-section'
  | 'timeline-empty-event'
  | 'timeline-no-entries'
  | 'gitgraph-duplicate-commit-id'
  | 'gitgraph-duplicate-tag'
  | 'gitgraph-no-commits'
  | 'quadrant-duplicate-point'
  | 'quadrant-no-points'
  | 'quadrant-missing-x-axis'
  | 'quadrant-missing-y-axis'
  | 'quadrant-duplicate-quadrant'
  | 'quadrant-color-without-hash'
  | 'c4-duplicate-id'
  | 'c4-undefined-relationship-endpoint'
  | 'c4-undefined-element-style'
  | 'c4-undefined-relationship-style-endpoint'
  | 'wardley-undefined-component'
  | 'wardley-orphan-component'
  | 'wardley-no-components'
  | 'wardley-mixed-coordinate-scale'
  | 'wardley-duplicate-component'
  | 'eventmodeling-undefined-frame'
  | 'eventmodeling-invalid-flow'
  | 'kanban-duplicate-column'
  | 'kanban-duplicate-task-id'
  | 'kanban-empty-column'
  | 'kanban-no-columns'
  | 'venn-duplicate-set'
  | 'venn-non-positive-size'
  | 'venn-single-set'
  | 'venn-self-union'
  | 'venn-no-sets'
  | 'venn-duplicate-union'
  | 'treeview-no-nodes'
  | 'treeview-duplicate-sibling'
  | 'ishikawa-no-causes'
  | 'ishikawa-empty-category'
  | 'ishikawa-deep-nesting'
  | 'ishikawa-duplicate-sibling'
  | 'frontmatter-must-be-first'
  | 'suppression-unknown-rule'
  | 'suppression-unused'
  | 'suppression-malformed'
  | 'click-target-not-found'
  | 'direction-text-drops-line'
  | 'trailing-comment-drawn'
  | 'keyword-case-ignored'
  | 'undefined-target'
  | 'setting-replaced'
  | 'railroad-duplicate-rule'
  | 'zenuml-late-alias'
  | 'zenuml-empty-group'
  | 'zenuml-redeclared-participant'
  | 'zenuml-participant-in-two-groups'
  | 'yaml-folded-line-break'
  | 'embedded-config-ignored'
  | 'require-acc-title'
  | 'low-contrast-style'
  | 'unclosed-acc-descr'
  | 'mermaid-warnings';

/**
 * User-facing `rules` configuration: a partial map of rule id to desired
 * severity. Omitted rules fall back to {@link RULE_DEFAULTS}.
 *
 * @public
 */
export type RulesConfig = Partial<
  Record<RuleId | MermaidWarningId, RuleSeverity>
>;

/**
 * The id of a finding raised from a warning mermaid 13 returns: `mermaid/`
 * and mermaid's own code, verbatim, e.g. `mermaid/SANKEY_INVALID_VALUE`.
 *
 * The codes are mermaid's, and a project's newer mermaid 13 may return one
 * mermaid-lint has never seen, so no list of them is kept: every one belongs
 * to the rule `mermaid-warnings`, which documents them and is the switch for
 * all of them. A `rules` entry or a suppression directive naming one code
 * acts on that code alone.
 *
 * @public
 */
export type MermaidWarningId = `mermaid/${string}`;

const MERMAID_WARNING_ID = /^mermaid\/[A-Z][A-Z0-9_]*$/;

/**
 * Type guard for a {@link MermaidWarningId}: `mermaid/` and a code in capitals,
 * digits and underscores, starting with a capital. The code itself is not
 * checked against a list (see {@link MermaidWarningId}).
 *
 * @param value - The value to test.
 * @returns `true` if `value` names one mermaid warning code.
 * @public
 */
export function isMermaidWarningId(value: unknown): value is MermaidWarningId {
  return typeof value === 'string' && MERMAID_WARNING_ID.test(value);
}

/**
 * A fully-resolved severity for every rule, as consumed by the semantic engine.
 *
 * A rule that is `off` by default on one mermaid major (`offByDefaultOn` in
 * {@link explainRule}) holds its other majors' default here, so the map alone
 * cannot say whether the user asked for it. {@link resolveRules} and
 * {@link RULE_DEFAULTS} record that alongside the map; a map built any other
 * way, a spread copy included, carries no record and is read literally: every
 * rule runs at the severity it holds, so `frontmatter-must-be-first` runs on
 * mermaid 13 at its mermaid 12 default. Build maps with {@link resolveRules}
 * to keep each major's defaults.
 *
 * @public
 */
export type ResolvedRules = Record<RuleId, RuleSeverity> & {
  /**
   * A severity set for one mermaid warning code. A code with none takes
   * `mermaid-warnings`' severity (see {@link mermaidWarningSeverity}).
   */
  [code: MermaidWarningId]: RuleSeverity | undefined;
};

/**
 * A semantic rule's documentation scope — the diagram type(s) it applies to,
 * or `'all'`. Shown on the rule's docs page and by `mermaid-lint explain`,
 * and part of {@link explainRule}'s return type.
 *
 * @public
 */
export type RuleDocsScope =
  | 'all'
  | 'all but mindmap / timeline / kanban / block-beta / sankey-beta / eventmodeling / venn-beta / ishikawa-beta'
  | 'architecture-beta'
  | 'block-beta'
  | 'classDiagram'
  | 'C4Context'
  | 'erDiagram'
  | 'embedded diagrams'
  | 'eventmodeling'
  | 'flowchart / graph / classDiagram / stateDiagram / erDiagram / requirementDiagram / block-beta / treemap-beta / swimlane-beta / usecase-beta / agentflow'
  | 'flowchart / graph'
  | 'flowchart / graph / swimlane-beta / agentflow / stateDiagram / classDiagram / erDiagram / block-beta / quadrantChart'
  | 'flowchart / graph / gantt'
  | 'flowchart / graph / swimlane-beta / agentflow'
  | 'all (`%%{init}%%`) / xychart-beta / C4Context / venn-beta'
  | 'sequenceDiagram / classDiagram / stateDiagram / mindmap / kanban / journey / timeline / ishikawa-beta / block-beta / gantt / quadrantChart / C4Context / requirementDiagram / zenuml'
  | 'flowchart / graph / swimlane-beta / agentflow / sequenceDiagram / stateDiagram / requirementDiagram / radar-beta / xychart-beta'
  | 'flowchart / graph / swimlane-beta / agentflow / classDiagram / stateDiagram / erDiagram'
  | 'gantt'
  | 'gitGraph'
  | 'graph'
  | 'ishikawa-beta'
  | 'journey'
  | 'kanban'
  | 'mindmap'
  | 'packet-beta'
  | 'pie'
  | 'quadrantChart'
  | 'radar-beta'
  | 'railroad-*'
  | 'requirementDiagram'
  | 'sankey-beta'
  | 'sequenceDiagram'
  | 'stateDiagram'
  | 'timeline'
  | 'treemap-beta'
  | 'treeView-beta'
  | 'venn-beta'
  | 'wardley-beta'
  | 'xychart-beta'
  | 'agentflow'
  | 'yaml'
  | 'zenuml';

/**
 * A rule's two examples, each a whole diagram as it would stand in a `.mmd`
 * file: `incorrect` parses and the rule reports it, `correct` is the same
 * diagram with the defect fixed and the rule stays quiet.
 *
 * @public
 */
export interface RuleExample {
  /** A diagram the rule reports. */
  incorrect: string;
  /** The same diagram, fixed. */
  correct: string;
}

/**
 * A group of rules, as the rules index lists them: one per diagram type, plus
 * the rules that apply across types.
 *
 * @public
 */
export interface RuleGroup {
  /** A stable one-word id, e.g. `flowchart`. */
  id: string;
  /** The heading the rules index gives the group, e.g. `Flowchart`. */
  title: string;
  /** The group's rules, in {@link ALL_RULE_IDS} order. */
  ruleIds: readonly RuleId[];
}

/**
 * Documentation metadata for a semantic rule.
 *
 * @internal
 */
export interface RuleMetadata {
  /** Default severity for the rule. */
  defaultSeverity: RuleSeverity;
  /**
   * One-line rationale, shown by `mermaid-lint explain <rule-id>` and on the
   * rule's docs page.
   */
  description: string;
  /** The diagram types the rule checks, as its docs page and `explain` name them. */
  docsScope: RuleDocsScope;
  /**
   * The mermaid majors the rule runs on, when not every one: the rule is
   * skipped for a block another major validates. Set it when the defect is
   * gone on a major, because that mermaid rejects the diagram itself or draws
   * it correctly; the description says which.
   */
  majors?: readonly MermaidMajor[];
  /**
   * The mermaid majors the rule runs on but is `off` by default on: there it
   * runs only where the user's `rules` turn it on, and `defaultSeverity` is
   * its default on the other majors. Set it for a check that is no defect on
   * that major but is one on another, such as a diagram that only an older
   * mermaid fails to draw; the description says so.
   */
  offByDefaultOn?: readonly MermaidMajor[];
}

/**
 * A mermaid major version mermaid-lint validates with: 13, bundled, or 12, a
 * project's legacy mermaid.
 *
 * @public
 */
export type MermaidMajor = 12 | 13;

/**
 * Internal metadata for each rule. This is the source of truth for the public
 * {@link RULE_DEFAULTS} map and for documentation coverage tests.
 * `duplicate-ids` is `error` (a conflicting
 * duplicate id silently drops a label — wrong output); `no-duplicate-edges`,
 * `no-self-loop`, and `no-empty-labels` are advisory `warn`; `no-orphan-nodes`
 * defaults to `off` (opt-in) due to false-positive risk from subgraph-only
 * members and legend nodes; the original four are `warn` except `duplicate-ids`.
 *
 * The sequence/class rules follow the same pattern: `no-activate-without-deactivate`
 * (`warn`) catches dangling activation bars in sequence diagrams;
 * `prefer-explicit-participants` defaults to `off` because Mermaid's
 * auto-create pattern is intentional and widely used — opt in to enforce it;
 * `no-duplicate-methods` (`warn`) catches duplicate method signatures in class
 * diagrams.
 *
 * The pie rules are all advisory `warn`: `pie-duplicate-label` (two slices with
 * the same label — a copy-paste mistake), `pie-zero-value` (a `0`-valued slice
 * that renders invisibly), and `pie-no-data` (a pie chart with no slices).
 *
 * The state-diagram rules: `state-duplicate-transition` (`warn`) flags an
 * identical `src --> tgt : label` transition declared twice (renders stacked, a
 * copy-paste mistake); `state-empty-composite` (`warn`) flags a `state X { }`
 * composite state with no body (renders as an empty box); `state-self-transition`
 * defaults to `off` because a state transitioning to itself is valid and common
 * in real state machines (an event handled without changing state) — opt in to
 * flag it, unlike the flowchart `no-self-loop` which is on by default.
 *
 * The ER-diagram rules: `er-duplicate-attribute` (`warn`) flags the same
 * attribute name declared twice inside one entity block; `er-duplicate-entity`
 * (`warn`) flags an entity whose attribute block is defined more than once
 * (Mermaid silently merges them — a copy-paste smell); `er-standalone-entity`
 * defaults to `off` (opt-in, like `no-orphan-nodes`) because an entity with a
 * defined block but no relationship is sometimes intentional.
 *
 * The gantt rules are all advisory `warn`: `gantt-duplicate-task-id` (two tasks
 * declared with the same explicit id — makes `after`/`until` references
 * ambiguous), `gantt-undefined-dependency` (a task whose `after`/`until`
 * references an id no task defines — Mermaid places it at the chart start),
 * and `gantt-empty-section` (a `section` with no tasks — renders as an empty
 * header).
 *
 * The requirement-diagram rules are all advisory `warn`:
 * `requirement-duplicate-name` (the same requirement/element name defined more
 * than once — relationships and styling target names, so duplicates are
 * ambiguous), `requirement-duplicate-id` (the same requirement `id:` used more
 * than once), and `requirement-undefined-reference` (a relationship endpoint
 * whose requirement/element name is never defined in the diagram).
 *
 * The journey rules are all advisory `warn`: `journey-empty-section` (a
 * `section` with no tasks — renders as an empty section header),
 * `journey-score-out-of-range` (a task happiness score outside Mermaid's
 * documented 1-5 range), and `journey-no-tasks` (a `journey` with no tasks —
 * parses but renders an empty diagram).
 *
 * The mindmap rules: `mindmap-duplicate-sibling` (`warn`) flags two child nodes
 * under the same parent with identical text (renders two identical branches — a
 * copy-paste mistake); `mindmap-no-nodes` (`warn`) flags a `mindmap` with only
 * the keyword and no nodes (parses but renders an empty diagram); and
 * `mindmap-deep-nesting` defaults to `off` because nesting depth is a matter of
 * taste — opt in to flag nodes nested beyond a fixed depth threshold.
 *
 * The timeline rules are all advisory `warn`: `timeline-empty-section` (a
 * `section` with no time-period entries — renders an empty section header),
 * `timeline-empty-event` (a time period with a blank event field: a `:`
 * that ends its line makes mermaid read the next line as more events of the
 * period, and any other renders an empty event bubble), and
 * `timeline-no-entries` (a `timeline` with no sections and no time periods —
 * parses but renders an empty diagram).
 *
 * The gitGraph rules are all advisory `warn`: `gitgraph-duplicate-commit-id`
 * (the same explicit `id:` on more than one commit — renders but makes
 * `merge`/`cherry-pick` references ambiguous), `gitgraph-duplicate-tag` (the
 * same `tag:` used twice — a copy-paste mistake), and `gitgraph-no-commits` (a
 * `gitGraph` with no commits — parses but renders an empty diagram).
 *
 * The architecture-beta rules are all advisory `warn`:
 * `architecture-no-elements` (a diagram with no declared services, groups, or
 * junctions — parses but renders empty), `architecture-no-edges` (declared
 * symbols but no connections — usually incomplete), and
 * `architecture-duplicate-edge` (the same architecture connection repeated
 * between the same endpoints and ports — a copy-paste smell).
 *
 * The packet-beta rules are all advisory `warn`: `packet-no-fields` (a packet
 * with no field rows — parses but renders empty) and `packet-empty-labels`
 * (a field label that is empty or whitespace-only, which renders blank).
 *
 * The sankey-beta rules are all advisory `warn`: `sankey-duplicate-link`
 * (the same source/target link row repeated — usually a copy-paste mistake)
 * and `sankey-self-loop` (a row whose source and target are the same after
 * trimming, which is usually accidental).
 *
 * The xychart-beta rules are all advisory `warn`: `xychart-no-series`
 * (an xychart-beta with no `bar` or `line` rows — parses but renders no data)
 * and `xychart-series-length-mismatch` (a categorical x-axis list whose label
 * count does not match a bar/line series item count).
 *
 * The radar-beta rules are all advisory `warn`: `radar-no-curves` (axes but no
 * `curve` rows — renders an empty grid, the analogue of `xychart-no-series`),
 * `radar-curve-length-mismatch` (a positional curve whose value count does not
 * match the declared axis count, which mermaid 12 and 13 both leave undrawn), and
 * `radar-duplicate-axis` (two spokes rendering the same label). The length rule
 * deliberately skips the keyed `{axis: value}` curve form: Mermaid rejects an
 * incomplete keyed curve as a parse error, so there is nothing left to warn
 * about. A negative curve value is likewise not a rule — Mermaid's lexer
 * rejects it.
 *
 * The treemap-beta rules are all advisory `warn`: `treemap-zero-value` (a leaf
 * whose value is `0`, which renders as a zero-area rectangle — the analogue of
 * `pie-zero-value`), `treemap-no-leaves` (no row carries a `: value`, so the
 * diagram has no area to draw), `treemap-duplicate-sibling` (two rows rendering
 * the same label under one parent, the analogue of `mindmap-duplicate-sibling`),
 * and `treemap-branch-with-value` (a row that carries a value *and* has rows
 * indented under it — Mermaid types any valued row as a leaf and never nests
 * under it, so those rows silently re-parent). The zero rule is deliberately
 * narrower than `sankey-non-positive-value`: `sankey-beta` accepts a negative
 * link value, but a negative treemap value dies in the lexer, so only the zero
 * half is reachable here.
 *
 * The quadrantChart rules are all advisory `warn`: `quadrant-duplicate-point`
 * (two data points with the same label — renders overlapping markers, usually
 * a copy-paste mistake), `quadrant-no-points` (a quadrantChart with axis or
 * quadrant labels but no data points — parses but renders an empty plot, the
 * analogue of `pie-no-data`), and `quadrant-duplicate-quadrant` (the same
 * quadrant region — `quadrant-1` through `quadrant-4` — labeled more than once;
 * Mermaid silently keeps the last, dropping the earlier label). A point whose
 * x/y is outside `[0, 1]` is intentionally *not* a rule here: Mermaid's grammar
 * rejects it as a syntax error, so the parser already catches it.
 *
 * The experimental-diagram rules are all advisory `warn`: the xychart rules
 * catch missing axes, missing series, and length mismatches Mermaid accepts;
 * the sankey rules catch non-positive link values and self-loops; and the
 * block/packet/architecture rules flag parser-valid diagrams that otherwise
 * render empty.
 *
 * The wardley-beta rules cover the coordinate space and reference integrity,
 * the two things a Wardley map can get wrong while still parsing.
 * `wardley-undefined-component` (`warn`) catches a link endpoint or `evolve`
 * target naming a component that was never declared — mermaid drops both,
 * the renderer filtering links whose endpoints have no position and
 * populateDb skipping an unresolvable `evolve` (silently on mermaid 12; mermaid
 * 13 warns). It deliberately ignores the
 * `pipeline <parent>` reference, which mermaid validates itself.
 *
 * `wardley-orphan-component` (`off`) reports a component no link, `evolve`, or
 * pipeline reaches. It defaults to `off` for the same reason as
 * `no-orphan-nodes`: an isolated component is a legitimate thing to put on a
 * Wardley map. Anchors are excluded — they are user-need markers that stand
 * alone by design.
 *
 * `wardley-no-components` (`warn`) is the analogue of `radar-no-curves`: a map
 * with neither a `component` nor an `anchor` renders as an empty grid. Notes
 * and accelerators do not count — components and anchors are the two rows that
 * become nodes.
 *
 * `wardley-mixed-coordinate-scale` (`warn`) replaces the coordinate rule issue
 * #129 proposed. Mermaid's `toPercent` reads a value at or below 1 as a 0-1
 * fraction and anything above it as a 0-100 percentage, throwing past 100, and
 * its coordinate terminals reject a sign outright and accept a bare integer
 * only for `annotations` / `annotation`, where that same range check catches it
 * — so nothing can land outside the unit square and still parse, and an
 * out-of-range rule has nothing to catch. What is left is the ambiguity: a map
 * that spells some coordinates one way and some the other has at least one
 * value that does not mean what its author intended. The finding points at
 * the minority spelling, ties going to the percentage form, since 0-1
 * decimals are the canonical Wardley notation.
 *
 * `wardley-duplicate-component` (`warn`) keys on the shared component/anchor
 * namespace, because that is the namespace Mermaid itself uses: both register
 * through `addNode` under their bare name, and the builder merges by id, so a
 * repeated name collapses into one node with the last coordinates winning.
 * Pipeline members are exempt — their id is synthetic (`parent_child`), so they
 * cannot collide with a top-level component. `warn` rather than `error`,
 * since a restatement is occasionally deliberate and the last-wins behavior is
 * well defined even when it surprises.
 *
 * The eventmodeling rules cover the same two families of mistake as the
 * wardley-beta ones — reference integrity and reachability — plus one more
 * that mermaid ships a validator for but never runs.
 * `eventmodeling-undefined-frame` catches a `->>` naming a frame id that no
 * frame declares; Mermaid drops the relation (render probe, mermaid 11.15.0:
 * the relation `<path>` count goes from 1 to 0; mermaid 12 still drops it
 * silently, mermaid 13 drops it with a warning), so the arrow the author
 * wrote never appears. It is `error`
 * rather than `warn` — the one departure from the all-`warn` precedent set by
 * the other diagram-type rules — because an undeclared source meets the bar
 * above: it is unambiguously wrong and renders nothing, the same class of
 * certainty as `frontmatter-must-be-first`.
 *
 * Two frames sharing an id had a rule of their own
 * (`eventmodeling-duplicate-frame-id`) until mermaid 12.1 made the repeat a
 * parse error; a rule that can only fire beside the syntax error that already
 * names the defect is noise, so it was removed.
 *
 * `eventmodeling-invalid-flow` (`warn`) catches a frame sourced from a type
 * mermaid's own `EventModelingValidator` forbids: `cmd`/`command` may only be
 * sourced from `ui` or `pcr`/`processor`; `evt`/`event` from `cmd`/`command`;
 * `rmo`/`readmodel` from `evt`/`event`; `pcr`/`processor` from
 * `rmo`/`readmodel`; and `ui` from `rmo`/`readmodel`. Mermaid ships that
 * validator but never runs it at parse time, so nothing reports the
 * violation without this rule.
 *
 * The kanban rules key on the single id namespace mermaid gives the type:
 * columns and cards both register through `addNode` and both surface their id
 * as a DOM id, `<svg-id>-<node-id>`. A node's id is its explicit id
 * (`t1[Card]`), or the text itself when written bare — never its label, so two
 * columns *labelled* `Todo` under distinct ids do not collide.
 *
 * The two duplicate rules split that namespace by the *offending* declaration
 * rather than by the pair of kinds involved, so all four collision directions
 * land with exactly one rule: `kanban-duplicate-column` (`warn`) reports any
 * column whose id is already taken, `kanban-duplicate-task-id` (`warn`) any
 * card. Both nodes always render — nothing in a kanban references a node id, so
 * no relation is lost — and the shared consequence is a document carrying one
 * DOM id twice, which breaks `getElementById`, `#id` selectors, fragment links,
 * and click handlers.
 *
 * Two *columns* is the severe case, and the only one whose damage goes past the
 * id: `getData` gives each colliding column every card whose `parentId`
 * matches, and the renderer then re-filters that already-duplicated list per
 * column, so every card is drawn many times over and appears in columns its
 * author never put it in (render probe, mermaid 11.15.0: two `Todo` columns
 * holding one card each draw four copies of each card).
 *
 * `kanban-empty-column` (`warn`) catches a column with no cards, which renders
 * as a header over empty space — the kanban counterpart of
 * `gantt-empty-section` and `journey-empty-section`.
 *
 * `kanban-no-columns` (`warn`) catches a board with no columns at all, which
 * renders as an empty diagram — the counterpart of `mindmap-no-nodes` and
 * `wardley-no-components`. #149 ruled this rule out on the grounds that an
 * empty kanban is already a parse error; it is not. `kanban\n` parses clean,
 * as do a body of blank lines and one of only `%%` comments. Only `kanban`
 * with no trailing newline fails, which is a jison artifact no fenced or
 * `.mmd` diagram produces. Note that kanban's grammar has no `title` token,
 * so `title Board` declares an ordinary column and this rule stays silent on
 * it — pinned in `mermaid-behavior.test.ts`, since a bump that added the
 * keyword would turn that into a false negative.
 *
 * The ishikawa-beta rules cover the fishbone's structure, which its db never
 * validates — `addNode` normalizes an indent and clamps it, and nothing else.
 * `ishikawa-no-causes` (`warn`) flags a problem with no categories under it:
 * the renderer draws the head, then a spine of *zero* length, so the diagram is
 * a label and nothing more. `ishikawa-empty-category` (`warn`) flags a category
 * with no causes, which draws its bone at one-fifth length (`lineLen = length *
 * (children.length ? 1 : 0.2)`) — a labeled stub. It is scoped to categories
 * because a childless *cause* is a leaf, which is the point of the diagram.
 * `ishikawa-duplicate-sibling` (`warn`) is the analogue of
 * `mindmap-duplicate-sibling`. `ishikawa-deep-nesting` follows
 * `mindmap-deep-nesting` in defaulting to `off`: seven levels render fine, they
 * just stop communicating, and a rule that is a matter of taste should not warn
 * by default.
 *
 * An empty `ishikawa-beta` is *not* covered, though it is reachable on exactly
 * the terms `kanban-no-columns` above was: `ishikawa-beta\n` parses clean and
 * only the no-trailing-newline form fails. #147 excludes it, so it is left for
 * the same follow-up treatment kanban got rather than widened into here;
 * `mermaid-behavior.test.ts` pins the parse so the exclusion stays a choice.
 *
 * The venn-beta rules are advisory `warn` apart from `venn-no-sets`. Three of
 * the six turn on the one thing `vennDB` does not do: `addSubsetData` pushes
 * onto `subsets` without ever deduplicating, either across statements or
 * within one identifier list.
 *
 * `venn-duplicate-set` catches the same set declared twice. The second push
 * adds a circle rather than replacing the first — render probe, mermaid
 * 11.15.0: a two-set diagram goes from 3 regions to 4, the extra one drawn
 * coincident with the original, so nothing looks wrong until the styling or
 * the label does. The label is where it bites: `addSubsetData` records each
 * declaration's own label, but both circles draw the *last* one, so
 * `set A["First"]` followed by `set A["Second"]` renders `Second` twice and
 * `First` nowhere. Identifiers are compared after `normalizeText`, which
 * strips surrounding double quotes, so `set "A"` and `set A` collide.
 *
 * `venn-non-positive-size` catches an explicit `: value` of zero or less, on
 * either a `set` or a `union` — the venn counterpart of `pie-zero-value` and
 * `sankey-non-positive-value`. Unlike treemap, a sign survives the lexer
 * (`NUMERIC` is `[+-]?…`), so both halves are reachable, and each of the four
 * cases is a defect: a zero-sized set erases itself *and* every union over it
 * (3 regions to 1, logging `area A,B not represented on screen`); a
 * zero-sized union parks its label off-canvas; a negative set size distorts
 * the geometry; and a negative union size throws out of the layout, so
 * nothing renders at all.
 *
 * `venn-single-set` catches a diagram declaring one distinct set. It renders —
 * one circle, correctly — but a Venn diagram with nothing to intersect states
 * nothing a label could not, so this is advisory in the spirit of
 * `er-standalone-entity`.
 *
 * `venn-self-union` catches an identifier repeated inside one `union`, as in
 * `union A, A`. The list is sorted but never deduplicated, so the pair reaches
 * the layout as a genuine two-element subset and draws a spurious extra region
 * over the set's own circle. It is the venn counterpart of `sankey-self-loop`.
 * A union naming an *undeclared* set is deliberately not a rule here:
 * `vennDB.validateUnionIdentifiers` throws `unknown set identifier: …`, and it
 * validates in source order, so a forward reference is already an error too —
 * both are the syntax pass's, not ours.
 *
 * `venn-no-sets` catches a body declaring no `set` at all — `venn-beta` alone,
 * or carrying only a `title`, a `style`, or comments. It is the only no-data
 * rule whose subject does not render: `pie-no-data`, `treemap-no-leaves`,
 * `quadrant-no-points`, and `packet-no-fields` each render an empty frame,
 * whereas venn's renderer reaches into an undefined layout and throws
 * `Cannot read properties of undefined (reading 'set')` — render probe,
 * mermaid 11.15.0. That is the `error` criterion below, so this rule is
 * `error`. A body with a `union` but no `set` never gets here:
 * `validateUnionIdentifiers` throws `unknown set identifier: …` in the syntax
 * pass, so "no sets" and "no statements" coincide.
 *
 * `venn-duplicate-union` catches the same intersection declared twice, and is
 * the venn counterpart of `sankey-duplicate-link`. `addSubsetData` sorts each
 * identifier list but never deduplicates across statements, so `union B, A`
 * collides with `union A, B` as surely as a verbatim repeat does — render
 * probe: a two-set diagram goes from 3 regions to 4 either way, the extra one
 * drawn over the original. As with `venn-duplicate-set` the label is where it
 * bites, and it is the last *label-bearing* declaration that wins: both
 * regions draw it, so `union A, B["First"]` followed by `union A, B["Second"]`
 * renders `Second` twice and `First` nowhere. Sizes do not merge either — two
 * `: value`s for one region both reach the layout solver as constraints on the
 * same area. Identifiers are compared after `normalizeText` (so `union "A", B`
 * collides with `union A, B`) but are case-sensitive, since mermaid never
 * folds case: `set a` and `set A` are two sets, and the unions over them are
 * two unions.
 *
 * The treeView-beta rules are both advisory `warn`. `treeview-no-nodes` flags
 * a bare `treeView-beta` header, which parses clean and renders the synthetic
 * `/` root and nothing else. It is not the only reachable empty-diagram case
 * in the #131 batch, as this paragraph once claimed: `kanban-no-columns`
 * above covers the same shape, and an empty `ishikawa-beta` parses too — only
 * the no-trailing-newline form of either dies in the lexer, which no fenced or
 * `.mmd` diagram is. `treeview-duplicate-sibling` is the direct analogue of
 * `mindmap-duplicate-sibling` — two identical labels under one parent both
 * render, so the tree claims a distinction it does not draw.
 *
 * Both once keyed on quoted labels, because that was all the grammar accepted:
 * through mermaid 11.15 a bare `root` after the header was a lexer error, not
 * a node. The file-tree work in 11.16.0 changed that in three ways the scan
 * now has to model. A `BARE_NAME` terminal makes an unquoted word an ordinary
 * node — so keying on quotes would have `treeview-no-nodes` warn about trees
 * mermaid draws in full. A trailing `/` marks a node a directory and is
 * dropped from its name, as are the `:::class`, `icon(…)`, and `## text`
 * annotations, so `treeview-duplicate-sibling` has to compare the stored name
 * rather than the written one. And a body may draw its hierarchy with
 * `├── ` / `└── ` prefixes instead of indentation, which mermaid rewrites into
 * indentation before parsing and which the scan therefore rewrites too. The
 * same release stopped admitting a label after the header keyword, so
 * `treeView-beta "root"` is a parse error rather than a one-node tree.
 *
 * #148 also proposed a `treeview-indent-jump` rule and asked for a call on it.
 * It is not implemented, because the defect it describes is not observable.
 * mermaid's `addNode` takes the indent as a raw *character count* and pops a
 * stack while `level <= top.level`, so any strictly-greater indent is exactly
 * one level deeper and the magnitude is discarded: indenting a child by three
 * "levels" renders byte-for-byte identically to indenting it by one (render
 * probe, mermaid 11.15.0). There is no grammatical indent unit to measure a
 * jump against, so a rule would have to infer one from the rest of the body —
 * which the mindmap, treemap, and kanban rules all decline to do.
 *
 * `frontmatter-must-be-first` is `error`, joining `duplicate-ids`,
 * `eventmodeling-undefined-frame`, and `venn-no-sets` as the only
 * non-advisory rules: on mermaid 12 a diagram whose frontmatter is preceded by
 * anything does not render, so there is no judgment call to defer to the user.
 * mermaid 13 reads that frontmatter and draws the diagram, so there the rule
 * is a portability check and `off` by default (`offByDefaultOn`).
 *
 * Seven more rules are `off` by default on mermaid 13 because mermaid 13
 * reports the same defect itself, as a warning core reports as
 * `mermaid/<CODE>`, on every line the rule reports (the cases in
 * `test/fixtures/mermaid-warning-coverage.json`): `venn-no-sets`,
 * `venn-duplicate-set`, `venn-duplicate-union`, `wardley-undefined-component`,
 * `eventmodeling-undefined-frame`, `requirement-undefined-reference` and
 * `railroad-duplicate-rule` (#439). Turned on, each runs on 13 as on 12, and
 * mermaid's finding on a line the rule reports is left out
 * (`MERMAID_WARNING_OVERLAPS` in `validate13.ts`). `venn-non-positive-size`
 * and `sankey-non-positive-value` stay on, and on 13 report a zero alone, the
 * one case mermaid accepts without a warning.
 *
 * `click-target-not-found` defaults to `off`, joining `no-orphan-nodes`,
 * `prefer-explicit-participants`, `er-standalone-entity`, and
 * `wardley-orphan-component` as opt-in due to false-positive risk: mermaid
 * resolves a click href relative to the *rendered page URL*, not the source
 * file on disk, so "no file next to the diagram source" is a heuristic, not
 * the real semantics. An extensionless route (`click A "./architecture"`, the
 * normal shape of a Docusaurus/MkDocs page link), a query string
 * (`click A "./x.md?plain=1"`, a valid GitHub blob-view link even though
 * `x.md` exists), or a URL-encoded space (`click A "./my%20file.md"` where
 * `my file.md` exists) all read as broken to this heuristic while being
 * perfectly valid links — opt in where the docs site is known to mirror the
 * source tree file-for-file. The heuristic can also miss real breakage: on a
 * case-insensitive filesystem (macOS, Windows) `existsSync` treats
 * `click A "./Architecture.md"` as resolved against an on-disk
 * `architecture.md`, even though the same link 404s on a case-sensitive host
 * (Linux CI, GitHub Pages) — `off` by default limits how often that false
 * quiet matters.
 *
 * The accessibility rules (#230) read only the source. `require-acc-title`
 * defaults to `off`: almost no diagram in the wild carries an `accTitle`, so
 * requiring one is a policy a repository opts into, not a defect. Its scope is
 * every type where `accTitle` renders an SVG `<title>`, probed on mermaid
 * 12.4.1 (C4 diagrams other than `C4Context` render none, so are out too).
 * `low-contrast-style` is `warn`: a `classDef` or `style` that sets both
 * `fill` and `color` below WCAG AA's 4.5:1 makes the label hard to read for
 * anyone, and the statement is the one place to fix it.
 *
 * @internal
 */
export const RULE_METADATA = {
  'duplicate-ids': {
    defaultSeverity: 'error',
    description:
      'Same node id declared twice with conflicting labels; Mermaid silently drops one',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'prefer-flowchart': {
    defaultSeverity: 'warn',
    description:
      'The legacy `graph` keyword; `flowchart` is current and enables per-subgraph `direction`',
    docsScope: 'graph',
  },
  'require-direction': {
    defaultSeverity: 'warn',
    description:
      '`flowchart`/`graph` with no direction; silently defaults to `TD`',
    docsScope: 'flowchart / graph',
  },
  'no-experimental': {
    defaultSeverity: 'warn',
    description:
      '`*-beta` diagram types; unstable syntax that may break on a Mermaid upgrade',
    docsScope: 'all',
  },
  'xychart-missing-x-axis': {
    defaultSeverity: 'warn',
    description:
      'An `xychart-beta` with one or more series but no `x-axis`; the horizontal scale or labels are implicit',
    docsScope: 'xychart-beta',
  },
  'xychart-missing-y-axis': {
    defaultSeverity: 'warn',
    description:
      'An `xychart-beta` with one or more series but no `y-axis`; the vertical scale or units are implicit',
    docsScope: 'xychart-beta',
  },
  'xychart-no-series': {
    defaultSeverity: 'warn',
    description:
      'An `xychart-beta` with no `line [...]` or `bar [...]` series; mermaid 12 parses it and renders an empty chart. Mermaid 12 only: mermaid 13 rejects the diagram itself',
    docsScope: 'xychart-beta',
    majors: [12],
  },
  'xychart-series-length-mismatch': {
    defaultSeverity: 'warn',
    description:
      'An `xychart-beta` whose series lengths do not match each other or a categorical `x-axis` label count',
    docsScope: 'xychart-beta',
  },
  'radar-no-curves': {
    defaultSeverity: 'warn',
    description:
      'A `radar-beta` with no `curve` rows; parses but renders an empty grid',
    docsScope: 'radar-beta',
  },
  'radar-curve-length-mismatch': {
    defaultSeverity: 'warn',
    description:
      'A `radar-beta` positional `curve` whose value count does not match the declared axis count; the curve is not drawn',
    docsScope: 'radar-beta',
  },
  'radar-duplicate-axis': {
    defaultSeverity: 'warn',
    description:
      'A `radar-beta` with two axes rendering the same label, or a keyed curve naming one axis twice (mermaid draws the first value and ignores the rest)',
    docsScope: 'radar-beta',
  },
  'radar-min-above-max': {
    defaultSeverity: 'warn',
    description:
      'A `radar-beta` `min` above `max` (or above the largest value, when `max` is unset): mermaid 12 and 13 draw every value on the rim, so the curves show nothing. On mermaid 12 a `min` equal to `max` too, which draws no curve (13 warns about that itself)',
    docsScope: 'radar-beta',
  },
  'treemap-zero-value': {
    defaultSeverity: 'warn',
    description:
      'A `treemap-beta` leaf with a value of `0`; renders as an invisible (zero-area) rectangle',
    docsScope: 'treemap-beta',
  },
  'treemap-no-leaves': {
    defaultSeverity: 'warn',
    description:
      'A `treemap-beta` with no row carrying a value; every rectangle is sized from leaf values, so it renders empty',
    docsScope: 'treemap-beta',
  },
  'treemap-duplicate-sibling': {
    defaultSeverity: 'warn',
    description:
      'Two `treemap-beta` rows with the same label under one parent; renders two identically labeled boxes',
    docsScope: 'treemap-beta',
  },
  'treemap-branch-with-value': {
    defaultSeverity: 'warn',
    description:
      'A `treemap-beta` row carrying a value with rows indented under it; Mermaid treats it as a leaf and silently re-parents those rows',
    docsScope: 'treemap-beta',
  },
  'sankey-non-positive-value': {
    defaultSeverity: 'warn',
    description:
      'A `sankey-beta` link with a value of `0` or below; the flow has no positive weight. Mermaid 13 reports a negative value itself, as `mermaid/SANKEY_INVALID_VALUE`, and draws a `0` silently, so there the rule reports a value of `0` alone',
    docsScope: 'sankey-beta',
  },
  'sankey-duplicate-link': {
    defaultSeverity: 'warn',
    description:
      'The same `source,target` pair repeated, even with a different value; links stack and the duplicate is usually accidental',
    docsScope: 'sankey-beta',
  },
  'sankey-self-loop': {
    defaultSeverity: 'warn',
    description:
      'A `sankey-beta` link whose source and target are the same; usually a copy-paste mistake. Mermaid 12 only: mermaid 13 rejects the diagram itself',
    docsScope: 'sankey-beta',
    majors: [12],
  },
  'block-no-blocks': {
    defaultSeverity: 'warn',
    description:
      'A `block-beta` diagram with no block declarations; parses but renders empty',
    docsScope: 'block-beta',
  },
  'block-labelled-edge-start': {
    defaultSeverity: 'warn',
    description:
      'A block-diagram edge with a start arrowhead before a quoted label (`A <-- "x" --> B`): mermaid 12 and 13 draw no start arrowhead, so only the end one, or none for an open end (`A <-- "x" --- B`)',
    docsScope: 'block-beta',
  },
  'packet-no-fields': {
    defaultSeverity: 'warn',
    description:
      'A `packet-beta` diagram with no bit-range field rows; parses but renders empty',
    docsScope: 'packet-beta',
  },
  'packet-empty-labels': {
    defaultSeverity: 'warn',
    description:
      'A `packet-beta` field with an empty label; renders a blank cell',
    docsScope: 'packet-beta',
  },
  'architecture-no-elements': {
    defaultSeverity: 'warn',
    description:
      'An `architecture-beta` diagram with no services, groups, or junctions; parses but renders empty',
    docsScope: 'architecture-beta',
  },
  'architecture-no-edges': {
    defaultSeverity: 'warn',
    description:
      'An `architecture-beta` diagram with declared elements but no edges; usually incomplete',
    docsScope: 'architecture-beta',
  },
  'architecture-duplicate-edge': {
    defaultSeverity: 'warn',
    description:
      'The same architecture connection defined more than once; usually a copy-paste mistake',
    docsScope: 'architecture-beta',
  },
  'no-duplicate-edges': {
    defaultSeverity: 'warn',
    description:
      'The same edge defined more than once; renders stacked, usually a copy-paste mistake',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'no-self-loop': {
    defaultSeverity: 'warn',
    description:
      'A node with an edge to itself (`A --> A`); almost always unintentional',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'no-empty-labels': {
    defaultSeverity: 'warn',
    description: 'A node with an empty label (`A[ ]`); renders a blank shape',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'no-orphan-nodes': {
    defaultSeverity: 'off',
    description:
      'A node declared but never connected by an edge. Off by default because it can false-positive on subgraph-only members',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'no-duplicate-node-declarations': {
    defaultSeverity: 'warn',
    description:
      'The same node id declared more than once with the same label; usually copy-paste noise',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'agentflow-node-shares-flow-id': {
    defaultSeverity: 'error',
    description:
      "An agentflow node declared with a label or shape under a `flow`'s id; mermaid draws the flow alone, and the node's label and shape nowhere",
    docsScope: 'agentflow',
  },
  'node-in-two-containers': {
    defaultSeverity: 'warn',
    description:
      'A node written again, alone on its line, in a later subgraph (or agentflow flow) than the one that first lists it; mermaid 12 and 13 keep it in the first, so the later one does not contain it',
    docsScope: 'flowchart / graph / swimlane-beta / agentflow',
  },
  'no-activate-without-deactivate': {
    defaultSeverity: 'warn',
    description:
      'An `activate`/`+` with no matching `deactivate`/`-` or vice versa; leaves a dangling activation bar',
    docsScope: 'sequenceDiagram',
  },
  'prefer-explicit-participants': {
    defaultSeverity: 'off',
    description:
      'A participant used in a message before being declared; Mermaid auto-creates it',
    docsScope: 'sequenceDiagram',
  },
  'sequence-duplicate-participant': {
    defaultSeverity: 'warn',
    description:
      'The same participant or actor id declared more than once; ordering and labels become ambiguous',
    docsScope: 'sequenceDiagram',
  },
  'sequence-link-label-cut': {
    defaultSeverity: 'warn',
    description:
      'A `link` with no `@` (mermaid 12 and 13 open the whole text and cut the label), no blank before its `@` (the label loses a character) or no label before it. `--fix` adds the `@` or the blank where the address is plain',
    docsScope: 'sequenceDiagram',
  },
  'class-duplicate-class': {
    defaultSeverity: 'warn',
    description:
      'The same class declared more than once; Mermaid merges declarations, usually a copy-paste mistake',
    docsScope: 'classDiagram',
  },
  'no-duplicate-methods': {
    defaultSeverity: 'warn',
    description:
      'The same method signature declared twice on one class; renders both',
    docsScope: 'classDiagram',
  },
  'pie-duplicate-label': {
    defaultSeverity: 'warn',
    description:
      'The same pie slice label defined more than once; mermaid keeps the first value and ignores the rest',
    docsScope: 'pie',
  },
  'pie-zero-value': {
    defaultSeverity: 'warn',
    description:
      'A pie slice with a value of `0`; renders as an invisible slice',
    docsScope: 'pie',
  },
  'pie-no-data': {
    defaultSeverity: 'warn',
    description: 'A pie chart with no data slices; renders empty',
    docsScope: 'pie',
  },
  'state-duplicate-state': {
    defaultSeverity: 'warn',
    description:
      'The same state id declared more than once; labels and composite bodies become ambiguous',
    docsScope: 'stateDiagram',
  },
  'state-duplicate-transition': {
    defaultSeverity: 'warn',
    description:
      'The same `src --> tgt : label` transition defined more than once; renders stacked, usually a copy-paste mistake',
    docsScope: 'stateDiagram',
  },
  'state-empty-composite': {
    defaultSeverity: 'warn',
    description:
      'A composite `state X { }` with an empty body; renders as an empty box',
    docsScope: 'stateDiagram',
  },
  'state-self-transition': {
    defaultSeverity: 'off',
    description:
      'A state with a transition to itself (`A --> A`). Off by default because self-transitions are valid and common in state machines',
    docsScope: 'stateDiagram',
  },
  'state-truncated-text': {
    defaultSeverity: 'error',
    description:
      'Text mermaid 12 and 13 cut from a state diagram: the first character of `note left of A:text` (no blank after the `:`; `--fix` adds one), or what follows a second `:` in `state "d" as A : x : y`',
    docsScope: 'stateDiagram',
  },
  'er-duplicate-attribute': {
    defaultSeverity: 'warn',
    description:
      'The same attribute name declared twice inside one entity block',
    docsScope: 'erDiagram',
  },
  'er-duplicate-entity': {
    defaultSeverity: 'warn',
    description:
      'An entity whose attribute block is defined more than once; Mermaid merges them, usually a copy-paste mistake',
    docsScope: 'erDiagram',
  },
  'er-standalone-entity': {
    defaultSeverity: 'off',
    description:
      'An entity with a defined block but no relationship; renders as an isolated box',
    docsScope: 'erDiagram',
  },
  'gantt-duplicate-task-id': {
    defaultSeverity: 'warn',
    description:
      'Two tasks declared with the same explicit id; makes `after`/`until` references ambiguous',
    docsScope: 'gantt',
  },
  'gantt-undefined-dependency': {
    defaultSeverity: 'warn',
    description:
      'A task whose `after`/`until` references an id no task defines; mermaid 12 places it at the chart start, and mermaid 13 at midnight today',
    docsScope: 'gantt',
  },
  'gantt-empty-section': {
    defaultSeverity: 'warn',
    description:
      'A `section` with no tasks; renders as an empty section header',
    docsScope: 'gantt',
  },
  'gantt-ignored-exclude': {
    defaultSeverity: 'warn',
    description:
      'A word in `excludes` that mermaid 12 and 13 ignore (`weekend`, `sat`, `sundays`, a misspelling): they read only `weekends`, full day names and dates. `--fix` rewrites the words that can mean one day only',
    docsScope: 'gantt',
  },
  'gantt-date-format-replaced': {
    defaultSeverity: 'warn',
    description:
      'A second gantt `dateFormat` with another format: mermaid 12 and 13 read every task with the last one, the tasks above it too (`01-02-2024` written under `DD-MM-YYYY` is drawn as 2 January after a later `dateFormat YYYY-MM-DD`)',
    docsScope: 'gantt',
  },
  'requirement-duplicate-name': {
    defaultSeverity: 'warn',
    description:
      'The same requirement or element name defined more than once; relationship and styling targets become ambiguous',
    docsScope: 'requirementDiagram',
  },
  'requirement-duplicate-id': {
    defaultSeverity: 'warn',
    description:
      'The same requirement `id:` value used more than once; requirement IDs should uniquely identify a single requirement',
    docsScope: 'requirementDiagram',
  },
  'requirement-undefined-reference': {
    defaultSeverity: 'warn',
    description:
      'A relationship endpoint whose requirement or element name is never defined in the diagram. Mermaid 13 reports the defect itself, as `mermaid/REQUIREMENT_UNKNOWN_NODE`, so the rule is off by default there',
    docsScope: 'requirementDiagram',
    offByDefaultOn: [13],
  },
  'journey-empty-section': {
    defaultSeverity: 'warn',
    description:
      'A `section` with no tasks; renders as an empty section header',
    docsScope: 'journey',
  },
  'journey-score-out-of-range': {
    defaultSeverity: 'warn',
    description:
      "A task happiness score outside Mermaid's documented 1-5 scale",
    docsScope: 'journey',
  },
  'journey-task-without-actor': {
    defaultSeverity: 'warn',
    description:
      'A journey task with no actor; renders without an owner lane and is usually incomplete',
    docsScope: 'journey',
  },
  'journey-no-tasks': {
    defaultSeverity: 'warn',
    description:
      'A `journey` with no tasks; parses but renders an empty diagram',
    docsScope: 'journey',
  },
  'mindmap-duplicate-sibling': {
    defaultSeverity: 'warn',
    description:
      'Two child nodes under the same parent with identical text; renders two identical branches, usually a copy-paste mistake',
    docsScope: 'mindmap',
  },
  'mindmap-no-nodes': {
    defaultSeverity: 'warn',
    description:
      'A `mindmap` with only the keyword and no nodes; parses but renders an empty diagram',
    docsScope: 'mindmap',
  },
  'mindmap-deep-nesting': {
    defaultSeverity: 'off',
    description:
      'A node nested beyond five levels deep. Off by default because deep nesting is a matter of taste',
    docsScope: 'mindmap',
  },
  'timeline-empty-section': {
    defaultSeverity: 'warn',
    description:
      'A `section` with no time-period entries; renders as an empty section header',
    docsScope: 'timeline',
  },
  'timeline-empty-event': {
    defaultSeverity: 'warn',
    description:
      'A time period with a blank event field; a `:` that ends the line makes mermaid read the next line as more events of the period, and any other renders an empty event bubble',
    docsScope: 'timeline',
  },
  'timeline-no-entries': {
    defaultSeverity: 'warn',
    description:
      'A `timeline` with no sections and no time periods; parses but renders an empty diagram',
    docsScope: 'timeline',
  },
  'gitgraph-duplicate-commit-id': {
    defaultSeverity: 'warn',
    description:
      'The same explicit `id:` on more than one commit; makes `merge`/`cherry-pick` references ambiguous',
    docsScope: 'gitGraph',
  },
  'gitgraph-duplicate-tag': {
    defaultSeverity: 'warn',
    description:
      'The same `tag:` used more than once; two commits render with the same tag',
    docsScope: 'gitGraph',
  },
  'gitgraph-no-commits': {
    defaultSeverity: 'warn',
    description:
      'A `gitGraph` with no commits; parses but renders an empty diagram',
    docsScope: 'gitGraph',
  },
  'quadrant-duplicate-point': {
    defaultSeverity: 'warn',
    description:
      'Two data points with the same label; renders overlapping markers, usually a copy-paste mistake',
    docsScope: 'quadrantChart',
  },
  'quadrant-no-points': {
    defaultSeverity: 'warn',
    description:
      'A quadrantChart with axis or quadrant labels but no data points; parses but renders an empty plot',
    docsScope: 'quadrantChart',
  },
  'quadrant-missing-x-axis': {
    defaultSeverity: 'warn',
    description:
      'A quadrantChart with data points but no `x-axis` label; default axis text hides chart intent',
    docsScope: 'quadrantChart',
  },
  'quadrant-missing-y-axis': {
    defaultSeverity: 'warn',
    description:
      'A quadrantChart with data points but no `y-axis` label; default axis text hides chart intent',
    docsScope: 'quadrantChart',
  },
  'quadrant-duplicate-quadrant': {
    defaultSeverity: 'warn',
    description:
      'The same quadrant region (`quadrant-1`-`quadrant-4`) labeled more than once; Mermaid keeps only the last',
    docsScope: 'quadrantChart',
  },
  'quadrant-color-without-hash': {
    defaultSeverity: 'warn',
    description:
      'A quadrant point or class colour written as hex without `#` (`color: f00`); mermaid 12 writes it into the SVG as is, which is no colour, so the point is drawn black. Mermaid 12 only: mermaid 13 adds the `#` itself. `--fix` adds it',
    docsScope: 'quadrantChart',
    majors: [12],
  },
  'c4-duplicate-id': {
    defaultSeverity: 'warn',
    description:
      'A C4 element or boundary id declared more than once; duplicate ids make relationships and styles ambiguous',
    docsScope: 'C4Context',
  },
  'c4-undefined-relationship-endpoint': {
    defaultSeverity: 'warn',
    description:
      'A C4 relationship whose source or target id is not declared. Mermaid 12 only: mermaid 13 rejects the diagram itself',
    docsScope: 'C4Context',
    majors: [12],
  },
  'c4-undefined-element-style': {
    defaultSeverity: 'warn',
    description:
      'An `UpdateElementStyle` override that references an undeclared C4 element or boundary id',
    docsScope: 'C4Context',
  },
  'c4-undefined-relationship-style-endpoint': {
    defaultSeverity: 'warn',
    description:
      'An `UpdateRelStyle` override whose source or target id is not declared',
    docsScope: 'C4Context',
  },
  'wardley-undefined-component': {
    defaultSeverity: 'warn',
    description:
      'A `wardley-beta` link endpoint or `evolve` target naming a component that was never declared; Mermaid drops it. Mermaid 12 does so silently; mermaid 13 reports the defect itself, as `mermaid/WARDLEY_LINK_DROPPED`, `mermaid/WARDLEY_UNKNOWN_TARGET` or `mermaid/WARDLEY_EVOLVE_PIPELINE_COMPONENT`, so the rule is off by default there',
    docsScope: 'wardley-beta',
    offByDefaultOn: [13],
  },
  'wardley-orphan-component': {
    defaultSeverity: 'off',
    description:
      'A `wardley-beta` component that no link, `evolve`, or pipeline references; renders as an isolated dot',
    docsScope: 'wardley-beta',
  },
  'wardley-no-components': {
    defaultSeverity: 'warn',
    description:
      'A `wardley-beta` with no `component` or `anchor` rows; parses but renders an empty map',
    docsScope: 'wardley-beta',
  },
  'wardley-mixed-coordinate-scale': {
    defaultSeverity: 'warn',
    description:
      'A `wardley-beta` mixing 0-1 decimal and 0-100 percentage coordinates; Mermaid reads each value independently, so one of them is misplaced',
    docsScope: 'wardley-beta',
  },
  'wardley-duplicate-component': {
    defaultSeverity: 'warn',
    description:
      'A `wardley-beta` component or anchor name declared more than once; Mermaid merges them into one node and the last coordinates win',
    docsScope: 'wardley-beta',
  },
  'eventmodeling-undefined-frame': {
    defaultSeverity: 'error',
    description:
      'An `eventmodeling` `->>` naming a frame id that no frame declares; Mermaid drops the relation and the arrow never renders. Mermaid 12 does so silently; mermaid 13 reports the defect itself, as `mermaid/EVENTMODELING_UNKNOWN_SOURCE`, so the rule is off by default there',
    docsScope: 'eventmodeling',
    offByDefaultOn: [13],
  },
  'eventmodeling-invalid-flow': {
    defaultSeverity: 'warn',
    description:
      "An `eventmodeling` frame sourced from a type Mermaid's own validator forbids; mermaid 12 ships that validator but never runs it, and mermaid 13 only warns",
    docsScope: 'eventmodeling',
  },
  'kanban-duplicate-column': {
    defaultSeverity: 'warn',
    description:
      'A `kanban` column whose id is already taken; against another column, mermaid 13 folds the two into one and mermaid 12 hands every card under either one to both, so cards render many times over and in the wrong column',
    docsScope: 'kanban',
  },
  'kanban-duplicate-task-id': {
    defaultSeverity: 'warn',
    description:
      'A `kanban` card whose id is already taken by another card or a column; both render, and on mermaid 12 the document ends up with two elements carrying one DOM id',
    docsScope: 'kanban',
  },
  'kanban-empty-column': {
    defaultSeverity: 'warn',
    description:
      'A `kanban` column with no cards; renders as a header over empty space',
    docsScope: 'kanban',
  },
  'kanban-no-columns': {
    defaultSeverity: 'warn',
    description:
      'A `kanban` with no columns at all; parses but renders an empty diagram',
    docsScope: 'kanban',
  },
  'venn-duplicate-set': {
    defaultSeverity: 'warn',
    description:
      'A `venn-beta` set declared twice; Mermaid adds a second circle coincident with the first rather than replacing it, and both draw the last label, so an earlier one never renders. Mermaid 13 reports the defect itself, as `mermaid/VENN_DUPLICATE`, so the rule is off by default there',
    docsScope: 'venn-beta',
    offByDefaultOn: [13],
  },
  'venn-non-positive-size': {
    defaultSeverity: 'warn',
    description:
      'A `venn-beta` set or union with an explicit size of zero or less; a zero-sized set erases itself and every intersection over it, and a negative one distorts the layout on mermaid 12 (or throws out of it, for a `union`). Mermaid 13 reports a negative size itself, as `mermaid/VENN_INVALID_SIZE`, and draws a `0` silently, so there the rule reports a size of `0` alone',
    docsScope: 'venn-beta',
  },
  'venn-single-set': {
    defaultSeverity: 'warn',
    description:
      'A `venn-beta` diagram declaring one distinct set; it renders as a single circle, with nothing to intersect',
    docsScope: 'venn-beta',
  },
  'venn-self-union': {
    defaultSeverity: 'warn',
    description:
      'A `venn-beta` `union` naming the same set twice; the list is never deduplicated, so the set is intersected with itself and draws a spurious extra region',
    docsScope: 'venn-beta',
  },
  'venn-no-sets': {
    defaultSeverity: 'error',
    description:
      "A `venn-beta` diagram declaring no `set`; unlike the other no-data rules it does not render an empty frame: mermaid 12's renderer throws, and mermaid 13 draws the title alone. Mermaid 13 reports the defect itself, as `mermaid/VENN_EMPTY`, so the rule is off by default there",
    docsScope: 'venn-beta',
    offByDefaultOn: [13],
  },
  'venn-duplicate-union': {
    defaultSeverity: 'warn',
    description:
      'A `venn-beta` intersection declared twice; each list is sorted but never deduplicated, so `union B, A` collides with `union A, B` and a second region is drawn over the first. Mermaid 13 reports the defect itself, as `mermaid/VENN_DUPLICATE`, so the rule is off by default there',
    docsScope: 'venn-beta',
    offByDefaultOn: [13],
  },
  'treeview-no-nodes': {
    defaultSeverity: 'warn',
    description:
      'A `treeView-beta` with no nodes; unlike the other indented types an empty body parses clean, and renders as an empty tree',
    docsScope: 'treeView-beta',
  },
  'treeview-duplicate-sibling': {
    defaultSeverity: 'warn',
    description:
      'Two `treeView-beta` nodes with the same label under one parent; compared after the trailing `/` and any annotations come off, so `a/` repeats `a`. Both render, so the tree draws a distinction it does not have',
    docsScope: 'treeView-beta',
  },
  'ishikawa-no-causes': {
    defaultSeverity: 'warn',
    description:
      'An `ishikawa-beta` problem with no categories under it; renders as the problem head above a zero-length spine',
    docsScope: 'ishikawa-beta',
  },
  'ishikawa-empty-category': {
    defaultSeverity: 'warn',
    description:
      'An `ishikawa-beta` category with no causes; its bone draws at a fifth of full length with nothing attached',
    docsScope: 'ishikawa-beta',
  },
  'ishikawa-deep-nesting': {
    defaultSeverity: 'off',
    description:
      'An `ishikawa-beta` node nested beyond five levels deep. Off by default because deep nesting is a matter of taste',
    docsScope: 'ishikawa-beta',
  },
  'ishikawa-duplicate-sibling': {
    defaultSeverity: 'warn',
    description:
      'Two `ishikawa-beta` nodes with identical text under one parent; the same cause renders twice',
    docsScope: 'ishikawa-beta',
  },
  // Document-shape rule. Like the directive-correctness rules below it
  // describes the body rather than any one diagram type.
  'frontmatter-must-be-first': {
    defaultSeverity: 'error',
    description:
      'A `%%` comment or blank line before the YAML frontmatter; mermaid 12 fails to render the diagram, and not every one of its parsers rejects it. Mermaid 13 reads the frontmatter there and draws the diagram, so the rule is off by default on mermaid 13: turn it on where an older mermaid must render the diagram too',
    docsScope: 'all',
    offByDefaultOn: [13],
  },
  // Directive-correctness rules. They describe the suppression comments
  // themselves rather than any diagram type.
  'suppression-unknown-rule': {
    defaultSeverity: 'warn',
    description:
      'A suppression directive naming a rule id that does not exist; the directive silently suppresses nothing',
    docsScope: 'all',
  },
  'suppression-unused': {
    defaultSeverity: 'warn',
    description:
      'A well-formed suppression directive that suppressed no finding; usually a stale directive left behind after a fix',
    docsScope: 'all',
  },
  'suppression-malformed': {
    defaultSeverity: 'warn',
    description:
      'A suppression directive with no reason, no rule ids, an `enable` closing nothing, or `mermaid` named at line scope',
    docsScope: 'all',
  },
  'click-target-not-found': {
    defaultSeverity: 'off',
    description:
      'A `click` statement whose target is a local relative file path that does not exist relative to the containing file',
    docsScope: 'flowchart / graph / gantt',
  },
  'direction-text-drops-line': {
    defaultSeverity: 'error',
    description:
      'A line with `direction LR` (or TB, BT, RL, TD) in its text: a label, a note or a trailing comment. mermaid 12 and 13 read the whole line as a direction statement, so nothing on it is drawn, and it sets the direction of its subgraph, or of a class, state or ER diagram',
    docsScope:
      'flowchart / graph / swimlane-beta / agentflow / classDiagram / stateDiagram / erDiagram',
  },
  'trailing-comment-drawn': {
    defaultSeverity: 'warn',
    description:
      'A `%%` comment, after a blank, following a statement whose text runs to the end of the line (a sequence message, a class member, a state label, a mindmap node, a journey or timeline line, ...); mermaid 12 and 13 draw the comment as part of the text, or after a class relation join it to the next line',
    docsScope:
      'sequenceDiagram / classDiagram / stateDiagram / mindmap / kanban / journey / timeline / ishikawa-beta / block-beta / gantt / quadrantChart / C4Context / requirementDiagram / zenuml',
  },
  'keyword-case-ignored': {
    defaultSeverity: 'warn',
    description:
      'A word mermaid 12 and 13 read in one case only, written in another, which they ignore without a word: `%%{INIT: ...}%%`, `xychart Horizontal`, a C4 `$BgColor=` argument, a venn `style A Fill:` key. `--fix` rewrites the case',
    docsScope: 'all (`%%{init}%%`) / xychart-beta / C4Context / venn-beta',
  },
  'undefined-target': {
    defaultSeverity: 'warn',
    description:
      "A statement that names an id the diagram does not have, where mermaid 13 does not warn: a state note (mermaid creates the state), an agentflow `style` (mermaid creates the node), a flowchart `class` or `click`, a class diagram `cssClass`, `click`, `link`, `callback`, `note for` or `style`, a state or ER `style`/`class`, a block `class` (not a block `style`, which mermaid 13 warns about), a quadrant point's `:::class` with no `classDef`",
    docsScope:
      'flowchart / graph / swimlane-beta / agentflow / stateDiagram / classDiagram / erDiagram / block-beta / quadrantChart',
  },
  'setting-replaced': {
    defaultSeverity: 'warn',
    description:
      'A statement written again with another value where mermaid 12 and 13 keep only the last one, silently: `accTitle`, `accDescr`, a drawn `title`, a `direction` in one subgraph or flow (or at the top of a class or ER diagram), a block `columns`, an xychart or quadrant `x-axis`/`y-axis`, a gantt `axisFormat`, or a key written twice in an `%%{init: ...}%%` directive',
    docsScope: 'all',
  },
  'railroad-duplicate-rule': {
    defaultSeverity: 'warn',
    description:
      'A railroad grammar rule defined more than once; each definition renders as its own diagram instead of merging. Mermaid 13 reports the defect itself, as `mermaid/RAILROAD_DUPLICATE_RULE`, so the rule is off by default there',
    docsScope: 'railroad-*',
    offByDefaultOn: [13],
  },
  // ZenUML is bundled by mermaid 13 only, so these run on 13 alone.
  'zenuml-late-alias': {
    defaultSeverity: 'warn',
    description:
      'A ZenUML participant given an alias (`B as Bob`) below the first message; mermaid 13 keeps the name on the lifeline and draws the name and the alias as two more messages',
    docsScope: 'zenuml',
    majors: [13],
  },
  'zenuml-empty-group': {
    defaultSeverity: 'warn',
    description:
      'A ZenUML `group` with no participants; mermaid 13 does not draw it',
    docsScope: 'zenuml',
    majors: [13],
  },
  'zenuml-redeclared-participant': {
    defaultSeverity: 'warn',
    description:
      'A ZenUML participant declared again with a different alias, annotator, stereotype, colour or width; mermaid 13 draws only the last, without a warning',
    docsScope: 'zenuml',
    majors: [13],
  },
  'zenuml-participant-in-two-groups': {
    defaultSeverity: 'warn',
    description:
      'A ZenUML participant listed in two `group`s; mermaid 13 draws both groups around it, so they overlap',
    docsScope: 'zenuml',
    majors: [13],
  },
  // The YAML diagram is bundled by mermaid 13 only.
  'yaml-folded-line-break': {
    defaultSeverity: 'warn',
    description:
      'A YAML folded block scalar (`>`) whose value keeps a line break, as the default `>` does at its end; mermaid 13 draws the break as a visible `\\n`',
    docsScope: 'yaml',
    majors: [13],
  },
  // Embedded diagrams (`mermaid <id> { ... }` in a flowchart or state
  // diagram) are new in mermaid 13.
  'embedded-config-ignored': {
    defaultSeverity: 'warn',
    description:
      "An embedded diagram's config setting anything but a diagram type's section (`theme`, `look`, …); mermaid 13 drops it, warning only when it draws the diagram",
    docsScope: 'embedded diagrams',
    majors: [13],
  },
  'require-acc-title': {
    defaultSeverity: 'off',
    description:
      'A diagram with no `accTitle`; screen readers announce it with no name. A visible `title` does not count',
    docsScope:
      'all but mindmap / timeline / kanban / block-beta / sankey-beta / eventmodeling / venn-beta / ishikawa-beta',
  },
  'low-contrast-style': {
    defaultSeverity: 'warn',
    description:
      'A `classDef` or `style` setting both `fill` and `color` with a contrast below 4.5:1 (WCAG AA); the label is hard to read',
    docsScope:
      'flowchart / graph / classDiagram / stateDiagram / erDiagram / requirementDiagram / block-beta / treemap-beta / swimlane-beta / usecase-beta / agentflow',
  },
  'unclosed-acc-descr': {
    defaultSeverity: 'error',
    description:
      "An `accDescr {` that a later block's `}` closes, or (flowchart, sequence, state, xychart) that is never closed; mermaid 12 and 13 read the lines up to that `}` as description text, or draw nothing after the block. On mermaid 13 an xychart reports the unclosed block itself (`XYCHART_UNCLOSED_DESCRIPTION`), so it is checked there on 12 only",
    docsScope:
      'flowchart / graph / swimlane-beta / agentflow / sequenceDiagram / stateDiagram / requirementDiagram / radar-beta / xychart-beta',
  },
  // Raised by `validate13.ts` from what mermaid 13 itself returns, not by a
  // rule under `semantic/rules/`, so it reports nothing on mermaid 12.
  'mermaid-warnings': {
    defaultSeverity: 'warn',
    description:
      "A warning mermaid 13 itself returns for a diagram it parses, such as a `style` naming a node that does not exist, reported once per defect as `mermaid/` and mermaid's code (`mermaid/STYLE_UNKNOWN_NODE`), which `rules` and directives can also name on its own; dropped where one of mermaid-lint's own rules reports the same defect on the same line",
    docsScope: 'all',
  },
} satisfies Record<RuleId, RuleMetadata>;

/** Every known rule id, derived from the metadata table. */
export const ALL_RULE_IDS = Object.keys(RULE_METADATA) as RuleId[];

function defaultsFromMetadata(): ResolvedRules {
  const defaults = {} as ResolvedRules;
  for (const id of ALL_RULE_IDS) {
    defaults[id] = RULE_METADATA[id].defaultSeverity;
  }
  return defaults;
}

/**
 * Type guard for a {@link RuleSeverity} string, for validating config input.
 *
 * @param value - The value to test.
 * @returns `true` if `value` is `'off'`, `'warn'`, or `'error'`.
 * @public
 */
export function isRuleSeverity(value: unknown): value is RuleSeverity {
  return value === 'off' || value === 'warn' || value === 'error';
}

/**
 * Type guard for a {@link RuleId} string, for validating rule ids from
 * untrusted input (CLI args, config files) before calling {@link explainRule}
 * or indexing rule-keyed data.
 *
 * @param value - The value to test.
 * @returns `true` if `value` is a known rule id.
 * @public
 */
export function isRuleId(value: unknown): value is RuleId {
  return (
    typeof value === 'string' &&
    (ALL_RULE_IDS as readonly string[]).includes(value)
  );
}

/**
 * A rule that no longer exists, kept by id so a config or a suppression
 * directive that still names it is told why, instead of being read as a typo.
 *
 * @public
 */
export interface RemovedRule {
  /** The release that removed it, e.g. `1.0.0`. */
  since: string;
  /** Why, as the rest of a sentence that starts "it was removed because". */
  reason: string;
  /** The rule or mermaid warning id that reports the defect now, if any. */
  replacedBy?: string;
}

/**
 * Every rule id that was removed, with the release and the reason. An id
 * here is never a {@link RuleId}: add the entry in the change that deletes
 * the rule. A suppression directive naming one keeps working for its other
 * ids (see `Directive.removed`), and a config's `rules` naming one is
 * accepted (see {@link removedRulesIn}).
 *
 * @public
 */
export const REMOVED_RULES: Readonly<Record<string, RemovedRule>> = {};

/**
 * What to tell someone who still names a removed rule.
 *
 * @param ruleId - An id in {@link REMOVED_RULES}.
 * @param removed - Its entry.
 * @returns One sentence on one line, with no trailing period.
 * @public
 */
export function removedRuleMessage(
  ruleId: string,
  removed: RemovedRule,
): string {
  const now =
    removed.replacedBy === undefined
      ? ''
      : `; \`${removed.replacedBy}\` reports it now`;
  return `rule "${ruleId}" was removed in ${removed.since} because ${removed.reason}${now}`;
}

/**
 * The removed rules a `rules` config still names, each with what to say
 * about it. Naming one is not an error: the entry does nothing, and can be
 * deleted.
 *
 * @param rules - A config's `rules`, as loaded (untyped input).
 * @returns One message per removed id, in the config's order.
 * @public
 */
export function removedRulesIn(rules: unknown): string[] {
  if (typeof rules !== 'object' || rules === null) return [];
  return Object.keys(rules)
    .filter((id) => Object.hasOwn(REMOVED_RULES, id))
    .map(
      (id) =>
        `rules names "${id}": ${removedRuleMessage(id, REMOVED_RULES[id] as RemovedRule)}; delete the entry`,
    );
}

/**
 * Where {@link resolveRules} and {@link RULE_DEFAULTS} record the rules the
 * user's `rules` named, so a rule `off` by default on one major
 * (`offByDefaultOn`) runs there when the user set it to the severity it
 * defaults to on the others.
 */
const CONFIGURED = Symbol('configured rules');

/**
 * Attach the record of configured rule ids. Not enumerable, so the map still
 * equals and serializes as the plain one.
 */
function withConfigured(
  rules: ResolvedRules,
  configured: readonly string[],
): ResolvedRules {
  Object.defineProperty(rules, CONFIGURED, { value: configured });
  return rules;
}

/**
 * Whether `rules` asks for `ruleId`. A map with a record (from
 * {@link resolveRules} or {@link RULE_DEFAULTS}) asks for the rules it names
 * and any it holds at a severity other than the default. A map with none,
 * built by hand or spread from another, is read literally, so it asks for
 * every rule it holds.
 */
function isConfigured(rules: ResolvedRules, ruleId: RuleId): boolean {
  const named = (rules as { [CONFIGURED]?: readonly string[] })[CONFIGURED];
  return (
    named === undefined ||
    named.includes(ruleId) ||
    rules[ruleId] !== RULE_METADATA[ruleId].defaultSeverity
  );
}

/**
 * Default severity for each rule, derived from the metadata table. It records
 * that no rule was configured, so a rule `off` by default on one mermaid major
 * stays off there; a spread copy loses that record (see {@link ResolvedRules}).
 */
export const RULE_DEFAULTS: ResolvedRules = withConfigured(
  defaultsFromMetadata(),
  [],
);

/**
 * Resolve user configuration into a concrete severity for every rule.
 *
 * - `semantic: false` is a hard override that disables every rule (it backs the
 *   `--no-semantic` flag and the `semantic: false` config key).
 * - Otherwise the user's `rules` map is layered over {@link RULE_DEFAULTS},
 *   its `mermaid/<CODE>` entries (one mermaid warning code each) included.
 *
 * @param opts - `rules` (per-rule overrides) and `semantic` (master switch).
 * @returns A {@link ResolvedRules} with a severity for every known rule.
 * @public
 */
export function resolveRules(
  opts: {
    rules?: RulesConfig;
    semantic?: boolean;
  } = {},
): ResolvedRules {
  if (opts.semantic === false) {
    const allOff = {} as ResolvedRules;
    for (const id of ALL_RULE_IDS) allOff[id] = 'off';
    return allOff;
  }
  const configured = opts.rules ?? {};
  return withConfigured(
    { ...RULE_DEFAULTS, ...configured },
    Object.keys(configured),
  );
}

/**
 * Every rule, grouped as the rules index lists them. Each rule is in exactly
 * one group.
 *
 * @public
 */
export const RULE_GROUPS: readonly RuleGroup[] = RULE_EXAMPLE_GROUPS.map(
  ({ id, title, members }) => ({
    id,
    title,
    ruleIds: ALL_RULE_IDS.filter((ruleId) => members.includes(ruleId)),
  }),
);

/**
 * The page that documents a rule, with its examples rendered.
 *
 * @param ruleId - A semantic rule id, or a mermaid warning id, whose page is
 *   `mermaid-warnings`'.
 * @returns `https://mermaidlint.com/rules/<ruleId>/`.
 * @public
 */
export function ruleDocsUrl(ruleId: RuleId | MermaidWarningId): string {
  const page = ruleId.startsWith('mermaid/') ? 'mermaid-warnings' : ruleId;
  return `https://mermaidlint.com/rules/${page}/`;
}

/**
 * The severity of a finding with the id `id`, one mermaid warning code: the
 * one `rules` sets for that code, or else `mermaid-warnings`' severity. A
 * per-code setting wins either way, so a code can be turned on while the
 * group is `off`, or off while the group is on.
 *
 * @param rules - Resolved per-rule severities.
 * @param id - A mermaid warning id, e.g. `mermaid/SANKEY_INVALID_VALUE`.
 * @internal
 */
export function mermaidWarningSeverity(
  rules: ResolvedRules,
  id: MermaidWarningId,
): RuleSeverity {
  return rules[id] ?? rules['mermaid-warnings'];
}

/**
 * Look up the default severity, scope, rationale and examples for a semantic
 * rule — the data behind `mermaid-lint explain <rule-id>`.
 *
 * @param ruleId - A semantic rule id.
 * @returns The rule's default severity, docs scope, one-line description,
 *   example pair and docs page, and the mermaid majors it runs on when not every one.
 * @public
 */
export function explainRule(ruleId: RuleId): {
  defaultSeverity: RuleSeverity;
  docsScope: RuleDocsScope;
  description: string;
  examples: RuleExample;
  docsUrl: string;
  /** The mermaid majors the rule runs on; absent when it runs on every one. */
  majors?: readonly MermaidMajor[];
  /**
   * The mermaid majors the rule is `off` by default on, though it runs there
   * when configured; absent when `defaultSeverity` holds on every one.
   */
  offByDefaultOn?: readonly MermaidMajor[];
} {
  const {
    defaultSeverity,
    docsScope,
    description,
    majors,
    offByDefaultOn,
  }: RuleMetadata = RULE_METADATA[ruleId];
  return {
    defaultSeverity,
    docsScope,
    description,
    examples: RULE_EXAMPLES[ruleId],
    docsUrl: ruleDocsUrl(ruleId),
    ...(majors === undefined ? {} : { majors }),
    ...(offByDefaultOn === undefined ? {} : { offByDefaultOn }),
  };
}

/**
 * Whether a rule runs on a block that mermaid `major` validates. A rule with
 * no `majors` runs on every one.
 */
function ruleRunsOn(ruleId: RuleId, major: number): boolean {
  const { majors }: RuleMetadata = RULE_METADATA[ruleId];
  return majors === undefined || (majors as readonly number[]).includes(major);
}

/**
 * Whether a rule's default is `off` on mermaid `major` (`offByDefaultOn`).
 */
function offByDefaultOn(ruleId: RuleId, major: number): boolean {
  const { offByDefaultOn: off }: RuleMetadata = RULE_METADATA[ruleId];
  return off !== undefined && (off as readonly number[]).includes(major);
}

/**
 * A rule's default severity on a block that mermaid `major` validates: its
 * `defaultSeverity`, or `off` where its metadata says it is off by default on
 * that major. {@link RULE_DEFAULTS} holds `defaultSeverity`.
 *
 * @param ruleId - A semantic rule id.
 * @param major - The major version of the validating mermaid.
 * @public
 */
export function defaultSeverityOn(ruleId: RuleId, major: number): RuleSeverity {
  return offByDefaultOn(ruleId, major)
    ? 'off'
    : RULE_METADATA[ruleId].defaultSeverity;
}

/**
 * The severity a rule runs at on a block that mermaid `major` validates:
 * `off` where it does not run on that major (`majors`), or where it is off by
 * default there (`offByDefaultOn`) and `rules` does not turn it on; otherwise
 * its severity in `rules`.
 *
 * @param rules - Resolved per-rule severities.
 * @param ruleId - A semantic rule id.
 * @param major - The major version of the validating mermaid.
 * @internal
 */
export function severityOn(
  rules: ResolvedRules,
  ruleId: RuleId,
  major: number,
): RuleSeverity {
  if (!ruleRunsOn(ruleId, major)) return 'off';
  if (offByDefaultOn(ruleId, major) && !isConfigured(rules, ruleId)) {
    return 'off';
  }
  return rules[ruleId];
}

/** Every mermaid major a rule's severity can depend on. */
const MERMAID_MAJORS: readonly MermaidMajor[] = [12, 13];

/**
 * What a resolved rules map decides, as plain data: for each mermaid major,
 * the severity every rule runs at there ({@link severityOn}). Two maps that
 * lint alike give equal results, and two that lint differently do not, which
 * the map itself cannot promise once serialized: which rules the user's
 * `rules` named is recorded off the map's enumerable entries, and it decides
 * whether a rule `off` by default on one major runs there. Use this, never
 * the map, wherever a rules map is hashed, compared or stored (the CLI's
 * `--cache` key does).
 *
 * @param rules - Resolved per-rule severities.
 * @returns For each supported major, a severity per rule id.
 * @public
 */
export function effectiveRules(
  rules: ResolvedRules,
): Record<MermaidMajor, Record<RuleId | MermaidWarningId, RuleSeverity>> {
  const result = {} as Record<
    MermaidMajor,
    Record<RuleId | MermaidWarningId, RuleSeverity>
  >;
  // The per-code settings, sorted so two maps naming the same codes agree.
  const codes = Object.keys(rules).filter(isMermaidWarningId).sort();
  for (const major of MERMAID_MAJORS) {
    const severities = {} as Record<RuleId | MermaidWarningId, RuleSeverity>;
    for (const id of ALL_RULE_IDS)
      severities[id] = severityOn(rules, id, major);
    for (const id of codes) severities[id] = mermaidWarningSeverity(rules, id);
    result[major] = severities;
  }
  return result;
}
