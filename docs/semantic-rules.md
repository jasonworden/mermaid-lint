# Semantic Rules

In addition to syntax errors, mermaid-lint runs semantic rules over diagrams
that `mermaid.parse()` accepts but that may be legacy, ambiguous, or render
incorrectly.

Each rule has a severity:

- `off` disables the rule.
- `warn` reports the rule without failing the run unless `--strict` is enabled.
- `error` fails the run outright.

Tune rules through the `rules` config key. Most rules default to `warn`. A
few default to `error`, because none leaves a judgment call to the reader:
`duplicate-ids`, for one, where Mermaid renders the wrong result. The
[Rule Reference](#rule-reference) marks each default that is not `warn`.

mermaid-lint validates with mermaid 13, and every rule reports what mermaid 13
accepts and draws wrong. Where mermaid 13 rejects a defect, or warns about it
itself, no rule repeats it: the syntax error or
[mermaid's own warning](#mermaids-own-warnings) is the report. The rules that
did repeat one were removed, and are listed under
[Removed rules](#removed-rules). `venn-non-positive-size` and
`sankey-non-positive-value` report a zero alone, since mermaid warns about
every other value they once reported.

A diagram with a syntax error still gets its other findings, except those that
say something is missing, such as `pie-no-data` or `gantt-empty-section`. The
line mermaid rejected may be the very row the rule looked for, so they wait
until the diagram parses.

A flowchart or state diagram can embed whole diagrams of any
type (`mermaid <id> { ... }`). Each embedded diagram is checked with its own
type's rules, and its findings are reported at their lines in the file; the
host's rules read the block as the node `<id>` it is drawn as. A folded
block (`<id>@{ view: collapsed }`) is not checked, since mermaid draws it as
its node alone and never parses it. As in mermaid, `%%` comment lines do not
count when finding a block's closing `}`, and a block nests at most four
deep. An opener written after a `;` on a line is recognized in a flowchart
(and `graph` and `swimlane-beta`), as mermaid reads it there; a state
diagram rejects one.

## Names in any language

The rules read ids and names in any script. `可见的世界A`, `ノード`, `노드`,
`узел`, `café` and `αβγ` are each one id in a flowchart, a state diagram, a
sequence diagram, a class diagram, an ER diagram, C4, a block diagram, a gantt
chart and a mindmap, as mermaid reads them. So `世界A` and `A` are two nodes
and are never reported as one declared twice, and a name that does repeat is
reported whatever it is written in.

- A blank between ids is any white space mermaid takes as one, an ideographic
  space (U+3000) and a no-break space included.
- Where mermaid itself takes only ASCII ids (an architecture service, a
  `gitGraph` branch, a radar axis, a venn set), a name in another script is a
  syntax error from mermaid, and no rule reads it.
- Text is not an id. A link's inline text (`A -- 返回(成功) --> B`), a quoted
  label and an `accTitle` are read as text, brackets included.
- `--fix` adds a sequence message's missing colon in any script
  (`甲->>乙 你好`), and puts it in place of a fullwidth colon
  (`甲->>乙：你好`).

## Rule Reference

Every rule has its own page on the docs site: what it flags, a diagram it
reports with the output `mermaid-lint` prints for it, and the same diagram
fixed. The rules are listed here by the diagram type they check, and each name
links to its page. `mermaid-lint explain <rule-id>` prints the same summary
and examples in a terminal.

A rule is `warn` by default unless marked `error` or `off`.

Each diagram type links to a page of its rules, with their defaults and the
rules from other groups that check it too. The groups are `RULE_GROUPS` in
`packages/core/src/rules.ts`, and `packages/core/test/rule-docs.test.ts` fails
when this table and it differ. A group named as a type in
[Diagram types](diagram-types.md) has the same name there.

| Diagram type | Rules |
|---|---|
| [General](https://mermaidlint.com/rules/general/) | [`prefer-flowchart`](https://mermaidlint.com/rules/prefer-flowchart/), [`require-direction`](https://mermaidlint.com/rules/require-direction/), [`no-experimental`](https://mermaidlint.com/rules/no-experimental/), [`click-target-not-found`](https://mermaidlint.com/rules/click-target-not-found/) (`off`), [`direction-text-drops-line`](https://mermaidlint.com/rules/direction-text-drops-line/) (`error`), [`trailing-comment-drawn`](https://mermaidlint.com/rules/trailing-comment-drawn/), [`keyword-case-ignored`](https://mermaidlint.com/rules/keyword-case-ignored/), [`undefined-target`](https://mermaidlint.com/rules/undefined-target/), [`setting-replaced`](https://mermaidlint.com/rules/setting-replaced/), [`blank-text-takes-line`](https://mermaidlint.com/rules/blank-text-takes-line/) (`error`), [`repeated-option`](https://mermaidlint.com/rules/repeated-option/), [`style-replaced`](https://mermaidlint.com/rules/style-replaced/), [`redeclaration-ignored`](https://mermaidlint.com/rules/redeclaration-ignored/) |
| [Flowchart](https://mermaidlint.com/rules/flowchart/) | [`duplicate-ids`](https://mermaidlint.com/rules/duplicate-ids/) (`error`), [`no-duplicate-edges`](https://mermaidlint.com/rules/no-duplicate-edges/), [`no-self-loop`](https://mermaidlint.com/rules/no-self-loop/), [`no-empty-labels`](https://mermaidlint.com/rules/no-empty-labels/), [`no-orphan-nodes`](https://mermaidlint.com/rules/no-orphan-nodes/) (`off`), [`no-duplicate-node-declarations`](https://mermaidlint.com/rules/no-duplicate-node-declarations/), [`agentflow-node-shares-flow-id`](https://mermaidlint.com/rules/agentflow-node-shares-flow-id/) (`error`), [`node-in-two-containers`](https://mermaidlint.com/rules/node-in-two-containers/), [`direction-ignored`](https://mermaidlint.com/rules/direction-ignored/) |
| [Sequence diagram](https://mermaidlint.com/rules/sequence/) | [`no-activate-without-deactivate`](https://mermaidlint.com/rules/no-activate-without-deactivate/), [`prefer-explicit-participants`](https://mermaidlint.com/rules/prefer-explicit-participants/) (`off`), [`sequence-duplicate-participant`](https://mermaidlint.com/rules/sequence-duplicate-participant/), [`sequence-link-label-cut`](https://mermaidlint.com/rules/sequence-link-label-cut/) |
| [Class diagram](https://mermaidlint.com/rules/class/) | [`class-duplicate-class`](https://mermaidlint.com/rules/class-duplicate-class/), [`no-duplicate-methods`](https://mermaidlint.com/rules/no-duplicate-methods/), [`class-bare-name`](https://mermaidlint.com/rules/class-bare-name/) |
| [State diagram](https://mermaidlint.com/rules/state/) | [`state-duplicate-state`](https://mermaidlint.com/rules/state-duplicate-state/), [`state-duplicate-transition`](https://mermaidlint.com/rules/state-duplicate-transition/), [`state-empty-composite`](https://mermaidlint.com/rules/state-empty-composite/), [`state-self-transition`](https://mermaidlint.com/rules/state-self-transition/) (`off`), [`state-truncated-text`](https://mermaidlint.com/rules/state-truncated-text/) (`error`), [`state-semicolon`](https://mermaidlint.com/rules/state-semicolon/) (`error`) |
| [Entity relationship diagram](https://mermaidlint.com/rules/er/) | [`er-duplicate-attribute`](https://mermaidlint.com/rules/er-duplicate-attribute/), [`er-duplicate-entity`](https://mermaidlint.com/rules/er-duplicate-entity/), [`er-standalone-entity`](https://mermaidlint.com/rules/er-standalone-entity/) (`off`) |
| [Gantt chart](https://mermaidlint.com/rules/gantt/) | [`gantt-duplicate-task-id`](https://mermaidlint.com/rules/gantt-duplicate-task-id/), [`gantt-undefined-dependency`](https://mermaidlint.com/rules/gantt-undefined-dependency/), [`gantt-empty-section`](https://mermaidlint.com/rules/gantt-empty-section/), [`gantt-ignored-exclude`](https://mermaidlint.com/rules/gantt-ignored-exclude/), [`gantt-date-format-replaced`](https://mermaidlint.com/rules/gantt-date-format-replaced/) |
| [Pie chart](https://mermaidlint.com/rules/pie/) | [`pie-duplicate-label`](https://mermaidlint.com/rules/pie-duplicate-label/), [`pie-zero-value`](https://mermaidlint.com/rules/pie-zero-value/), [`pie-no-data`](https://mermaidlint.com/rules/pie-no-data/) |
| [User journey](https://mermaidlint.com/rules/journey/) | [`journey-empty-section`](https://mermaidlint.com/rules/journey-empty-section/), [`journey-score-out-of-range`](https://mermaidlint.com/rules/journey-score-out-of-range/), [`journey-task-without-actor`](https://mermaidlint.com/rules/journey-task-without-actor/), [`journey-no-tasks`](https://mermaidlint.com/rules/journey-no-tasks/), [`journey-extra-text`](https://mermaidlint.com/rules/journey-extra-text/) |
| [Mindmap](https://mermaidlint.com/rules/mindmap/) | [`mindmap-duplicate-sibling`](https://mermaidlint.com/rules/mindmap-duplicate-sibling/), [`mindmap-no-nodes`](https://mermaidlint.com/rules/mindmap-no-nodes/), [`mindmap-deep-nesting`](https://mermaidlint.com/rules/mindmap-deep-nesting/) (`off`) |
| [Timeline](https://mermaidlint.com/rules/timeline/) | [`timeline-empty-section`](https://mermaidlint.com/rules/timeline-empty-section/), [`timeline-empty-event`](https://mermaidlint.com/rules/timeline-empty-event/), [`timeline-no-entries`](https://mermaidlint.com/rules/timeline-no-entries/) |
| [Git graph](https://mermaidlint.com/rules/gitgraph/) | [`gitgraph-duplicate-commit-id`](https://mermaidlint.com/rules/gitgraph-duplicate-commit-id/), [`gitgraph-duplicate-tag`](https://mermaidlint.com/rules/gitgraph-duplicate-tag/), [`gitgraph-no-commits`](https://mermaidlint.com/rules/gitgraph-no-commits/) |
| [Quadrant chart](https://mermaidlint.com/rules/quadrant/) | [`quadrant-duplicate-point`](https://mermaidlint.com/rules/quadrant-duplicate-point/), [`quadrant-no-points`](https://mermaidlint.com/rules/quadrant-no-points/), [`quadrant-missing-x-axis`](https://mermaidlint.com/rules/quadrant-missing-x-axis/), [`quadrant-missing-y-axis`](https://mermaidlint.com/rules/quadrant-missing-y-axis/), [`quadrant-duplicate-quadrant`](https://mermaidlint.com/rules/quadrant-duplicate-quadrant/) |
| [Requirement diagram](https://mermaidlint.com/rules/requirement/) | [`requirement-duplicate-name`](https://mermaidlint.com/rules/requirement-duplicate-name/), [`requirement-duplicate-id`](https://mermaidlint.com/rules/requirement-duplicate-id/) |
| [C4 diagram](https://mermaidlint.com/rules/c4/) | [`c4-duplicate-id`](https://mermaidlint.com/rules/c4-duplicate-id/), [`c4-undefined-element-style`](https://mermaidlint.com/rules/c4-undefined-element-style/), [`c4-undefined-relationship-style-endpoint`](https://mermaidlint.com/rules/c4-undefined-relationship-style-endpoint/) |
| [Sankey diagram](https://mermaidlint.com/rules/sankey/) | [`sankey-non-positive-value`](https://mermaidlint.com/rules/sankey-non-positive-value/), [`sankey-duplicate-link`](https://mermaidlint.com/rules/sankey-duplicate-link/), [`sankey-empty-node`](https://mermaidlint.com/rules/sankey-empty-node/) |
| [XY chart](https://mermaidlint.com/rules/xychart/) | [`xychart-missing-x-axis`](https://mermaidlint.com/rules/xychart-missing-x-axis/), [`xychart-missing-y-axis`](https://mermaidlint.com/rules/xychart-missing-y-axis/), [`xychart-series-length-mismatch`](https://mermaidlint.com/rules/xychart-series-length-mismatch/) |
| [Block diagram](https://mermaidlint.com/rules/block/) | [`block-no-blocks`](https://mermaidlint.com/rules/block-no-blocks/), [`block-labelled-edge-start`](https://mermaidlint.com/rules/block-labelled-edge-start/), [`block-duplicate-block`](https://mermaidlint.com/rules/block-duplicate-block/), [`block-stray-node`](https://mermaidlint.com/rules/block-stray-node/) |
| [Packet diagram](https://mermaidlint.com/rules/packet/) | [`packet-no-fields`](https://mermaidlint.com/rules/packet-no-fields/), [`packet-empty-labels`](https://mermaidlint.com/rules/packet-empty-labels/) |
| [Architecture diagram](https://mermaidlint.com/rules/architecture/) | [`architecture-no-elements`](https://mermaidlint.com/rules/architecture-no-elements/), [`architecture-no-edges`](https://mermaidlint.com/rules/architecture-no-edges/), [`architecture-duplicate-edge`](https://mermaidlint.com/rules/architecture-duplicate-edge/) |
| [Kanban board](https://mermaidlint.com/rules/kanban/) | [`kanban-duplicate-column`](https://mermaidlint.com/rules/kanban-duplicate-column/), [`kanban-duplicate-task-id`](https://mermaidlint.com/rules/kanban-duplicate-task-id/), [`kanban-empty-column`](https://mermaidlint.com/rules/kanban-empty-column/), [`kanban-no-columns`](https://mermaidlint.com/rules/kanban-no-columns/) |
| [Radar chart](https://mermaidlint.com/rules/radar/) | [`radar-no-curves`](https://mermaidlint.com/rules/radar-no-curves/), [`radar-curve-length-mismatch`](https://mermaidlint.com/rules/radar-curve-length-mismatch/), [`radar-duplicate-axis`](https://mermaidlint.com/rules/radar-duplicate-axis/), [`radar-min-above-max`](https://mermaidlint.com/rules/radar-min-above-max/) |
| [Treemap](https://mermaidlint.com/rules/treemap/) | [`treemap-zero-value`](https://mermaidlint.com/rules/treemap-zero-value/), [`treemap-no-leaves`](https://mermaidlint.com/rules/treemap-no-leaves/), [`treemap-duplicate-sibling`](https://mermaidlint.com/rules/treemap-duplicate-sibling/), [`treemap-branch-with-value`](https://mermaidlint.com/rules/treemap-branch-with-value/) |
| [Tree view](https://mermaidlint.com/rules/treeview/) | [`treeview-no-nodes`](https://mermaidlint.com/rules/treeview-no-nodes/), [`treeview-duplicate-sibling`](https://mermaidlint.com/rules/treeview-duplicate-sibling/) |
| [Venn diagram](https://mermaidlint.com/rules/venn/) | [`venn-non-positive-size`](https://mermaidlint.com/rules/venn-non-positive-size/), [`venn-single-set`](https://mermaidlint.com/rules/venn-single-set/), [`venn-self-union`](https://mermaidlint.com/rules/venn-self-union/) |
| [Ishikawa diagram](https://mermaidlint.com/rules/ishikawa/) | [`ishikawa-no-causes`](https://mermaidlint.com/rules/ishikawa-no-causes/), [`ishikawa-empty-category`](https://mermaidlint.com/rules/ishikawa-empty-category/), [`ishikawa-deep-nesting`](https://mermaidlint.com/rules/ishikawa-deep-nesting/) (`off`), [`ishikawa-duplicate-sibling`](https://mermaidlint.com/rules/ishikawa-duplicate-sibling/) |
| [Wardley map](https://mermaidlint.com/rules/wardley/) | [`wardley-orphan-component`](https://mermaidlint.com/rules/wardley-orphan-component/) (`off`), [`wardley-no-components`](https://mermaidlint.com/rules/wardley-no-components/), [`wardley-mixed-coordinate-scale`](https://mermaidlint.com/rules/wardley-mixed-coordinate-scale/), [`wardley-duplicate-component`](https://mermaidlint.com/rules/wardley-duplicate-component/) |
| [Event modeling](https://mermaidlint.com/rules/eventmodeling/) | [`eventmodeling-invalid-flow`](https://mermaidlint.com/rules/eventmodeling-invalid-flow/) |
| [ZenUML](https://mermaidlint.com/rules/zenuml/) | [`zenuml-late-alias`](https://mermaidlint.com/rules/zenuml-late-alias/), [`zenuml-empty-group`](https://mermaidlint.com/rules/zenuml-empty-group/), [`zenuml-redeclared-participant`](https://mermaidlint.com/rules/zenuml-redeclared-participant/), [`zenuml-participant-in-two-groups`](https://mermaidlint.com/rules/zenuml-participant-in-two-groups/) |
| [YAML](https://mermaidlint.com/rules/yaml/) | [`yaml-folded-line-break`](https://mermaidlint.com/rules/yaml-folded-line-break/) |
| [Embedded diagrams](https://mermaidlint.com/rules/embedded/) | [`embedded-config-ignored`](https://mermaidlint.com/rules/embedded-config-ignored/) |
| [Accessibility](https://mermaidlint.com/rules/accessibility/) | [`require-acc-title`](https://mermaidlint.com/rules/require-acc-title/) (`off`), [`low-contrast-style`](https://mermaidlint.com/rules/low-contrast-style/), [`unclosed-acc-descr`](https://mermaidlint.com/rules/unclosed-acc-descr/) (`error`) |
| [Mermaid's own warnings](https://mermaidlint.com/rules/mermaid/) | [`mermaid-warnings`](https://mermaidlint.com/rules/mermaid-warnings/) |
| [Suppression directives](https://mermaidlint.com/rules/suppressions/) | [`suppression-unknown-rule`](https://mermaidlint.com/rules/suppression-unknown-rule/), [`suppression-unused`](https://mermaidlint.com/rules/suppression-unused/), [`suppression-malformed`](https://mermaidlint.com/rules/suppression-malformed/) |

## Removed rules

A rule is removed when mermaid itself reports its defect, or stops treating it
as one. Its id stays known: a config that still names it loads, with a
warning, and a suppression directive that names it keeps suppressing the
other rules it names, with the removed id reported by
`suppression-unknown-rule`. `mermaid-lint explain <id>` says when the rule
was removed and why. Delete the id wherever it is still written; to change
how the defect is reported now, name what reports it now.

| Rule | Removed in | Why | What reports it now |
| --- | --- | --- | --- |
| `xychart-no-series` | 0.84.0 | Mermaid rejects a chart with no series itself. | The syntax error |
| `sankey-self-loop` | 0.84.0 | Mermaid rejects a link from a node to itself. | The syntax error |
| `requirement-undefined-reference` | 0.84.0 | Mermaid warns about a relation that names an undefined node itself. | `mermaid/REQUIREMENT_UNKNOWN_NODE` |
| `quadrant-color-without-hash` | 0.84.0 | Mermaid reads a hex color written without `#`. | Nothing: it is no defect |
| `c4-undefined-relationship-endpoint` | 0.84.0 | Mermaid rejects a relationship that names an undeclared element. | The syntax error |
| `wardley-undefined-component` | 0.84.0 | Mermaid warns about a link or `evolve` that names an undeclared component itself. | `mermaid-warnings` |
| `eventmodeling-undefined-frame` | 0.84.0 | Mermaid warns about a source frame that no frame declares itself. | `mermaid/EVENTMODELING_UNKNOWN_SOURCE` |
| `venn-duplicate-set` | 0.84.0 | Mermaid warns about a set declared twice itself. | `mermaid/VENN_DUPLICATE` |
| `venn-no-sets` | 0.84.0 | Mermaid warns about a diagram with no sets itself. | `mermaid/VENN_EMPTY` |
| `venn-duplicate-union` | 0.84.0 | Mermaid warns about an overlap declared twice itself. | `mermaid/VENN_DUPLICATE` |
| `frontmatter-must-be-first` | 0.84.0 | Mermaid reads frontmatter that only comments or blank lines precede. | Nothing: it is no defect |
| `railroad-duplicate-rule` | 0.84.0 | Mermaid warns about a rule defined twice itself. | `mermaid/RAILROAD_DUPLICATE_RULE` |

`mermaid-warnings` is the rule for every warning mermaid returns; a
`mermaid/<CODE>` id is one of them, and both go in `rules` and in directives.
`wardley-undefined-component` is replaced by three codes
(`mermaid/WARDLEY_LINK_DROPPED`, `mermaid/WARDLEY_UNKNOWN_TARGET` and
`mermaid/WARDLEY_EVOLVE_PIPELINE_COMPONENT`). Two of the codes are errors by
default, as the rules they replace were: `mermaid/EVENTMODELING_UNKNOWN_SOURCE`
and `mermaid/VENN_EMPTY`.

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
mindmap, block-beta, sankey-beta, eventmodeling and venn-beta reject it, and
ishikawa-beta reads the line as text.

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

## Mermaid's own warnings

mermaid 13 returns warnings for a diagram it parses: a `style` naming a node
that does not exist, a commit id used twice. **`mermaid-warnings`** reports
each one that carries a position, once per defect, under the id `mermaid/`
and mermaid's code, with mermaid's message:

```text
docs/flow.mmd:3:9: warning: mermaid/STYLE_UNKNOWN_NODE: Style applied to unknown node "pay". This may indicate a typo. The node will be created automatically.
```

`mermaid-warnings` is the switch for every code: `rules`, `strict` and
suppression directives apply to it. A code's own id sets that code apart, in
`rules` (`"mermaid/STYLE_UNKNOWN_NODE": "off"`, which wins over
`mermaid-warnings` either way) and in a directive
(`%% mermaid-lint-disable-next-line mermaid/STYLE_UNKNOWN_NODE: reason`).
Where one of mermaid-lint's own rules reports the same defect
(`GIT_DUPLICATE_ID` and `gitgraph-duplicate-commit-id`, say) on the same line,
the warning is left out, so the defect is reported once; the map is
`MERMAID_WARNING_OVERLAPS` in `packages/core/src/mermaid-backend.ts`. Where that
rule is off, did not report the line, or a directive suppressed its finding
there, the warning is reported. That holds for every adapter: in
markdownlint and the ESLint plugin the specific rule counts as off when it is
not registered (markdownlint) or is off (ESLint). Their rules are a fixed
list, so their `mermaid-warnings` rule
reports every code, the code leading the message. The other places mermaid
lists with a warning, such as where a repeated name was first declared, come
with the finding as related locations (a `note` line in the text output). See
[Warnings](mermaid-version.md#warnings) for which warnings are left out.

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

`<rules>` is a space- or comma-separated list of rule ids, or `all`. A
mermaid 13 warning code (`mermaid/STYLE_UNKNOWN_NODE`) is an id too: it
suppresses that code, and `mermaid-warnings` suppresses every code.

To keep [`mermaid-lint fmt`](cli.md#turning-formatting-off-for-one-diagram)
from laying out one diagram, put `%% mermaid-lint-fmt: off` on a line of its
own anywhere in it. It turns off formatting, not linting, for the whole
diagram.

**A directive may sit above or below YAML frontmatter.** mermaid reads
frontmatter that only comments and blank lines precede, so a `%%` directive
above the `---` block does not stop the diagram from rendering:

```
%% mermaid-lint-disable-diagram duplicate-ids: ids collide upstream
---
title: My Diagram
---
flowchart LR
  A[Start] --> B[End]
```

`all` covers semantic rules only, and never the three suppression meta-rules
below — `suppression-unknown-rule`, `suppression-unused`, and
`suppression-malformed` stay on even under `-disable-diagram all`; name one
explicitly to quiet it. Suppressing a syntax error requires naming `mermaid`
explicitly too, and only at diagram or file scope:
`%% mermaid-lint-disable-diagram mermaid: uses syntax our pinned parser predates`.

**Structural errors are never suppressible.** An unclosed ` ```mermaid ` fence,
a fence left open above a `mermaid` fence,
or an empty block is a defect in the Markdown, not the diagram — and an
unclosed fence has no parseable body for a `%%` directive to live in, so
`-disable-file mermaid` would be the only lever and would hide broken Markdown
indefinitely. `mermaid` suppression applies to diagrams the parser rejected,
not to fences that never closed.

A directive that names a rule a release removed keeps suppressing the other
rules it names. The removed id is reported by `suppression-unknown-rule`, with
the release that removed it and the reason, so it can be deleted.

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
