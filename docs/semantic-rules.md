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

Every rule has its own page on the docs site: what it flags, a diagram it
reports with the output `mermaid-lint` prints for it, and the same diagram
fixed. The rules are listed here by the diagram type they check, and each name
links to its page. `mermaid-lint explain <rule-id>` prints the same summary
and examples in a terminal.

A rule is `warn` by default unless marked `error` or `off`.

The groups are `RULE_GROUPS` in `packages/core/src/rules.ts`, and
`packages/core/test/rule-docs.test.ts` fails when this table and it differ.

| Diagram type | Rules |
|---|---|
| General | [`prefer-flowchart`](https://docs.mermaidlint.com/rules/prefer-flowchart/), [`require-direction`](https://docs.mermaidlint.com/rules/require-direction/), [`no-experimental`](https://docs.mermaidlint.com/rules/no-experimental/), [`frontmatter-must-be-first`](https://docs.mermaidlint.com/rules/frontmatter-must-be-first/) (`error`), [`click-target-not-found`](https://docs.mermaidlint.com/rules/click-target-not-found/) (`off`) |
| Flowchart | [`duplicate-ids`](https://docs.mermaidlint.com/rules/duplicate-ids/) (`error`), [`no-duplicate-edges`](https://docs.mermaidlint.com/rules/no-duplicate-edges/), [`no-self-loop`](https://docs.mermaidlint.com/rules/no-self-loop/), [`no-empty-labels`](https://docs.mermaidlint.com/rules/no-empty-labels/), [`no-orphan-nodes`](https://docs.mermaidlint.com/rules/no-orphan-nodes/) (`off`), [`no-duplicate-node-declarations`](https://docs.mermaidlint.com/rules/no-duplicate-node-declarations/) |
| Sequence diagram | [`no-activate-without-deactivate`](https://docs.mermaidlint.com/rules/no-activate-without-deactivate/), [`prefer-explicit-participants`](https://docs.mermaidlint.com/rules/prefer-explicit-participants/) (`off`), [`sequence-duplicate-participant`](https://docs.mermaidlint.com/rules/sequence-duplicate-participant/) |
| Class diagram | [`class-duplicate-class`](https://docs.mermaidlint.com/rules/class-duplicate-class/), [`no-duplicate-methods`](https://docs.mermaidlint.com/rules/no-duplicate-methods/) |
| State diagram | [`state-duplicate-state`](https://docs.mermaidlint.com/rules/state-duplicate-state/), [`state-duplicate-transition`](https://docs.mermaidlint.com/rules/state-duplicate-transition/), [`state-empty-composite`](https://docs.mermaidlint.com/rules/state-empty-composite/), [`state-self-transition`](https://docs.mermaidlint.com/rules/state-self-transition/) (`off`) |
| Entity relationship diagram | [`er-duplicate-attribute`](https://docs.mermaidlint.com/rules/er-duplicate-attribute/), [`er-duplicate-entity`](https://docs.mermaidlint.com/rules/er-duplicate-entity/), [`er-standalone-entity`](https://docs.mermaidlint.com/rules/er-standalone-entity/) (`off`) |
| Gantt chart | [`gantt-duplicate-task-id`](https://docs.mermaidlint.com/rules/gantt-duplicate-task-id/), [`gantt-undefined-dependency`](https://docs.mermaidlint.com/rules/gantt-undefined-dependency/), [`gantt-empty-section`](https://docs.mermaidlint.com/rules/gantt-empty-section/) |
| Pie chart | [`pie-duplicate-label`](https://docs.mermaidlint.com/rules/pie-duplicate-label/), [`pie-zero-value`](https://docs.mermaidlint.com/rules/pie-zero-value/), [`pie-no-data`](https://docs.mermaidlint.com/rules/pie-no-data/) |
| User journey | [`journey-empty-section`](https://docs.mermaidlint.com/rules/journey-empty-section/), [`journey-score-out-of-range`](https://docs.mermaidlint.com/rules/journey-score-out-of-range/), [`journey-task-without-actor`](https://docs.mermaidlint.com/rules/journey-task-without-actor/), [`journey-no-tasks`](https://docs.mermaidlint.com/rules/journey-no-tasks/) |
| Mindmap | [`mindmap-duplicate-sibling`](https://docs.mermaidlint.com/rules/mindmap-duplicate-sibling/), [`mindmap-no-nodes`](https://docs.mermaidlint.com/rules/mindmap-no-nodes/), [`mindmap-deep-nesting`](https://docs.mermaidlint.com/rules/mindmap-deep-nesting/) (`off`) |
| Timeline | [`timeline-empty-section`](https://docs.mermaidlint.com/rules/timeline-empty-section/), [`timeline-empty-event`](https://docs.mermaidlint.com/rules/timeline-empty-event/), [`timeline-no-entries`](https://docs.mermaidlint.com/rules/timeline-no-entries/) |
| Git graph | [`gitgraph-duplicate-commit-id`](https://docs.mermaidlint.com/rules/gitgraph-duplicate-commit-id/), [`gitgraph-duplicate-tag`](https://docs.mermaidlint.com/rules/gitgraph-duplicate-tag/), [`gitgraph-no-commits`](https://docs.mermaidlint.com/rules/gitgraph-no-commits/) |
| Quadrant chart | [`quadrant-duplicate-point`](https://docs.mermaidlint.com/rules/quadrant-duplicate-point/), [`quadrant-no-points`](https://docs.mermaidlint.com/rules/quadrant-no-points/), [`quadrant-missing-x-axis`](https://docs.mermaidlint.com/rules/quadrant-missing-x-axis/), [`quadrant-missing-y-axis`](https://docs.mermaidlint.com/rules/quadrant-missing-y-axis/), [`quadrant-duplicate-quadrant`](https://docs.mermaidlint.com/rules/quadrant-duplicate-quadrant/) |
| Requirement diagram | [`requirement-duplicate-name`](https://docs.mermaidlint.com/rules/requirement-duplicate-name/), [`requirement-duplicate-id`](https://docs.mermaidlint.com/rules/requirement-duplicate-id/), [`requirement-undefined-reference`](https://docs.mermaidlint.com/rules/requirement-undefined-reference/) |
| C4 diagram | [`c4-duplicate-id`](https://docs.mermaidlint.com/rules/c4-duplicate-id/), [`c4-undefined-relationship-endpoint`](https://docs.mermaidlint.com/rules/c4-undefined-relationship-endpoint/), [`c4-undefined-element-style`](https://docs.mermaidlint.com/rules/c4-undefined-element-style/), [`c4-undefined-relationship-style-endpoint`](https://docs.mermaidlint.com/rules/c4-undefined-relationship-style-endpoint/) |
| Sankey diagram | [`sankey-non-positive-value`](https://docs.mermaidlint.com/rules/sankey-non-positive-value/), [`sankey-duplicate-link`](https://docs.mermaidlint.com/rules/sankey-duplicate-link/), [`sankey-self-loop`](https://docs.mermaidlint.com/rules/sankey-self-loop/) |
| XY chart | [`xychart-missing-x-axis`](https://docs.mermaidlint.com/rules/xychart-missing-x-axis/), [`xychart-missing-y-axis`](https://docs.mermaidlint.com/rules/xychart-missing-y-axis/), [`xychart-no-series`](https://docs.mermaidlint.com/rules/xychart-no-series/), [`xychart-series-length-mismatch`](https://docs.mermaidlint.com/rules/xychart-series-length-mismatch/) |
| Block diagram | [`block-no-blocks`](https://docs.mermaidlint.com/rules/block-no-blocks/) |
| Packet diagram | [`packet-no-fields`](https://docs.mermaidlint.com/rules/packet-no-fields/), [`packet-empty-labels`](https://docs.mermaidlint.com/rules/packet-empty-labels/) |
| Architecture diagram | [`architecture-no-elements`](https://docs.mermaidlint.com/rules/architecture-no-elements/), [`architecture-no-edges`](https://docs.mermaidlint.com/rules/architecture-no-edges/), [`architecture-duplicate-edge`](https://docs.mermaidlint.com/rules/architecture-duplicate-edge/) |
| Kanban board | [`kanban-duplicate-column`](https://docs.mermaidlint.com/rules/kanban-duplicate-column/), [`kanban-duplicate-task-id`](https://docs.mermaidlint.com/rules/kanban-duplicate-task-id/), [`kanban-empty-column`](https://docs.mermaidlint.com/rules/kanban-empty-column/), [`kanban-no-columns`](https://docs.mermaidlint.com/rules/kanban-no-columns/) |
| Radar chart | [`radar-no-curves`](https://docs.mermaidlint.com/rules/radar-no-curves/), [`radar-curve-length-mismatch`](https://docs.mermaidlint.com/rules/radar-curve-length-mismatch/), [`radar-duplicate-axis`](https://docs.mermaidlint.com/rules/radar-duplicate-axis/) |
| Treemap | [`treemap-zero-value`](https://docs.mermaidlint.com/rules/treemap-zero-value/), [`treemap-no-leaves`](https://docs.mermaidlint.com/rules/treemap-no-leaves/), [`treemap-duplicate-sibling`](https://docs.mermaidlint.com/rules/treemap-duplicate-sibling/), [`treemap-branch-with-value`](https://docs.mermaidlint.com/rules/treemap-branch-with-value/) |
| Tree view | [`treeview-no-nodes`](https://docs.mermaidlint.com/rules/treeview-no-nodes/), [`treeview-duplicate-sibling`](https://docs.mermaidlint.com/rules/treeview-duplicate-sibling/) |
| Venn diagram | [`venn-duplicate-set`](https://docs.mermaidlint.com/rules/venn-duplicate-set/), [`venn-non-positive-size`](https://docs.mermaidlint.com/rules/venn-non-positive-size/), [`venn-single-set`](https://docs.mermaidlint.com/rules/venn-single-set/), [`venn-self-union`](https://docs.mermaidlint.com/rules/venn-self-union/), [`venn-no-sets`](https://docs.mermaidlint.com/rules/venn-no-sets/) (`error`), [`venn-duplicate-union`](https://docs.mermaidlint.com/rules/venn-duplicate-union/) |
| Ishikawa diagram | [`ishikawa-no-causes`](https://docs.mermaidlint.com/rules/ishikawa-no-causes/), [`ishikawa-empty-category`](https://docs.mermaidlint.com/rules/ishikawa-empty-category/), [`ishikawa-deep-nesting`](https://docs.mermaidlint.com/rules/ishikawa-deep-nesting/) (`off`), [`ishikawa-duplicate-sibling`](https://docs.mermaidlint.com/rules/ishikawa-duplicate-sibling/) |
| Wardley map | [`wardley-undefined-component`](https://docs.mermaidlint.com/rules/wardley-undefined-component/), [`wardley-orphan-component`](https://docs.mermaidlint.com/rules/wardley-orphan-component/) (`off`), [`wardley-no-components`](https://docs.mermaidlint.com/rules/wardley-no-components/), [`wardley-mixed-coordinate-scale`](https://docs.mermaidlint.com/rules/wardley-mixed-coordinate-scale/), [`wardley-duplicate-component`](https://docs.mermaidlint.com/rules/wardley-duplicate-component/) |
| Event modeling | [`eventmodeling-undefined-frame`](https://docs.mermaidlint.com/rules/eventmodeling-undefined-frame/) (`error`), [`eventmodeling-invalid-flow`](https://docs.mermaidlint.com/rules/eventmodeling-invalid-flow/) |
| Railroad diagram | [`railroad-duplicate-rule`](https://docs.mermaidlint.com/rules/railroad-duplicate-rule/) |
| Accessibility | [`require-acc-title`](https://docs.mermaidlint.com/rules/require-acc-title/) (`off`), [`low-contrast-style`](https://docs.mermaidlint.com/rules/low-contrast-style/) |
| Suppression directives | [`suppression-unknown-rule`](https://docs.mermaidlint.com/rules/suppression-unknown-rule/), [`suppression-unused`](https://docs.mermaidlint.com/rules/suppression-unused/), [`suppression-malformed`](https://docs.mermaidlint.com/rules/suppression-malformed/) |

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

**Structural errors are never suppressible.** An unclosed ` ```mermaid ` fence,
a fence left open above a `mermaid` fence,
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
