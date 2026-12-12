# Semantic Rules

In addition to syntax errors, mermaid-lint runs semantic rules over diagrams
that `mermaid.parse()` accepts but that may be legacy, ambiguous, or render
incorrectly.

Each rule has a severity:

- `off` disables the rule.
- `warn` reports the rule without failing the run unless `--strict` is enabled.
- `error` fails the run outright.

Tune rules through the `rules` config key. Most rules default to `warn`. Four
default to `error`, because none leaves a judgment call to the reader:
`duplicate-ids` (Mermaid renders the wrong result),
`eventmodeling-undefined-frame` (Mermaid drops the arrow, which never renders),
`venn-no-sets` (Mermaid's renderer throws, so the diagram never appears), and
`frontmatter-must-be-first` (Mermaid does not render the diagram at all).

## Rule Reference

The **Flags** column is the text `mermaid-lint explain <rule-id>` prints. Its
source is `RULE_METADATA` in `packages/core/src/rules.ts`, and
`packages/core/test/rule-docs.test.ts` fails when a cell and its entry there
differ — reword both together.

| Rule | Default | Flags | Scope |
|---|---|---|---|
| `duplicate-ids` | `error` | Same node id declared twice with conflicting labels; Mermaid silently drops one | flowchart / graph / swimlane-beta / agentflow |
| `prefer-flowchart` | `warn` | The legacy `graph` keyword; `flowchart` is current and enables per-subgraph `direction` | graph |
| `require-direction` | `warn` | `flowchart`/`graph` with no direction; silently defaults to `TD` | flowchart / graph |
| `no-experimental` | `warn` | `*-beta` diagram types; unstable syntax that may break on a Mermaid upgrade | all |
| `xychart-missing-x-axis` | `warn` | An `xychart-beta` with one or more series but no `x-axis`; the horizontal scale or labels are implicit | xychart-beta |
| `xychart-missing-y-axis` | `warn` | An `xychart-beta` with one or more series but no `y-axis`; the vertical scale or units are implicit | xychart-beta |
| `xychart-no-series` | `warn` | An `xychart-beta` with no `line [...]` or `bar [...]` series; parses but renders empty | xychart-beta |
| `xychart-series-length-mismatch` | `warn` | An `xychart-beta` whose series lengths do not match each other or a categorical `x-axis` label count | xychart-beta |
| `radar-no-curves` | `warn` | A `radar-beta` with no `curve` rows; parses but renders an empty grid | radar-beta |
| `radar-curve-length-mismatch` | `warn` | A `radar-beta` positional `curve` whose value count does not match the declared axis count; renders a misaligned polygon | radar-beta |
| `radar-duplicate-axis` | `warn` | A `radar-beta` with two axes rendering the same label | radar-beta |
| `treemap-zero-value` | `warn` | A `treemap-beta` leaf with a value of `0`; renders as an invisible (zero-area) rectangle | treemap-beta |
| `treemap-no-leaves` | `warn` | A `treemap-beta` with no row carrying a value; every rectangle is sized from leaf values, so it renders empty | treemap-beta |
| `treemap-duplicate-sibling` | `warn` | Two `treemap-beta` rows with the same label under one parent; renders two identically labeled boxes | treemap-beta |
| `treemap-branch-with-value` | `warn` | A `treemap-beta` row carrying a value with rows indented under it; Mermaid treats it as a leaf and silently re-parents those rows | treemap-beta |
| `sankey-non-positive-value` | `warn` | A `sankey-beta` link with a value of `0` or below; the flow has no positive weight | sankey-beta |
| `sankey-duplicate-link` | `warn` | The same `source,target` pair repeated, even with a different value; links stack and the duplicate is usually accidental | sankey-beta |
| `sankey-self-loop` | `warn` | A `sankey-beta` link whose source and target are the same; usually a copy-paste mistake | sankey-beta |
| `block-no-blocks` | `warn` | A `block-beta` diagram with no block declarations; parses but renders empty | block-beta |
| `packet-no-fields` | `warn` | A `packet-beta` diagram with no bit-range field rows; parses but renders empty | packet-beta |
| `packet-empty-labels` | `warn` | A `packet-beta` field with an empty label; renders a blank cell | packet-beta |
| `architecture-no-elements` | `warn` | An `architecture-beta` diagram with no services, groups, or junctions; parses but renders empty | architecture-beta |
| `architecture-no-edges` | `warn` | An `architecture-beta` diagram with declared elements but no edges; usually incomplete | architecture-beta |
| `architecture-duplicate-edge` | `warn` | The same architecture connection defined more than once; usually a copy-paste mistake | architecture-beta |
| `no-duplicate-edges` | `warn` | The same edge defined more than once; renders stacked, usually a copy-paste mistake | flowchart / graph / swimlane-beta / agentflow |
| `no-self-loop` | `warn` | A node with an edge to itself (`A --> A`); almost always unintentional | flowchart / graph / swimlane-beta / agentflow |
| `no-empty-labels` | `warn` | A node with an empty label (`A[ ]`); renders a blank shape | flowchart / graph / swimlane-beta / agentflow |
| `no-orphan-nodes` | `off` | A node declared but never connected by an edge. Off by default because it can false-positive on subgraph-only members | flowchart / graph / swimlane-beta / agentflow |
| `no-duplicate-node-declarations` | `warn` | The same node id declared more than once with the same label; usually copy-paste noise | flowchart / graph / swimlane-beta / agentflow |
| `no-activate-without-deactivate` | `warn` | An `activate`/`+` with no matching `deactivate`/`-` or vice versa; leaves a dangling activation bar | sequenceDiagram |
| `prefer-explicit-participants` | `off` | A participant used in a message before being declared; Mermaid auto-creates it | sequenceDiagram |
| `sequence-duplicate-participant` | `warn` | The same participant or actor id declared more than once; ordering and labels become ambiguous | sequenceDiagram |
| `class-duplicate-class` | `warn` | The same class declared more than once; Mermaid merges declarations, usually a copy-paste mistake | classDiagram |
| `no-duplicate-methods` | `warn` | The same method signature declared twice on one class; renders both | classDiagram |
| `pie-duplicate-label` | `warn` | The same pie slice label defined more than once; usually a copy-paste mistake | pie |
| `pie-zero-value` | `warn` | A pie slice with a value of `0`; renders as an invisible slice | pie |
| `pie-no-data` | `warn` | A pie chart with no data slices; renders empty | pie |
| `state-duplicate-state` | `warn` | The same state id declared more than once; labels and composite bodies become ambiguous | stateDiagram |
| `state-duplicate-transition` | `warn` | The same `src --> tgt : label` transition defined more than once; renders stacked, usually a copy-paste mistake | stateDiagram |
| `state-empty-composite` | `warn` | A composite `state X { }` with an empty body; renders as an empty box | stateDiagram |
| `state-self-transition` | `off` | A state with a transition to itself (`A --> A`). Off by default because self-transitions are valid and common in state machines | stateDiagram |
| `er-duplicate-attribute` | `warn` | The same attribute name declared twice inside one entity block | erDiagram |
| `er-duplicate-entity` | `warn` | An entity whose attribute block is defined more than once; Mermaid merges them, usually a copy-paste mistake | erDiagram |
| `er-standalone-entity` | `off` | An entity with a defined block but no relationship; renders as an isolated box | erDiagram |
| `gantt-duplicate-task-id` | `warn` | Two tasks declared with the same explicit id; makes `after`/`until` references ambiguous | gantt |
| `gantt-undefined-dependency` | `warn` | A task whose `after`/`until` references an id no task defines; Mermaid places it at the chart start | gantt |
| `gantt-empty-section` | `warn` | A `section` with no tasks; renders as an empty section header | gantt |
| `requirement-duplicate-name` | `warn` | The same requirement or element name defined more than once; relationship and styling targets become ambiguous | requirementDiagram |
| `requirement-duplicate-id` | `warn` | The same requirement `id:` value used more than once; requirement IDs should uniquely identify a single requirement | requirementDiagram |
| `requirement-undefined-reference` | `warn` | A relationship endpoint whose requirement or element name is never defined in the diagram | requirementDiagram |
| `journey-empty-section` | `warn` | A `section` with no tasks; renders as an empty section header | journey |
| `journey-score-out-of-range` | `warn` | A task happiness score outside Mermaid's documented 1-5 scale | journey |
| `journey-task-without-actor` | `warn` | A journey task with no actor; renders without an owner lane and is usually incomplete | journey |
| `journey-no-tasks` | `warn` | A `journey` with no tasks; parses but renders an empty diagram | journey |
| `mindmap-duplicate-sibling` | `warn` | Two child nodes under the same parent with identical text; renders two identical branches, usually a copy-paste mistake | mindmap |
| `mindmap-no-nodes` | `warn` | A `mindmap` with only the keyword and no nodes; parses but renders an empty diagram | mindmap |
| `mindmap-deep-nesting` | `off` | A node nested beyond five levels deep. Off by default because deep nesting is a matter of taste | mindmap |
| `timeline-empty-section` | `warn` | A `section` with no time-period entries; renders as an empty section header | timeline |
| `timeline-empty-event` | `warn` | A time period with a blank event field; renders an empty event bubble | timeline |
| `timeline-no-entries` | `warn` | A `timeline` with no sections and no time periods; parses but renders an empty diagram | timeline |
| `gitgraph-duplicate-commit-id` | `warn` | The same explicit `id:` on more than one commit; makes `merge`/`cherry-pick` references ambiguous | gitGraph |
| `gitgraph-duplicate-tag` | `warn` | The same `tag:` used more than once; two commits render with the same tag | gitGraph |
| `gitgraph-no-commits` | `warn` | A `gitGraph` with no commits; parses but renders an empty diagram | gitGraph |
| `quadrant-duplicate-point` | `warn` | Two data points with the same label; renders overlapping markers, usually a copy-paste mistake | quadrantChart |
| `quadrant-no-points` | `warn` | A quadrantChart with axis or quadrant labels but no data points; parses but renders an empty plot | quadrantChart |
| `quadrant-missing-x-axis` | `warn` | A quadrantChart with data points but no `x-axis` label; default axis text hides chart intent | quadrantChart |
| `quadrant-missing-y-axis` | `warn` | A quadrantChart with data points but no `y-axis` label; default axis text hides chart intent | quadrantChart |
| `quadrant-duplicate-quadrant` | `warn` | The same quadrant region (`quadrant-1`-`quadrant-4`) labeled more than once; Mermaid keeps only the last | quadrantChart |
| `c4-duplicate-id` | `warn` | A C4 element or boundary id declared more than once; duplicate ids make relationships and styles ambiguous | C4Context |
| `c4-undefined-relationship-endpoint` | `warn` | A C4 relationship whose source or target id is not declared | C4Context |
| `c4-undefined-element-style` | `warn` | An `UpdateElementStyle` override that references an undeclared C4 element or boundary id | C4Context |
| `c4-undefined-relationship-style-endpoint` | `warn` | An `UpdateRelStyle` override whose source or target id is not declared | C4Context |
| `wardley-undefined-component` | `warn` | A `wardley-beta` link endpoint or `evolve` target naming a component that was never declared; Mermaid drops it silently | wardley-beta |
| `wardley-orphan-component` | `off` | A `wardley-beta` component that no link, `evolve`, or pipeline references; renders as an isolated dot | wardley-beta |
| `wardley-no-components` | `warn` | A `wardley-beta` with no `component` or `anchor` rows; parses but renders an empty map | wardley-beta |
| `wardley-mixed-coordinate-scale` | `warn` | A `wardley-beta` mixing 0-1 decimal and 0-100 percentage coordinates; Mermaid reads each value independently, so one of them is misplaced | wardley-beta |
| `wardley-duplicate-component` | `warn` | A `wardley-beta` component or anchor name declared more than once; Mermaid merges them into one node and the last coordinates win | wardley-beta |
| `eventmodeling-undefined-frame` | `error` | An `eventmodeling` `->>` naming a frame id that no frame declares; Mermaid drops the relation silently and the arrow never renders | eventmodeling |
| `eventmodeling-invalid-flow` | `warn` | An `eventmodeling` frame sourced from a type Mermaid's own validator forbids; the validator ships but never runs, so nothing else reports it | eventmodeling |
| `kanban-duplicate-column` | `warn` | A `kanban` column whose id is already taken; against another column Mermaid also hands every card under either one to both, so cards render many times over and in the wrong column | kanban |
| `kanban-duplicate-task-id` | `warn` | A `kanban` card whose id is already taken by another card or a column; both render, but the document ends up with two elements carrying one DOM id | kanban |
| `kanban-empty-column` | `warn` | A `kanban` column with no cards; renders as a header over empty space | kanban |
| `kanban-no-columns` | `warn` | A `kanban` with no columns at all; parses but renders an empty diagram | kanban |
| `venn-duplicate-set` | `warn` | A `venn-beta` set declared twice; Mermaid adds a second circle coincident with the first rather than replacing it, and both draw the last label, so an earlier one never renders | venn-beta |
| `venn-non-positive-size` | `warn` | A `venn-beta` set or union with an explicit size of zero or less; a zero-sized set erases itself and every intersection over it, and a negative one distorts the layout, or throws out of it entirely for a `union` | venn-beta |
| `venn-single-set` | `warn` | A `venn-beta` diagram declaring one distinct set; it renders as a single circle, with nothing to intersect | venn-beta |
| `venn-self-union` | `warn` | A `venn-beta` `union` naming the same set twice; the list is never deduplicated, so the set is intersected with itself and draws a spurious extra region | venn-beta |
| `venn-no-sets` | `error` | A `venn-beta` diagram declaring no `set`; unlike the other no-data rules it does not render an empty frame — the renderer throws | venn-beta |
| `venn-duplicate-union` | `warn` | A `venn-beta` intersection declared twice; each list is sorted but never deduplicated, so `union B, A` collides with `union A, B` and a second region is drawn over the first | venn-beta |
| `treeview-no-nodes` | `warn` | A `treeView-beta` with no nodes; unlike the other indented types an empty body parses clean, and renders as an empty tree | treeView-beta |
| `treeview-duplicate-sibling` | `warn` | Two `treeView-beta` nodes with the same label under one parent; compared after the trailing `/` and any annotations come off, so `a/` repeats `a`. Both render, so the tree draws a distinction it does not have | treeView-beta |
| `ishikawa-no-causes` | `warn` | An `ishikawa-beta` problem with no categories under it; renders as the problem head above a zero-length spine | ishikawa-beta |
| `ishikawa-empty-category` | `warn` | An `ishikawa-beta` category with no causes; its bone draws at a fifth of full length with nothing attached | ishikawa-beta |
| `ishikawa-deep-nesting` | `off` | An `ishikawa-beta` node nested beyond five levels deep. Off by default because deep nesting is a matter of taste | ishikawa-beta |
| `ishikawa-duplicate-sibling` | `warn` | Two `ishikawa-beta` nodes with identical text under one parent; the same cause renders twice | ishikawa-beta |
| `frontmatter-must-be-first` | `error` | A `%%` comment or blank line before the YAML frontmatter; the diagram fails to render, and not every Mermaid parser rejects it | all |
| `suppression-unknown-rule` | `warn` | A suppression directive naming a rule id that does not exist; the directive silently suppresses nothing | all |
| `suppression-unused` | `warn` | A well-formed suppression directive that suppressed no finding; usually a stale directive left behind after a fix | all |
| `suppression-malformed` | `warn` | A suppression directive with no reason, no rule ids, an `enable` closing nothing, or `mermaid` named at line scope | all |
| `click-target-not-found` | `off` | A `click` statement whose target is a local relative file path that does not exist relative to the containing file | flowchart / graph / gantt |
| `railroad-duplicate-rule` | `warn` | A railroad grammar rule defined more than once; each definition renders as its own diagram instead of merging | railroad-* |
| `require-acc-title` | `off` | A diagram with no `accTitle`; screen readers announce it with no name. A visible `title` does not count | all but mindmap / timeline / kanban / block-beta / sankey-beta / eventmodeling / venn-beta / ishikawa-beta |
| `low-contrast-style` | `warn` | A `classDef` or `style` setting both `fill` and `color` with a contrast below 4.5:1 (WCAG AA); the label is hard to read | flowchart / graph / classDiagram / stateDiagram / erDiagram / requirementDiagram / block-beta / treemap-beta / swimlane-beta / usecase-beta / agentflow |

## Accessibility rules

Two rules check accessibility from the diagram source alone. Checks that need
the rendered diagram, such as color being the only way meaning is shown, are
tracked in [#183](https://github.com/jasonworden/mermaid-lint/issues/183).

**`require-acc-title`** is off by default; turn it on to require every diagram
to carry a screen-reader name:

```mermaid
flowchart LR
    accTitle: Checkout flow
    accDescr: A customer adds items to the cart, then pays.
    Cart --> Pay
```

mermaid writes `accTitle` into the SVG as its `<title>`. A visible `title`
statement or frontmatter `title:` does not produce one, so it does not satisfy
the rule. The rule only asks for `accTitle`; `accDescr` is recommended in the
message but not required. It skips the types where `accTitle` cannot work:
mindmap, block-beta, sankey-beta, eventmodeling and venn-beta reject it;
timeline, kanban and ishikawa-beta accept the line but render no title; and C4
diagrams other than `C4Context` render none either.

**`low-contrast-style`** computes the WCAG 2 contrast ratio between the `fill`
and `color` of a `classDef` or `style` statement, and warns below 4.5:1, the
AA minimum for normal-size text:

```text
classDef warn fill:#ffeb3b,color:#ffffff   %% 1.22:1 — flagged
classDef warn fill:#ffeb3b,color:#000000   %% 17.2:1 — fine
```

It reads hex colors, `rgb()`/`rgba()` and the CSS named colors. It stays quiet
when it cannot judge the pair: a statement that sets only one of `fill` and
`color` (the other comes from the theme), a translucent color (it blends with
whatever is behind it), or a value it cannot parse, such as `hsl()`. It is
reported once, on the statement, however many nodes use the class.

## Example Output

```text
docs/api.md:7:1: error: duplicate-ids: node "A" declared with label "Start" (line 3) and "Begin" (line 7)
docs/api.md:2:1: warning: prefer-flowchart: use `flowchart` instead of `graph`: ...
```

A line number quoted inside a message is a line in the **file**, the same
coordinate as the `path:line:col` prefix — so a rule that points at a second
declaration and cites the first gives you two numbers you can jump to directly,
whether the diagram is a standalone `.mmd` or fenced partway down a Markdown
document.

## Suppressions

Suppress a rule for the next line, a range, a diagram, or a whole file. Every
directive requires a reason after `:`.

```mermaid
flowchart LR
    A[Start] --> B[End]
    %% mermaid-lint-disable-next-line duplicate-ids: ids collide upstream
    A[Also Start] --> C[End]
```

| Directive | Scope |
|---|---|
| `%% mermaid-lint-disable-next-line <rules>: <reason>` | the next line |
| `%% mermaid-lint-disable <rules>: <reason>` … `%% mermaid-lint-enable <rules>` | from the directive to the matching `enable`, or end of diagram |
| `%% mermaid-lint-disable-diagram <rules>: <reason>` | the whole diagram |
| `<!-- mermaid-lint-disable-file <rules>: <reason> -->` | every diagram in the Markdown file |

`<rules>` is a space- or comma-separated list of rule ids, or `all`.

To keep [`mermaid-lint fmt`](cli.md#turning-formatting-off-for-one-diagram)
from laying out one diagram, put `%% mermaid-lint-fmt: off` on a line of its
own anywhere in it. It turns off formatting, not linting, for the whole
diagram.

**Directives must sit below any YAML frontmatter.** Mermaid only recognizes
frontmatter at the very start of a diagram, so a comment above it breaks
rendering:

```
---
title: My Diagram
---
%% mermaid-lint-disable-next-line duplicate-ids: ids collide upstream
flowchart LR
  A[Start] --> B[End]
```

mermaid-lint reports this placement mistake either way, but how depends on the
diagram type. For most types — flowcharts, sequence, class, state and ER
diagrams among them — mermaid's own parser rejects the misplaced block, so it
is a syntax error. A few types (`pie`, `gitGraph`, `packet-beta`,
`architecture-beta`, `radar-beta`, `eventmodeling`, `wardley-beta`) still parse
and then fail to render; there the `frontmatter-must-be-first` rule is what
catches it. Neither can be suppressed with a `%%` directive above the
frontmatter — that comment is itself the thing that breaks rendering. Use a
file-scope `<!-- mermaid-lint-disable-file frontmatter-must-be-first: reason -->`
(or `mermaid`, for the syntax error), which sits outside the diagram body.

`all` covers semantic rules only, and never the three suppression meta-rules
below — `suppression-unknown-rule`, `suppression-unused`, and
`suppression-malformed` stay on even under `-disable-diagram all`; name one
explicitly to quiet it. Suppressing a syntax error requires naming `mermaid`
explicitly too, and only at diagram or file scope:
`%% mermaid-lint-disable-diagram mermaid: uses syntax our pinned parser predates`.

**Structural errors are never suppressible.** An unclosed ` ```mermaid ` fence
or an empty block is a defect in the Markdown, not the diagram — and an
unclosed fence has no parseable body for a `%%` directive to live in, so
`-disable-file mermaid` would be the only lever and would hide broken Markdown
indefinitely. `mermaid` suppression applies to diagrams the parser rejected,
not to fences that never closed.

Malformed and unknown directives are themselves reported, and so is a directive
that suppressed nothing — see `suppression-malformed`,
`suppression-unknown-rule`, and `suppression-unused` in
the [rule reference](#rule-reference). A body-scope directive
(`-disable-next-line`/`-disable`/`-disable-diagram`) is judged against its own
diagram; a file-scope (`<!-- -->`) one against the whole document, and is
reported once, at the comment's own line, only if no diagram in the file used
it.

File-scope directive diagnostics need a whole-document view, so today only the
[VS Code extension](../packages/vscode/README.md) surfaces them. The CLI, remark,
textlint, and the test-runner adapters validate one diagram at a time and
report body-scope directives only — they still *honor* a file directive, they
just never tell you one is broken or stale.

> **markdownlint caveat.** markdownlint blanks out the contents of HTML
> comments before handing a document to custom rules, so the markdownlint
> integration cannot see `<!-- -->` directives at all — a file-scope
> suppression neither applies nor gets reported there. Use a `%%` body-scope
> directive instead when linting through markdownlint.

Disable everything for a run with `--no-semantic`.
