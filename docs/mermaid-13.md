# mermaid 13

mermaid 13 is a rewrite of mermaid's parsers. mermaid-lint bundles
mermaid 13.0.0 and validates with it by default: there is nothing to turn on.

mermaid 12 is still supported for a project that installs it, as a legacy
path; see [Linting with mermaid 12](#linting-with-mermaid-12).

## Which parser decides

**mermaid 13's own.** Every diagram goes to mermaid 13's `parse`, and its
answer is the verdict.

- No DOM is needed, so jsdom is never loaded.
- The Rust/WASM fast parser (merman) is not run. It was a shortcut around
  mermaid 12's slow start in Node, and its verdicts were only ever checked
  against mermaid 12.
- The error message is mermaid 13's own. It names the defect and usually how
  to fix it (``Unclosed node label: the `[` has no closing `]`. Add `]` to close it.``).

The semantic rules are mermaid-lint's own and do not use a parser. They were
checked again on 13, and the few that differ are listed under
[Semantic rules](#semantic-rules). One rule, `mermaid-warnings`, reports what
mermaid 13 itself warns about, each code under its own id; see
[Warnings](#warnings).

To check which version a run used, look at `versions.mermaid` in
`--format json`, or run `mermaid-lint doctor`.

## What changed from mermaid 12

If you are upgrading from a mermaid-lint that bundled mermaid 12:

| | mermaid 12 (legacy) | mermaid 13 (default) |
| --- | --- | --- |
| Verdict | merman, then mermaid 12 | mermaid 13 |
| Error message | mermaid-lint's translation | mermaid 13's own |
| `raw` text (mermaid's original message) | Yes | No: the message is mermaid's |
| Suggestion and syntax quick-fix | Yes | Yes, where `--fix` would change the line |
| Errors reported per diagram | One | One (the first mermaid reports) |
| Semantic rules, suppression directives | Yes | Yes |
| `--fix`, `fmt`, the Prettier plugin | Yes | Yes |
| mermaid's own warnings | None | Reported as `mermaid/<CODE>` |

- **Positions.** The line and column are the ones mermaid 13 reports, which
  are often more exact than mermaid 12's: an unclosed `[` is reported at the
  bracket, and an unclosed block at the line that opens it. An error at the end
  of the text is on the last line of the diagram. Where mermaid places one on
  a `%%` comment or blank line that closes the diagram, it is reported at the
  end of the last line above that is neither, where the missing text belongs.
- **Messages.** The message is mermaid 13's `shortMessage`: the sentence,
  without the position and code frame its full message adds. It cites no line
  (13.0.0 keeps line numbers out of its messages, and a test over the invalid
  parity fixtures holds that), and it is one line: where mermaid quotes a line
  break of the source, it becomes a space.
- **Unknown diagram types.** A block whose first word is not a diagram type
  is reported on that word, as ``unknown diagram type `flowchrat`; did you
  mean `flowchart`?`` when a known type is close, with the corrected header
  as the suggestion. mermaid's own message for it echoes the whole diagram
  and has no position.
- **Suggestions.** Where `--fix` would correct the error's line, the error
  carries that line as `suggestion`, marked `fixable`. A few more mistakes
  get a suggestion read off the line and mermaid's error code, which `--fix`
  does not write, since each is one reading of what was meant: a lowercase
  flowchart direction, a `Note` with no colon, a space in a node id, a label
  closed with the wrong delimiter or never closed, an unquoted `(` in a
  label, and `end` as a node id.
- **A missing `end`.** mermaid reports an unclosed `subgraph`, `loop`, `alt`
  and the like at the line that opens it. Where the indentation shows which
  statement the block was meant to stop before, the message ends with that:
  ``It probably belongs before `C --> D`.``
- **JSON and SARIF.** `raw` is absent from a syntax error. `code` is
  mermaid's own code for the defect (`UNCLOSED`, `UNKNOWN_DIRECTION`,
  `UNSUPPORTED_DIAGRAM`), to key on where the wording may change, and
  `endLine` / `endColumn` mark where the offending text ends, when mermaid
  names a range.

### Warnings

mermaid 13's `parse` returns warnings for a diagram it accepts, each with a
code and a position (`STYLE_UNKNOWN_NODE` for a `style` naming a node that does
not exist, `GIT_DUPLICATE_ID` for a commit id used twice). mermaid-lint
reports each as a finding whose id is `mermaid/` and mermaid's code, `warn` by
default. They all belong to the rule
[`mermaid-warnings`](https://mermaidlint.com/rules/mermaid-warnings/), which
documents them and turns them all on or off:

```text
docs/flow.mmd:3:9: warning: mermaid/STYLE_UNKNOWN_NODE: Style applied to unknown node "pay". This may indicate a typo. The node will be created automatically.
```

- **One finding per defect.** mermaid raises most codes once per diagram, at
  the first defect, and lists the others in the warning; mermaid-lint reports
  each at its own line, with its own message. Three bad sankey values are
  three findings, each naming its value, not one that counts them. mermaid
  does not say whether a listed place is another occurrence, so this holds
  for the codes checked so far (in block, eventmodeling, ishikawa,
  requirement, sankey, treemap, venn and wardley diagrams); any other code is
  one finding, where mermaid raised it.
- **Context as related locations.** Every other place mermaid lists with a
  warning (where a repeated name was first declared, the axis line a short
  radar curve is measured against) is reported with the finding as a related
  location: a `note` line under it in the text output, `related` in JSON and
  the MCP server, `relatedLocations` in SARIF, related information in VS
  Code, and ` (line N: ...)` after the message in the hosts that show one
  message per finding. Where a code's occurrences each have a context entry
  of their own (one first declaration per repeated name), each finding gets
  its own; otherwise all go with the first finding. A note is not a finding
  and is never counted.

  ```text
  docs/venn.mmd:5:3: warning: mermaid/VENN_DUPLICATE: A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once.
      docs/venn.mmd:4:3: note: First declared here: `union A,B`.
  docs/venn.mmd:6:3: warning: mermaid/VENN_DUPLICATE: Also repeated: `set A`.
      docs/venn.mmd:2:3: note: First declared here: `set A`.
  ```

- **One code at a time.** A code's id is a `rules` key like a rule's, and its
  setting wins over `mermaid-warnings` either way: a code set to `"warn"` is
  reported while `mermaid-warnings` is `"off"`, and a code set to `"off"` is
  silent while it is on. A suppression directive naming the code silences
  that code; one naming `mermaid-warnings`, or `all`, silences every code. The
  codes are mermaid's, so any `mermaid/` and a code in capitals is accepted,
  including one a newer mermaid 13 adds; a malformed one (`mermaid/foo`) is a
  config error.

  ```json
  {
    "rules": {
      "mermaid-warnings": "warn",
      "mermaid/STYLE_UNKNOWN_NODE": "off"
    }
  }
  ```

- **At mermaid's position**, the start of what it warns about, mapped to a
  line of the file like every other finding.
- **Only for a diagram that parses.** A diagram with a syntax error gets the
  error alone.
- **Warnings with no position need the render check.** A render also
  returns what the renderer warns about (an unknown gantt dependency, a
  dropped style property), with no position; `parse` never sees those. By
  default they are left out, and so is a config warning with no position
  (`CONFIG_UNKNOWN_KEY`). The [render check](#render-check) reports them at
  the diagram's first line, and the ESLint plugin always does.
- **An embedded diagram's warnings too.** `parse` returns none for a diagram
  embedded in another, though `renderSync` returns them at their place in the
  host. On the async path mermaid-lint parses each embedded diagram itself, so
  the CLI reports them where `renderSync` puts them; the synchronous path (the
  ESLint plugin) takes them from `renderSync` itself, and the two report the
  same. A folded block
  (`<id>@{ view: collapsed }`) is drawn as its node alone: mermaid never
  parses its inner diagram (a syntax error there passes), so mermaid-lint
  reports neither warnings nor rule findings for it.
- **Not twice.** Where one of mermaid-lint's own rules reports the same defect
  on the same line of the diagram, that finding is left out, one defect at a
  time. Where that rule is `off`, reports nothing on the line (mermaid also
  warns about a wardley link from a component to itself, which no rule
  flags), or had its finding there suppressed by a directive, the warning is
  reported. The overlaps found on 13.0.0, by running every rule's example and
  every parity fixture through mermaid, are `MERMAID_WARNING_OVERLAPS` in
  `packages/core/src/validate13.ts`. Where mermaid reports every line a rule
  reports, the rule is `off` by default on 13, so the warning is the report:
  see [Rules mermaid 13 reports in their place](#rules-mermaid-13-reports-in-their-place).
- **In every output and adapter.** `rules`, `strict`, `--no-semantic` and
  suppression directives apply to the codes. JSON, SARIF and the text output
  give the `mermaid/<CODE>` id; SARIF lists a rule for each code a result
  names, linked to `mermaid-warnings`' page; `mermaid-lint explain
  mermaid/<CODE>` explains `mermaid-warnings`. remark, textlint, the test
  runners and the VS Code extension show no rule id, so the id leads the
  message there.
- **markdownlint and the ESLint plugin** have a fixed list of rules, so their
  `mermaid-warnings` rule reports every code, with the code leading the
  message (`STYLE_UNKNOWN_NODE: Style applied ...`), and a single code cannot
  be turned off there (a directive naming it still works). They also run one
  shared pass per file, and each of their rules reports its own findings. A
  rule that overlaps a warning runs in that pass only when it is registered
  (markdownlint) or on (ESLint), so with it left out or off the warning is
  kept and `mermaid-warnings` reports the defect, as the CLI reports it as
  `mermaid/<CODE>` with that rule `off`. With the rule on, it reports the
  defect once and the warning is left out. The exception is the rules
  mermaid 13 reports in their
  place: the shared pass leaves those at their defaults, so on 13
  `mermaid-warnings` reports their defects and the rule itself reports
  nothing, even when registered or turned on.

### Rules mermaid 13 reports in their place

A rule whose every finding mermaid 13 also reports, on the same
line, is `off` by default on mermaid 13, and mermaid's warning is what you see
by default. The coverage is checked case by case in
`packages/core/test/mermaid-warning-coverage.test.ts`. On mermaid 12, which
returns no warnings, every rule below reports as before.

| Rule | Reported on mermaid 13 as |
| --- | --- |
| `venn-no-sets` | `mermaid/VENN_EMPTY` |
| `venn-duplicate-set` | `mermaid/VENN_DUPLICATE` |
| `venn-duplicate-union` | `mermaid/VENN_DUPLICATE` |
| `wardley-undefined-component` | `mermaid/WARDLEY_LINK_DROPPED`, `mermaid/WARDLEY_UNKNOWN_TARGET`, `mermaid/WARDLEY_EVOLVE_PIPELINE_COMPONENT` |
| `eventmodeling-undefined-frame` | `mermaid/EVENTMODELING_UNKNOWN_SOURCE` |
| `requirement-undefined-reference` | `mermaid/REQUIREMENT_UNKNOWN_NODE` |
| `railroad-duplicate-rule` | `mermaid/RAILROAD_DUPLICATE_RULE` |
| `venn-non-positive-size` (still on) | a size of `0` stays the rule's; a negative size is `mermaid/VENN_INVALID_SIZE` |
| `sankey-non-positive-value` (still on) | a value of `0` stays the rule's; a negative or blank value is `mermaid/SANKEY_INVALID_VALUE` |

What changes for you on mermaid 13:

- **The finding's id.** These defects are reported as `mermaid/<CODE>`, at
  `mermaid-warnings`' severity (`warn` by default). The codes that stand in
  for `venn-no-sets` and `eventmodeling-undefined-frame`, which default to
  `error`, are reported as errors, so those defects still fail a run without
  `--strict`; set the code to `warn` to lower one.
- **Config entries and directives naming the old rule** no longer affect these
  findings. `"venn-duplicate-set": "off"` does not silence
  `mermaid/VENN_DUPLICATE`; set `"mermaid/VENN_DUPLICATE": "off"` (or name the
  code, `mermaid-warnings` or `all` in a directive) instead. A directive
  that names only the old rule suppresses nothing now, so it is itself
  reported as `suppression-unused`.
- **To keep the old behaviour**, set the rule in your config, e.g.
  `"venn-duplicate-set": "warn"` (or `"error"`). It then runs on 13 as it
  did, and on any line it reports, mermaid's warning is left out, so the
  defect is still reported once.
- **With `mermaid-warnings` off** and the rule left at its default, nothing
  reports these defects on 13. Turn the rule on to see them.
- **markdownlint and ESLint.** They report these defects through
  `mermaid-warnings`, as the CLI does. Their shared pass cannot see which
  rules you turned on, so on 13 the rule itself reports nothing there, even
  when registered or turned on; keep `mermaid-warnings` on to see the
  defects. ESLint's `configs.recommended` leaves the seven rules `off`, and
  reports `mermaid-warnings` as `warn`, so the two that were errors are
  warnings there. markdownlint's `recommended` keeps the seven registered,
  for a project on mermaid 12, where nothing else reports them.

### Verdicts differ from mermaid 12

A diagram that passes on 13 can fail in a renderer that still runs 12, and the
other way round. If your diagrams are rendered by mermaid 12, lint with it:
see [Linting with mermaid 12](#linting-with-mermaid-12).

The two agree on almost all input. The differences found so far:

| Input | mermaid 12 | mermaid 13 |
| --- | --- | --- |
| C4 with an unclosed argument list (`Person(a, "b"`) | accepts | rejects |
| C4 relationship to an element that is not declared | accepts | rejects |
| xychart with no plot | accepts | rejects |
| sankey with a link from a node to itself | accepts | rejects |
| requirementDiagram with trailing whitespace | rejects | accepts |
| A `%%` comment above front matter | rejects | accepts |
| Flowchart `subgraph` with no name | rejects | accepts |
| Flowchart node named `hasOwnProperty` inside a subgraph | rejects | accepts |
| Flowchart node data block holding `null` (`A@{ null }`) | rejects | accepts |
| Front matter config of the wrong type (`gantt: 5`) | rejects | accepts |
| A directive of the wrong type (`%%{init: 5}%%`) | rejects | accepts |
| gantt `topAxis` | rejects | accepts |
| Sequence message to `-x` with a space before it (`A ->> -x: done`) | rejects | accepts |

The last seven are parity fixtures: `packages/core/test/parity13.test.ts` pins
them, so a mermaid release that changes one fails the tests. The comparison
behind the first rows is in
[#229](https://github.com/jasonworden/mermaid-lint/issues/229).

### Semantic rules

The rules were written against mermaid 12. Each rule's examples and test
diagrams were run through mermaid 13.0.0 (its `parse`, and its `prepare` and
`renderSync` to see what it draws), and these are the rules whose report
differs on 13:

| Rule | On mermaid 13 |
| --- | --- |
| `c4-undefined-relationship-endpoint` | Rejected by mermaid itself; the rule runs on 12 only |
| `sankey-self-loop` | Rejected by mermaid itself; the rule runs on 12 only |
| `xychart-no-series` | Rejected by mermaid itself; the rule runs on 12 only |
| `quadrant-color-without-hash` | mermaid 13 adds the `#` and draws the colour; the rule runs on 12 only, and so does its `--fix` |
| `frontmatter-must-be-first` | Not a defect: mermaid reads the frontmatter and draws the diagram; the rule is `off` by default on 13, and when turned on says mermaid 12 and older do not read it |
| `eventmodeling-invalid-flow` | Also a mermaid warning (`EVENTMODELING_INVALID_SOURCE`); the message says 13 draws the flow |
| `eventmodeling-undefined-frame` | Reported by mermaid (`mermaid/EVENTMODELING_UNKNOWN_SOURCE`); the rule is `off` by default on 13, and when turned on its message says 13 warns, where 12 drops the relation silently |
| `gitgraph-duplicate-commit-id` | Also a mermaid warning (`GIT_DUPLICATE_ID`) |
| `pie-duplicate-label` | Also a mermaid warning (`PIE_DUPLICATE_SLICE`); 12 and 13 alike keep the first value and ignore the repeat, which the message says |
| `radar-curve-length-mismatch` | Also a mermaid warning (`RADAR_CURVE_SKIPPED`); 12 and 13 alike leave the curve undrawn, and the message says 13 warns, where 12 reports nothing |
| `railroad-duplicate-rule` | Reported by mermaid (`mermaid/RAILROAD_DUPLICATE_RULE`); the rule is `off` by default on 13 |
| `requirement-duplicate-name` | Also a mermaid warning (`REQUIREMENT_DUPLICATE`, `REQUIREMENT_SHARED_NAME`) |
| `requirement-undefined-reference` | Reported by mermaid (`mermaid/REQUIREMENT_UNKNOWN_NODE`); the rule is `off` by default on 13 |
| `venn-duplicate-set` | Reported by mermaid (`mermaid/VENN_DUPLICATE`); the rule is `off` by default on 13 |
| `venn-duplicate-union` | Reported by mermaid (`mermaid/VENN_DUPLICATE`); the rule is `off` by default on 13 |
| `venn-no-sets` | Reported by mermaid (`mermaid/VENN_EMPTY`), which draws the title alone rather than throwing; the rule is `off` by default on 13 |
| `venn-non-positive-size` | Reports a size of `0` alone: mermaid reports a negative size (`mermaid/VENN_INVALID_SIZE`) and lays it out as 0, and a size too large to lay out |
| `wardley-undefined-component` | Reported by mermaid (`mermaid/WARDLEY_LINK_DROPPED`, `mermaid/WARDLEY_UNKNOWN_TARGET`, `mermaid/WARDLEY_EVOLVE_PIPELINE_COMPONENT`); the rule is `off` by default on 13, and when turned on its message says 13 warns, where 12 drops the link or arrow silently |
| `sankey-non-positive-value` | Reports a value of `0` alone: mermaid reports a negative or blank value (`mermaid/SANKEY_INVALID_VALUE`), and one that is not a number |
| `radar-min-above-max` | Reports a `min` equal to `max` on 12 alone: 13 warns about it itself (`mermaid/RADAR_EMPTY_RANGE`) |
| `gantt-undefined-dependency` | mermaid starts the task at midnight today, not at the chart start |
| `kanban-duplicate-column` | mermaid folds the columns into one rather than repeating their cards |
| `kanban-duplicate-task-id` | mermaid gives the two cards different ids in the SVG |
| `zenuml-late-alias` | New for 13, which bundles ZenUML; runs on 13 only |
| `zenuml-empty-group` | New for 13, which bundles ZenUML; runs on 13 only |
| `zenuml-redeclared-participant` | New for 13, which bundles ZenUML; runs on 13 only |
| `zenuml-participant-in-two-groups` | New for 13, which bundles ZenUML; runs on 13 only |
| `yaml-folded-line-break` | New for 13, which draws YAML; runs on 13 only |
| `embedded-config-ignored` | New for 13, which embeds diagrams; runs on 13 only |
| `unclosed-acc-descr` | Leaves an xychart's unclosed `accDescr {` to mermaid, which reports it (`mermaid/XYCHART_UNCLOSED_DESCRIPTION`); 12 drops the rest of the chart silently |

The other 95 rules report the same on 13 as on 12.

- **Runs on 12 only.** A rule that 13 makes moot is skipped for a block 13
  validates (`majors` in `packages/core/src/rules.ts`, and in `explain_rule`).
  For the three that 13 rejects, the syntax error is the report;
  `quadrant-color-without-hash` names what 13 draws correctly.
- **Off by default on 13.** `frontmatter-must-be-first` names no defect on 13
  but one on 12 and older, so on 13 it runs only where `rules` turns it on
  (`offByDefaultOn` in `packages/core/src/rules.ts`, and in `explain_rule`), as
  a portability check. Every integration turns it on its usual way: `rules`
  in the config, ESLint's rule setting, or registering
  `mermaid-frontmatter-must-be-first` with markdownlint. Their default sets
  (ESLint's and markdownlint's `recommended`) follow 13 and leave it out.
  Seven more are off by default on 13 because mermaid reports their defects
  itself; see [Rules mermaid 13 reports in their place](#rules-mermaid-13-reports-in-their-place).
- **A mermaid warning too.** Where the rule reports the warning's line, the
  rule's finding is reported and the warning left out, as under
  [Warnings](#warnings). A warning on a line the rule does not report is kept:
  `WARDLEY_LINK_DROPPED` for a link from a component to itself.
- **Narrowed on 13.** `venn-non-positive-size` and
  `sankey-non-positive-value` report a zero alone, the one value mermaid
  accepts without a warning (every spelling: `0`, `-0`, `+0`, `00`, `0.0`;
  for sankey also `0e0`, a quoted `"0"` and a decimal too small to hold).
  mermaid reports every other value they reported, under its own id.
- **A different message.** Where the two majors draw the defect differently,
  the rule's message describes the one that validated the block.
- **Frontmatter below a comment.** On 13 such a diagram is an ordinary one, so
  its own type's rules check it.
- **Runs on 13 only.** The four ZenUML rules and `yaml-folded-line-break`
  check a diagram mermaid 12 does not bundle, and `embedded-config-ignored` an embedded diagram, which
  12 does not have, so they are skipped for a block 12 validates (`majors:
  [13]`).
- **Embedded diagrams.** A flowchart or state diagram's `mermaid <id> { ... }`
  block is checked as a diagram of its own type, at its lines in the file,
  and the host's rules read it as the node `<id>`; see
  [Semantic rules](semantic-rules.md).
- The other diagram types new in mermaid 13: `json` has no rules, and `yaml`
  has one; see [the diagram types table](diagram-types.md).

## Linting with mermaid 12

Install mermaid 12 in the project you lint and set `"mermaid": "project"`:

```json
{ "mermaid": "project" }
```

mermaid-lint then runs its legacy pipeline: merman first when the project's
mermaid is exactly 12.4.1, then mermaid 12 on jsdom, with mermaid-lint's
translated error messages. The CLI prints a note on stderr
(`note: using project mermaid 12.4.1 on the legacy mermaid 12 pipeline; its verdicts can differ from mermaid 13's, the default`).
[Matching your mermaid version](mermaid-version.md) covers where `mermaid` is
looked up from, the adapter options, and the trust rules of the MCP server and
VS Code.

The legacy pipeline is kept so a project can move at its own pace. It gets
fixes, not features, and will be removed in a later release.

## Render check

`"render": true` in the config, or `--render` on the CLI, also renders every
diagram mermaid 13's `parse` accepts, as a renderer would. It is off by
default, and accepted and ignored on mermaid 12 (`"mermaid": "project"` on a
project with 12), where there is no render to run.

What it adds:

- **What only a render rejects is an error.** mermaid compiles gantt tasks
  when it renders, not when it parses, so `parse` accepts a task with no
  start, a trailing comma after a task's last field, and a task with too many
  fields. With the check on, each is the block's syntax error, with mermaid's
  message and position:

  ```text
  $ mermaid-lint --render plan.mmd
  plan.mmd:4:12: parse error: Task "Task A" has no start: the first task needs a start date or "after <id>".
  ```

  A render error inside an embedded diagram (`mermaid id { ... }`) is
  reported at its line in the host. mermaid places it in the inner diagram's
  own lines, so mermaid-lint renders each embedded diagram on its own to
  find which one failed.
- **Warnings with no position are reported**, each as `mermaid/<CODE>`, at
  the diagram's first line, column 1: the line of its type keyword, after any
  front matter, directives and comments. `rules`, `mermaid-warnings: "off"`,
  a code's own setting and suppression directives apply as to any other
  warning (`%% mermaid-lint-disable-next-line` goes above that first line).
  Each is reported once: a warning that `parse` returned too, or that an
  embedded diagram returned, is not repeated, and where one of
  mermaid-lint's rules reports the same defect anywhere in the block, the
  rule's finding is kept and the warning left out (`RANGELESS_OVERLAPS` in
  `packages/core/src/validate13.ts`; found by rendering every rule's
  example). Two warnings with the same code are told apart by their message.
  For `GANTT_UNKNOWN_TASK` and `JOURNEY_SCORE`, one warning can also name a
  defect the rule does not report (a `click` on an unknown task, a score
  that is not a number): then the warning is reported beside the rule's
  finding.
- **Not the renderer's own gaps.** mermaid-lint renders without the layout,
  icon, math, HTML-label and hand-drawn extensions, so the warnings about
  those describe its setup, not the diagram, and are never reported: every
  code ending in `_NOT_INSTALLED` (`ELK_NOT_INSTALLED`,
  `TIDY_TREE_NOT_INSTALLED`, `GRID_NOT_INSTALLED`) or `_NOT_RENDERED`
  (`ICON_NOT_RENDERED`, `MATH_NOT_RENDERED`, `HTML_NOT_RENDERED`), and
  `ICON_UNAVAILABLE`, `SEQUENCE_MATH` and `LOOK_REMOVED`.

The async path uses mermaid's `render`, not `renderSync`: both work without a
DOM in Node and return the same warnings, but `renderSync` throws
`Not loaded` for any diagram type or theme not yet loaded, and needs one
asynchronous parse of a text with an embedded diagram before it accepts one
(see [Embedded diagrams after `preload`](#embedded-diagrams-after-preload)).
`render` loads what each text needs.

**Cost.** About 0.02 to 0.1 ms more per diagram, plus 5 to 20 ms once per
run, measured with `pnpm bench:types --render` (the CLI's wall time over one
Markdown file of 10 or 1,000 valid diagrams of one type, median of nine runs,
mermaid 13.0.0, Apple M5 Pro, Node 26.5):

| Type | 10 diagrams | 1,000 diagrams |
| --- | --- | --- |
| `flowchart` | 101 → 111 ms | 217 → 298 ms |
| `sequenceDiagram` | 95 → 102 ms | 196 → 240 ms |
| `gantt` | 94 → 100 ms | 190 → 252 ms |
| `pie` | 90 → 93 ms | 194 → 218 ms |
| Mixed, one class diagram in ten | 129 → 145 ms | 248 → 354 ms |

The CLI's `--cache` keys its entries on the switch, so turning it on or off
re-lints every file.

## The synchronous path

The ESLint plugin cannot await, so it validates with mermaid 13's `renderSync`
instead of `parse`. `scripts/sync13-probe.mjs` holds the two to each other on
a wider corpus than the parity fixtures: every Mermaid fence in mermaid's own
syntax docs, plus the corpus `pnpm probe:parity` builds (the fixtures, every
block in tracked Markdown, and their mutations). Both run on one mermaid 13,
and a difference in verdict, line, column or message is a disagreement.

Last full run, on `mermaid@13.0.0` and the docs at that tag
(`packages/docs`, commit `4a84602`):

| Corpus | Bodies | Accepted | Rejected | Disagreements |
| --- | --- | --- | --- | --- |
| mermaid's syntax docs | 647 | 647 | 0 | 0 |
| Parity corpus | 8,161 | 1,916 | 6,245 | 7 |

The docs fence their examples as `mermaid-example`, which the extractor does
not read, so the probe reads that (and `mermaid-nocode`) as `mermaid`. The
probe lists the seven below as known and exits 1 only on a new disagreement,
so this run exits 0 (7 known, 0 new).

The first run on 13.0.0 found three more, all embedded diagrams; see
[Embedded diagrams after `preload`](#embedded-diagrams-after-preload).

All seven are gantt diagrams that `renderSync` rejects and `parse` accepts: a
task with no start (`Task A : 20`), a trailing comma after a task's last field,
too many fields. mermaid compiles gantt tasks when it renders, not when it
parses, so only the render path reports them. The two paths agree on every
other diagram type. The synchronous path always renders, so it is the async
path with the [render check](#render-check) on: with the check off, ESLint
reports these gantt defects and the warnings with no position, and the CLI
does not; with it on, the two agree, which
`packages/eslint/test/cli-parity.test.ts` checks. The difference from `parse`
holds on 13.0.0 and is pinned in `packages/core/test/validate13-sync.test.ts`,
which fails if a mermaid release changes either side.

To rerun it, build, clone the docs outside the repo, and pass the directory:

```sh
pnpm -r build
git clone --depth 1 --filter=blob:none --sparse \
  --branch mermaid@13.0.0 https://github.com/mermaid-js/mermaid <dir>
git -C <dir> sparse-checkout set packages/docs
pnpm probe:sync13 <dir>/packages/docs
```

Use the tag that matches the `mermaid` version core depends on. The docs are
data: nothing in the clone is run.

### Embedded diagrams after `preload`

- **Symptom.** On mermaid 13.0.0, after `preload` with every diagram type,
  `renderSync` rejects any diagram that embeds another (a `mermaid id { ... }`
  block, new in 13.0.0) with `Not loaded: diagram "mermaid blocks"`, while
  `parse` accepts the same text. The ESLint plugin would report an error on
  a diagram the CLI accepts.
- **Cause, as observed.** mermaid loads the pass embedded diagrams need on
  the first asynchronous parse (or `prepare`) of a text that has a block.
  `preload` takes diagram types and themes, and "mermaid blocks" is not a
  type it accepts, so it offers no way to ask for that pass. Once one such
  text has been parsed, `renderSync` accepted every embedded diagram tried
  after it.
- **Workaround.** `preloadMermaid13` parses one small embedded diagram after
  preloading. `validate13-sync.test.ts` and `lint-document-sync.test.ts`
  hold an embedded diagram on the synchronous path to the async path (inner
  rule findings, inner warnings and a folded block, in `.mmd` and Markdown),
  and `validate13-sync.test.ts` pins the upstream behaviour too: a fresh
  instance, preloaded without that parse, still rejects one. When that pin
  fails, a mermaid release loads the pass on `preload`, and the warm-up
  parse can go.
- **If the warm-up parse fails**, the failure is ignored and `preload` still
  succeeds. A diagram with a block then reports mermaid's "not loaded" error,
  as an error directives cannot suppress; it never passes unchecked.
- **Not settled:** whether this is a gap in mermaid's `preload` or intended
  (mermaid's error points at `prepare()`, which loads what one text needs).
  It is one of the reasons the ESLint plugin is still a beta.

## Performance

mermaid 13 on its own was faster than the legacy pipeline (merman, then
mermaid 12) everywhere it was measured.

Warm, semantic rules off on both sides, median of 5 passes:

| Input | Bodies | merman + mermaid 12 | mermaid 13 | Speed-up |
| --- | --- | --- | --- | --- |
| Real valid diagrams | 45 | 50 ms (1.10 ms each) | 8 ms (0.18 ms each) | 6× |
| All valid, mutated ones included | 1,752 | 3,647 ms (2.08 ms each) | 174 ms (0.10 ms each) | 21× |
| Broken | 6,409 | 10,195 ms (1.59 ms each) | 615 ms (0.10 ms each) | 17× |

Cold start, import plus one flowchart, median of 7 processes:

| | Time |
| --- | --- |
| Legacy pipeline, a diagram merman accepts | 248 ms |
| Legacy pipeline, a diagram that falls back to mermaid 12 | 256 ms |
| mermaid 13 | 57 ms |

How to read these:

- **Measured on 2026-12-19, on mermaid 13.0.0**, against mermaid-lint
  0.79.0's code (mermaid 12.4.1, merman 0.12.4), on an Apple M5 Pro (64 GB)
  with Node 26.5. Each body went through `validateBlock` with
  `resolveRules({ semantic: false })`, once to warm up and then five times;
  the legacy side named a project on mermaid 12 as its `mermaid` source.
- **The corpus is the one `pnpm probe:parity` builds**
  (`scripts/lib/parity-corpus.mjs`): the parity fixtures and every diagram in
  the repo's Markdown, each with mutations that usually break it, split by
  mermaid 12's verdict. It covers every diagram type about evenly, and many
  types always went to mermaid 12, so it overstates the gain for a repo of
  valid flowcharts and sequence diagrams, which mostly took merman's fast
  path.
- **The legacy pipeline loads mermaid 12 before it parses anything**, so an
  unusable mermaid fails every block. So its first diagram pays for loading
  mermaid 12 and jsdom (about 200 ms) whichever path it takes; mermaid 13
  needs no DOM.
- **CLI wall time was not measured.** Process start and file discovery are the
  same for both.

## Limits

- **13.x from 13.0.0, and 12.x only.** A project mermaid of any other major,
  or a 13 prerelease (`13.0.0-beta.6`), is a config error. So is a mermaid 13
  build that does not export `createMermaid`; it is
  never a silent fallback.
- **The ESLint plugin is 13 only, and still a beta.** Its `preload()` loads
  the bundled mermaid 13 by default; with `mermaid: "project"` it loads the
  project's, and rejects a project on mermaid 12 or a 13 prerelease. ESLint
  cannot await mermaid 12's `parse`. It is a beta because its synchronous
  path is newer than the CLI's: it always renders, so it differs from the CLI
  without the [render check](#render-check) in the known ways under
  [The synchronous path](#the-synchronous-path) (the gantt task defects and
  warnings with no position), and the
  [embedded-diagram finding](#embedded-diagrams-after-preload) was found only
  on 13.0.0.
- **The browser entry is 13 only.** The
  [playground](https://mermaidlint.com/playground/) and
  `@mermaid-lint/core/browser` validate with the bundled mermaid 13; the legacy
  pipeline needs Node.
- **mermaid's warnings with no position are reported only with the
  [render check](#render-check)**, and then at the diagram's first line,
  not at what they are about.
