# Diagram types

mermaid-lint validates all 35 Mermaid diagram types with mermaid's own
`mermaid.parse()`. None of them is passed through unchecked. Some other
linters (for example [`maid`](https://github.com/egoist/maid)) validate 5
types and pass everything else, including gantt, erDiagram, journey, mindmap
and gitGraph.

Syntax validation comes from the bundled parser, so a new diagram type works
as soon as the pinned mermaid carries it. Semantic rules are written by hand
for each type; the [Semantic rules](semantic-rules.md) page lists them by
diagram type, and each rule's page names the types it checks. The Rules column
below links to the page for each type's rules, or says `—` where there are
none yet. Agentflow and Swimlane are flowchart syntax, so the
[Flowchart](https://mermaidlint.com/rules/flowchart/) rules check them.

| Type | Keyword | Status | Rules |
|---|---|---|---|
| [Flowchart](https://mermaid.js.org/syntax/flowchart.html) | `flowchart` / `graph` | Stable | [8 rules](https://mermaidlint.com/rules/flowchart/) |
| [Sequence diagram](https://mermaid.js.org/syntax/sequenceDiagram.html) | `sequenceDiagram` | Stable | [4 rules](https://mermaidlint.com/rules/sequence/) |
| [Class diagram](https://mermaid.js.org/syntax/classDiagram.html) | `classDiagram` | Stable | [2 rules](https://mermaidlint.com/rules/class/) |
| [State diagram](https://mermaid.js.org/syntax/stateDiagram.html) | `stateDiagram-v2` | Stable | [5 rules](https://mermaidlint.com/rules/state/) |
| [Entity relationship diagram](https://mermaid.js.org/syntax/entityRelationshipDiagram.html) | `erDiagram` | Stable | [3 rules](https://mermaidlint.com/rules/er/) |
| [Pie chart](https://mermaid.js.org/syntax/pie.html) | `pie` | Stable | [3 rules](https://mermaidlint.com/rules/pie/) |
| [Gantt chart](https://mermaid.js.org/syntax/gantt.html) | `gantt` | Stable | [5 rules](https://mermaidlint.com/rules/gantt/) |
| [Git graph](https://mermaid.js.org/syntax/gitgraph.html) | `gitGraph` | Stable | [3 rules](https://mermaidlint.com/rules/gitgraph/) |
| [User journey](https://mermaid.js.org/syntax/userJourney.html) | `journey` | Stable | [4 rules](https://mermaidlint.com/rules/journey/) |
| [Mindmap](https://mermaid.js.org/syntax/mindmap.html) | `mindmap` | Stable | [3 rules](https://mermaidlint.com/rules/mindmap/) |
| [Quadrant chart](https://mermaid.js.org/syntax/quadrantChart.html) | `quadrantChart` | Stable | [6 rules](https://mermaidlint.com/rules/quadrant/) |
| [Requirement diagram](https://mermaid.js.org/syntax/requirementDiagram.html) | `requirementDiagram` | Stable | [3 rules](https://mermaidlint.com/rules/requirement/) |
| [C4 diagram](https://mermaid.js.org/syntax/c4.html) | `C4Context` | Stable | [4 rules](https://mermaidlint.com/rules/c4/) |
| [Timeline](https://mermaid.js.org/syntax/timeline.html) | `timeline` | Stable | [3 rules](https://mermaidlint.com/rules/timeline/) |
| [Kanban board](https://mermaid.js.org/syntax/kanban.html) | `kanban` | Stable, [note](#kanban) | [4 rules](https://mermaidlint.com/rules/kanban/) |
| [Event modeling](https://mermaid.js.org/syntax/eventmodeling.html) | `eventmodeling` | Stable | [2 rules](https://mermaidlint.com/rules/eventmodeling/) |
| [Agentflow](https://mermaid.js.org/syntax/agentflow.html) | `agentflow` / `agentflow-beta` | Stable, [note](#agentflow) | [Flowchart](https://mermaidlint.com/rules/flowchart/) |
| [XY chart](https://mermaid.js.org/syntax/xyChart.html) | `xychart-beta` | Experimental | [4 rules](https://mermaidlint.com/rules/xychart/) |
| [Sankey diagram](https://mermaid.js.org/syntax/sankey.html) | `sankey-beta` | Experimental, [note](#sankey) | [3 rules](https://mermaidlint.com/rules/sankey/) |
| [Block diagram](https://mermaid.js.org/syntax/block.html) | `block-beta` | Experimental | [2 rules](https://mermaidlint.com/rules/block/) |
| [Packet diagram](https://mermaid.js.org/syntax/packet.html) | `packet-beta` | Experimental | [2 rules](https://mermaidlint.com/rules/packet/) |
| [Architecture diagram](https://mermaid.js.org/syntax/architecture.html) | `architecture-beta` | Experimental | [3 rules](https://mermaidlint.com/rules/architecture/) |
| [Radar chart](https://mermaid.js.org/syntax/radar.html) | `radar-beta` | Experimental | [4 rules](https://mermaidlint.com/rules/radar/) |
| [Treemap](https://mermaid.js.org/syntax/treemap.html) | `treemap-beta` | Experimental | [4 rules](https://mermaidlint.com/rules/treemap/) |
| [Venn diagram](https://mermaid.js.org/syntax/venn.html) | `venn-beta` | Experimental, [note](#venn) | [6 rules](https://mermaidlint.com/rules/venn/) |
| [Ishikawa diagram](https://mermaid.js.org/syntax/ishikawa.html) | `ishikawa-beta` | Experimental, [note](#ishikawa) | [4 rules](https://mermaidlint.com/rules/ishikawa/) |
| [Wardley map](https://mermaid.js.org/syntax/wardley.html) | `wardley-beta` | Experimental | [5 rules](https://mermaidlint.com/rules/wardley/) |
| [Tree view](https://mermaid.js.org/syntax/treeView.html) | `treeView-beta` | Experimental, [note](#tree-view) | [2 rules](https://mermaidlint.com/rules/treeview/) |
| [Swimlane](https://mermaid.js.org/syntax/swimlanes.html) | `swimlane-beta` | Experimental, [note](#swimlane) | [Flowchart](https://mermaidlint.com/rules/flowchart/) |
| [Railroad diagram](https://mermaid.js.org/syntax/railroad.html) | `railroad-beta` | Experimental, [note](#railroad) | [1 rule](https://mermaidlint.com/rules/railroad/) |
| [Cynefin](https://mermaid.js.org/syntax/cynefin.html) | `cynefin-beta` | Experimental | — |
| [Use case](https://mermaid.js.org/syntax/usecase.html) | `usecase-beta` | Experimental, [note](#use-case) | — |
| [ZenUML](https://mermaid.js.org/syntax/zenuml.html) | `zenuml` | Stable, [note](#zenuml) | [4 rules](https://mermaidlint.com/rules/zenuml/) |
| [JSON](https://mermaid.js.org/syntax/json.html) | `json` / `json-beta` | Syntax only, [note](#json-and-yaml) | — |
| [YAML](https://mermaid.js.org/syntax/json.html) | `yaml` / `yaml-beta` | Stable, [note](#json-and-yaml) | [1 rule](https://mermaidlint.com/rules/yaml/) |

*Experimental* is every `*-beta` keyword. The
[`no-experimental`](https://mermaidlint.com/rules/no-experimental/) rule warns
on all of them, without any per-type wiring. *Syntax only* is a type mermaid
13 added, which mermaid validates and mermaid-lint has no rules for.

mermaid 13 also takes each Experimental type's keyword without `-beta`
(`treemap`, `venn`, `railroad-ebnf`, ...), and its syntax pages give that
plain keyword as the type's own, with the `-beta` one kept as an alias for
earlier versions. The table lists the `-beta` spellings, which both majors
accept. A plain keyword gets the same rules as its `-beta` spelling, and
`no-experimental` does not flag it. mermaid 12 accepts only `ishikawa`,
`packet`, `sankey`, `treemap` and `xychart` that way.

## Notes

### Kanban

Columns and cards share one id namespace.

### Agentflow

Needs mermaid 12.0 or later (the bare `agentflow` keyword, 12.4 or later).
Agentflow declares nodes and edges in flowchart syntax, so the flowchart node
and edge rules apply, and its `flow` container shares the node id namespace:
a node declared under a flow's id is drawn as the flow alone, its label and
shape nowhere, which
[`agentflow-node-shares-flow-id`](https://mermaidlint.com/rules/agentflow-node-shares-flow-id/)
reports.
`no-experimental` flags only the `agentflow-beta` spelling. The Rust fast path
is not trusted for this type, so mermaid.js always checks it.

### Sankey

`sankey-duplicate-link` keys on a repeated `source,target` pair, whatever its
`value`.

### Venn

`set` and `union` declarations are never deduplicated.

### Ishikawa

A diagram has one problem node, and every later line nests under it.

### Tree view

Both the indented form and the `├──` box-drawing form are accepted. Node labels
may be quoted or bare; bare labels need mermaid 11.16 or later.

### Swimlane

Swimlane is flowchart syntax with each `subgraph` drawn as a lane, so the
flowchart node and edge rules apply.

### Railroad

EBNF, ABNF and PEG notations each have a keyword of their own:
`railroad-ebnf-beta`, `railroad-abnf-beta` and `railroad-peg-beta`. The bare
`railroad-beta` takes mermaid's own constructor form.

### Use case

Needs mermaid 12.0 or later.

### ZenUML

mermaid 13 bundles ZenUML, so a `zenuml` block gets mermaid's own verdict,
and four rules check it on mermaid 13:
[`zenuml-late-alias`](https://mermaidlint.com/rules/zenuml-late-alias/),
[`zenuml-empty-group`](https://mermaidlint.com/rules/zenuml-empty-group/),
[`zenuml-redeclared-participant`](https://mermaidlint.com/rules/zenuml-redeclared-participant/)
and
[`zenuml-participant-in-two-groups`](https://mermaidlint.com/rules/zenuml-participant-in-two-groups/).
`fmt` leaves it as written.

mermaid 12 does not bundle it (it needs the separate
[`@mermaid-js/mermaid-zenuml`](https://www.npmjs.com/package/@mermaid-js/mermaid-zenuml)
package), so on the legacy mermaid 12 pipeline verdicts are unreliable: a
block the Rust fast path accepts passes without mermaid.js checking it, and a
broken one is reported as ``unknown diagram type `zenuml` `` rather than at
its defect. See
[#212](https://github.com/jasonworden/mermaid-lint/issues/212).

### JSON and YAML

New in mermaid 13, which draws a JSON or YAML document as a tree, and in beta
there. A block gets mermaid's own verdict, and `fmt` leaves them as written.
JSON has no semantic rules, and YAML has one. `no-experimental` flags the
`json-beta` and `yaml-beta` spellings. mermaid 12 has neither, and reports
each as an unknown diagram type.

mermaid 13.0.0 draws a string on one line, with each line break in it shown
as a visible `\n`, unless the string is a literal block (`|`), whose lines it
draws one under another. A folded block (`>`) keeps a line break at its end
unless it strips it (`>-`), and keeps one for a blank line or a line indented
deeper than the first, so its value is drawn with a stray `\n`:
[`yaml-folded-line-break`](https://mermaidlint.com/rules/yaml-folded-line-break/)
reports it.

Probing found nothing else mermaid accepts and draws wrong without saying so:
a duplicate key, in JSON or YAML, nested or escaped, gets a warning with a
position (`JSON_DUPLICATE_KEY`), which mermaid-lint reports as
`mermaid/JSON_DUPLICATE_KEY`, a code of
[`mermaid-warnings`](https://mermaidlint.com/rules/mermaid-warnings/), and so
do a `class`, `style` or fold naming a path that does not exist. Comments,
trailing commas, tabs used for indentation, tags and a second document are
syntax errors. YAML anchors and aliases are drawn as references, and a merge
key (`<<: *base`) as a row of its own, as YAML 1.2 reads them.

## Why mermaid is pinned

The table is only true of one mermaid release, so `@mermaid-lint/core` pins
mermaid exactly (13.0.0) rather than accepting a range. The newest rows are the
reason: `usecase-beta` and `agentflow` arrived in mermaid 12, `swimlane-beta`,
`railroad-beta` and `cynefin-beta` in 11.16, and `venn-beta`, `ishikawa-beta`,
`wardley-beta`, `treeView-beta` and `eventmodeling` in 11.15. An older mermaid
rejects each of those with "No diagram type detected". Under a floating range a
consumer could resolve one and see valid diagrams reported as errors, so the
pin is what makes the table above a guarantee instead of an observation. To
have your own project's mermaid judge diagrams instead, see
[Matching your mermaid version](mermaid-version.md).

## Diagram type names in code

The keywords in this table, with a readable name and a mermaid.js.org syntax
page for each, are exported from `@mermaid-lint/core` as `DIAGRAM_TYPE_INFO`
and `getDiagramTypeInfo(keyword)`, for sites that caption each diagram by its
type. The export also lists, as aliases, the spellings mermaid 13 accepts
without `-beta` (`sankey`, `packet`, `treeView`, ...); see the [core README](../packages/core/README.md#type-detection).
