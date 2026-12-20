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
`venn-no-sets` (no set is drawn: mermaid 12's renderer throws, and mermaid 13
draws the title alone), and `frontmatter-must-be-first` (mermaid 12 does not
render the diagram at all). All but `duplicate-ids` are `off` by default on
mermaid 13, below.

The rules were written against mermaid 12 and checked again on mermaid 13,
which mermaid-lint bundles. Three run only when a project's mermaid 12 lints:
`c4-undefined-relationship-endpoint`, `sankey-self-loop` and
`xychart-no-series`, because mermaid 13 rejects those diagrams itself.
`frontmatter-must-be-first` runs on both but is `off` by default on mermaid
13, which reads frontmatter below a comment or blank line and draws the
diagram: turn it on with `"frontmatter-must-be-first": "warn"` (or `"error"`)
to keep diagrams portable to a renderer that still runs mermaid 12 or older.
Seven rules are `off` by default on mermaid 13 because mermaid 13 reports the
same defects itself, as warnings mermaid-lint reports as `mermaid/<CODE>`:
`venn-no-sets`, `venn-duplicate-set`, `venn-duplicate-union`,
`wardley-undefined-component`, `eventmodeling-undefined-frame`,
`requirement-undefined-reference` and `railroad-duplicate-rule`. Set one to
`"warn"` to have it report on 13 again; [mermaid 13](mermaid-13.md#rules-mermaid-13-reports-in-their-place)
lists the code that replaces each. `venn-non-positive-size` and
`sankey-non-positive-value` report a zero alone on mermaid 13, which warns
about the rest.
A few others say something different on each, where the two draw the defect
differently; [mermaid 13](mermaid-13.md#semantic-rules) lists them. The
ZenUML rules run on mermaid 13 alone, since mermaid 12 does not bundle
ZenUML, and so does `embedded-config-ignored`, since mermaid 12 has no
embedded diagrams.

On mermaid 13 a flowchart or state diagram can embed whole diagrams of any
type (`mermaid <id> { ... }`). Each embedded diagram is checked with its own
type's rules, and its findings are reported at their lines in the file; the
host's rules read the block as the node `<id>` it is drawn as. A folded
block (`<id>@{ view: collapsed }`) is not checked, since mermaid draws it as
its node alone and never parses it. As in mermaid, `%%` comment lines do not
count when finding a block's closing `}`, and a block nests at most four
deep. An opener written after a `;` on a line is recognized in a flowchart
(and `graph` and `swimlane-beta`), as mermaid reads it there; a state
diagram rejects one.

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
| [General](https://mermaidlint.com/rules/general/) | [`prefer-flowchart`](https://mermaidlint.com/rules/prefer-flowchart/), [`require-direction`](https://mermaidlint.com/rules/require-direction/), [`no-experimental`](https://mermaidlint.com/rules/no-experimental/), [`frontmatter-must-be-first`](https://mermaidlint.com/rules/frontmatter-must-be-first/) (`error`; `off` on mermaid 13), [`click-target-not-found`](https://mermaidlint.com/rules/click-target-not-found/) (`off`), [`direction-text-drops-line`](https://mermaidlint.com/rules/direction-text-drops-line/) (`error`), [`trailing-comment-drawn`](https://mermaidlint.com/rules/trailing-comment-drawn/), [`keyword-case-ignored`](https://mermaidlint.com/rules/keyword-case-ignored/), [`undefined-target`](https://mermaidlint.com/rules/undefined-target/), [`setting-replaced`](https://mermaidlint.com/rules/setting-replaced/) |
| [Flowchart](https://mermaidlint.com/rules/flowchart/) | [`duplicate-ids`](https://mermaidlint.com/rules/duplicate-ids/) (`error`), [`no-duplicate-edges`](https://mermaidlint.com/rules/no-duplicate-edges/), [`no-self-loop`](https://mermaidlint.com/rules/no-self-loop/), [`no-empty-labels`](https://mermaidlint.com/rules/no-empty-labels/), [`no-orphan-nodes`](https://mermaidlint.com/rules/no-orphan-nodes/) (`off`), [`no-duplicate-node-declarations`](https://mermaidlint.com/rules/no-duplicate-node-declarations/), [`agentflow-node-shares-flow-id`](https://mermaidlint.com/rules/agentflow-node-shares-flow-id/) (`error`), [`node-in-two-containers`](https://mermaidlint.com/rules/node-in-two-containers/) |
| [Sequence diagram](https://mermaidlint.com/rules/sequence/) | [`no-activate-without-deactivate`](https://mermaidlint.com/rules/no-activate-without-deactivate/), [`prefer-explicit-participants`](https://mermaidlint.com/rules/prefer-explicit-participants/) (`off`), [`sequence-duplicate-participant`](https://mermaidlint.com/rules/sequence-duplicate-participant/), [`sequence-link-label-cut`](https://mermaidlint.com/rules/sequence-link-label-cut/) |
| [Class diagram](https://mermaidlint.com/rules/class/) | [`class-duplicate-class`](https://mermaidlint.com/rules/class-duplicate-class/), [`no-duplicate-methods`](https://mermaidlint.com/rules/no-duplicate-methods/) |
| [State diagram](https://mermaidlint.com/rules/state/) | [`state-duplicate-state`](https://mermaidlint.com/rules/state-duplicate-state/), [`state-duplicate-transition`](https://mermaidlint.com/rules/state-duplicate-transition/), [`state-empty-composite`](https://mermaidlint.com/rules/state-empty-composite/), [`state-self-transition`](https://mermaidlint.com/rules/state-self-transition/) (`off`), [`state-truncated-text`](https://mermaidlint.com/rules/state-truncated-text/) (`error`) |
| [Entity relationship diagram](https://mermaidlint.com/rules/er/) | [`er-duplicate-attribute`](https://mermaidlint.com/rules/er-duplicate-attribute/), [`er-duplicate-entity`](https://mermaidlint.com/rules/er-duplicate-entity/), [`er-standalone-entity`](https://mermaidlint.com/rules/er-standalone-entity/) (`off`) |
| [Gantt chart](https://mermaidlint.com/rules/gantt/) | [`gantt-duplicate-task-id`](https://mermaidlint.com/rules/gantt-duplicate-task-id/), [`gantt-undefined-dependency`](https://mermaidlint.com/rules/gantt-undefined-dependency/), [`gantt-empty-section`](https://mermaidlint.com/rules/gantt-empty-section/), [`gantt-ignored-exclude`](https://mermaidlint.com/rules/gantt-ignored-exclude/), [`gantt-date-format-replaced`](https://mermaidlint.com/rules/gantt-date-format-replaced/) |
| [Pie chart](https://mermaidlint.com/rules/pie/) | [`pie-duplicate-label`](https://mermaidlint.com/rules/pie-duplicate-label/), [`pie-zero-value`](https://mermaidlint.com/rules/pie-zero-value/), [`pie-no-data`](https://mermaidlint.com/rules/pie-no-data/) |
| [User journey](https://mermaidlint.com/rules/journey/) | [`journey-empty-section`](https://mermaidlint.com/rules/journey-empty-section/), [`journey-score-out-of-range`](https://mermaidlint.com/rules/journey-score-out-of-range/), [`journey-task-without-actor`](https://mermaidlint.com/rules/journey-task-without-actor/), [`journey-no-tasks`](https://mermaidlint.com/rules/journey-no-tasks/) |
| [Mindmap](https://mermaidlint.com/rules/mindmap/) | [`mindmap-duplicate-sibling`](https://mermaidlint.com/rules/mindmap-duplicate-sibling/), [`mindmap-no-nodes`](https://mermaidlint.com/rules/mindmap-no-nodes/), [`mindmap-deep-nesting`](https://mermaidlint.com/rules/mindmap-deep-nesting/) (`off`) |
| [Timeline](https://mermaidlint.com/rules/timeline/) | [`timeline-empty-section`](https://mermaidlint.com/rules/timeline-empty-section/), [`timeline-empty-event`](https://mermaidlint.com/rules/timeline-empty-event/), [`timeline-no-entries`](https://mermaidlint.com/rules/timeline-no-entries/) |
| [Git graph](https://mermaidlint.com/rules/gitgraph/) | [`gitgraph-duplicate-commit-id`](https://mermaidlint.com/rules/gitgraph-duplicate-commit-id/), [`gitgraph-duplicate-tag`](https://mermaidlint.com/rules/gitgraph-duplicate-tag/), [`gitgraph-no-commits`](https://mermaidlint.com/rules/gitgraph-no-commits/) |
| [Quadrant chart](https://mermaidlint.com/rules/quadrant/) | [`quadrant-duplicate-point`](https://mermaidlint.com/rules/quadrant-duplicate-point/), [`quadrant-no-points`](https://mermaidlint.com/rules/quadrant-no-points/), [`quadrant-missing-x-axis`](https://mermaidlint.com/rules/quadrant-missing-x-axis/), [`quadrant-missing-y-axis`](https://mermaidlint.com/rules/quadrant-missing-y-axis/), [`quadrant-duplicate-quadrant`](https://mermaidlint.com/rules/quadrant-duplicate-quadrant/), [`quadrant-color-without-hash`](https://mermaidlint.com/rules/quadrant-color-without-hash/) |
| [Requirement diagram](https://mermaidlint.com/rules/requirement/) | [`requirement-duplicate-name`](https://mermaidlint.com/rules/requirement-duplicate-name/), [`requirement-duplicate-id`](https://mermaidlint.com/rules/requirement-duplicate-id/), [`requirement-undefined-reference`](https://mermaidlint.com/rules/requirement-undefined-reference/) (`off` on mermaid 13) |
| [C4 diagram](https://mermaidlint.com/rules/c4/) | [`c4-duplicate-id`](https://mermaidlint.com/rules/c4-duplicate-id/), [`c4-undefined-relationship-endpoint`](https://mermaidlint.com/rules/c4-undefined-relationship-endpoint/), [`c4-undefined-element-style`](https://mermaidlint.com/rules/c4-undefined-element-style/), [`c4-undefined-relationship-style-endpoint`](https://mermaidlint.com/rules/c4-undefined-relationship-style-endpoint/) |
| [Sankey diagram](https://mermaidlint.com/rules/sankey/) | [`sankey-non-positive-value`](https://mermaidlint.com/rules/sankey-non-positive-value/), [`sankey-duplicate-link`](https://mermaidlint.com/rules/sankey-duplicate-link/), [`sankey-self-loop`](https://mermaidlint.com/rules/sankey-self-loop/) |
| [XY chart](https://mermaidlint.com/rules/xychart/) | [`xychart-missing-x-axis`](https://mermaidlint.com/rules/xychart-missing-x-axis/), [`xychart-missing-y-axis`](https://mermaidlint.com/rules/xychart-missing-y-axis/), [`xychart-no-series`](https://mermaidlint.com/rules/xychart-no-series/), [`xychart-series-length-mismatch`](https://mermaidlint.com/rules/xychart-series-length-mismatch/) |
| [Block diagram](https://mermaidlint.com/rules/block/) | [`block-no-blocks`](https://mermaidlint.com/rules/block-no-blocks/), [`block-labelled-edge-start`](https://mermaidlint.com/rules/block-labelled-edge-start/) |
| [Packet diagram](https://mermaidlint.com/rules/packet/) | [`packet-no-fields`](https://mermaidlint.com/rules/packet-no-fields/), [`packet-empty-labels`](https://mermaidlint.com/rules/packet-empty-labels/) |
| [Architecture diagram](https://mermaidlint.com/rules/architecture/) | [`architecture-no-elements`](https://mermaidlint.com/rules/architecture-no-elements/), [`architecture-no-edges`](https://mermaidlint.com/rules/architecture-no-edges/), [`architecture-duplicate-edge`](https://mermaidlint.com/rules/architecture-duplicate-edge/) |
| [Kanban board](https://mermaidlint.com/rules/kanban/) | [`kanban-duplicate-column`](https://mermaidlint.com/rules/kanban-duplicate-column/), [`kanban-duplicate-task-id`](https://mermaidlint.com/rules/kanban-duplicate-task-id/), [`kanban-empty-column`](https://mermaidlint.com/rules/kanban-empty-column/), [`kanban-no-columns`](https://mermaidlint.com/rules/kanban-no-columns/) |
| [Radar chart](https://mermaidlint.com/rules/radar/) | [`radar-no-curves`](https://mermaidlint.com/rules/radar-no-curves/), [`radar-curve-length-mismatch`](https://mermaidlint.com/rules/radar-curve-length-mismatch/), [`radar-duplicate-axis`](https://mermaidlint.com/rules/radar-duplicate-axis/), [`radar-min-above-max`](https://mermaidlint.com/rules/radar-min-above-max/) |
| [Treemap](https://mermaidlint.com/rules/treemap/) | [`treemap-zero-value`](https://mermaidlint.com/rules/treemap-zero-value/), [`treemap-no-leaves`](https://mermaidlint.com/rules/treemap-no-leaves/), [`treemap-duplicate-sibling`](https://mermaidlint.com/rules/treemap-duplicate-sibling/), [`treemap-branch-with-value`](https://mermaidlint.com/rules/treemap-branch-with-value/) |
| [Tree view](https://mermaidlint.com/rules/treeview/) | [`treeview-no-nodes`](https://mermaidlint.com/rules/treeview-no-nodes/), [`treeview-duplicate-sibling`](https://mermaidlint.com/rules/treeview-duplicate-sibling/) |
| [Venn diagram](https://mermaidlint.com/rules/venn/) | [`venn-duplicate-set`](https://mermaidlint.com/rules/venn-duplicate-set/) (`off` on mermaid 13), [`venn-non-positive-size`](https://mermaidlint.com/rules/venn-non-positive-size/), [`venn-single-set`](https://mermaidlint.com/rules/venn-single-set/), [`venn-self-union`](https://mermaidlint.com/rules/venn-self-union/), [`venn-no-sets`](https://mermaidlint.com/rules/venn-no-sets/) (`error`; `off` on mermaid 13), [`venn-duplicate-union`](https://mermaidlint.com/rules/venn-duplicate-union/) (`off` on mermaid 13) |
| [Ishikawa diagram](https://mermaidlint.com/rules/ishikawa/) | [`ishikawa-no-causes`](https://mermaidlint.com/rules/ishikawa-no-causes/), [`ishikawa-empty-category`](https://mermaidlint.com/rules/ishikawa-empty-category/), [`ishikawa-deep-nesting`](https://mermaidlint.com/rules/ishikawa-deep-nesting/) (`off`), [`ishikawa-duplicate-sibling`](https://mermaidlint.com/rules/ishikawa-duplicate-sibling/) |
| [Wardley map](https://mermaidlint.com/rules/wardley/) | [`wardley-undefined-component`](https://mermaidlint.com/rules/wardley-undefined-component/) (`off` on mermaid 13), [`wardley-orphan-component`](https://mermaidlint.com/rules/wardley-orphan-component/) (`off`), [`wardley-no-components`](https://mermaidlint.com/rules/wardley-no-components/), [`wardley-mixed-coordinate-scale`](https://mermaidlint.com/rules/wardley-mixed-coordinate-scale/), [`wardley-duplicate-component`](https://mermaidlint.com/rules/wardley-duplicate-component/) |
| [Event modeling](https://mermaidlint.com/rules/eventmodeling/) | [`eventmodeling-undefined-frame`](https://mermaidlint.com/rules/eventmodeling-undefined-frame/) (`error`; `off` on mermaid 13), [`eventmodeling-invalid-flow`](https://mermaidlint.com/rules/eventmodeling-invalid-flow/) |
| [Railroad diagram](https://mermaidlint.com/rules/railroad/) | [`railroad-duplicate-rule`](https://mermaidlint.com/rules/railroad-duplicate-rule/) (`off` on mermaid 13) |
| [ZenUML](https://mermaidlint.com/rules/zenuml/) | [`zenuml-late-alias`](https://mermaidlint.com/rules/zenuml-late-alias/), [`zenuml-empty-group`](https://mermaidlint.com/rules/zenuml-empty-group/), [`zenuml-redeclared-participant`](https://mermaidlint.com/rules/zenuml-redeclared-participant/), [`zenuml-participant-in-two-groups`](https://mermaidlint.com/rules/zenuml-participant-in-two-groups/) |
| [YAML](https://mermaidlint.com/rules/yaml/) | [`yaml-folded-line-break`](https://mermaidlint.com/rules/yaml-folded-line-break/) |
| [Embedded diagrams](https://mermaidlint.com/rules/embedded/) | [`embedded-config-ignored`](https://mermaidlint.com/rules/embedded-config-ignored/) |
| [Accessibility](https://mermaidlint.com/rules/accessibility/) | [`require-acc-title`](https://mermaidlint.com/rules/require-acc-title/) (`off`), [`low-contrast-style`](https://mermaidlint.com/rules/low-contrast-style/), [`unclosed-acc-descr`](https://mermaidlint.com/rules/unclosed-acc-descr/) (`error`) |
| [Mermaid's own warnings](https://mermaidlint.com/rules/mermaid/) | [`mermaid-warnings`](https://mermaidlint.com/rules/mermaid-warnings/) |
| [Suppression directives](https://mermaidlint.com/rules/suppressions/) | [`suppression-unknown-rule`](https://mermaidlint.com/rules/suppression-unknown-rule/), [`suppression-unused`](https://mermaidlint.com/rules/suppression-unused/), [`suppression-malformed`](https://mermaidlint.com/rules/suppression-malformed/) |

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
`MERMAID_WARNING_OVERLAPS` in `packages/core/src/validate13.ts`. Where that
rule is off, did not report the line, or a directive suppressed its finding
there, the warning is reported. That holds for every adapter: in
markdownlint and the ESLint plugin the specific rule counts as off when it is
not registered (markdownlint) or is off (ESLint). Their rules are a fixed
list, so their `mermaid-warnings` rule
reports every code, the code leading the message. The other places mermaid
lists with a warning, such as where a repeated name was first declared, come
with the finding as related locations (a `note` line in the text output). mermaid 12
returns no warnings, so on the legacy pipeline the rule reports nothing. See
[mermaid 13](mermaid-13.md#warnings) for which warnings are left out.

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

**Directives must sit below any YAML frontmatter.** mermaid 12 only
recognizes frontmatter at the very start of a diagram, so a comment above it
breaks rendering there (mermaid 13 reads frontmatter below comments and blank
lines, and draws the diagram; turn `frontmatter-must-be-first` on to be told
about one anyway):

```
---
title: My Diagram
---
%% mermaid-lint-disable-next-line duplicate-ids: ids collide upstream
flowchart LR
  A[Start] --> B[End]
```

On mermaid 12, mermaid-lint reports this placement mistake either way, but how
depends on the diagram type. For most types — flowcharts, sequence, class, state and ER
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
