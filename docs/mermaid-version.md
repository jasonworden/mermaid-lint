# Matching your mermaid version

mermaid-lint validates every diagram with mermaid itself. It ships
mermaid 13.0.0 and uses that copy by default: there is nothing to turn on, and
a project needs no `mermaid` of its own. If your docs are rendered with a
different 13.x, set `"mermaid": "project"` so the verdict comes from the
`mermaid` package your project installs:

```json
{ "mermaid": "project" }
```

mermaid 13 is the only major mermaid-lint lints with. **0.83.0 is the last
release that supports mermaid 12**; see
[A project on mermaid 12](#a-project-on-mermaid-12).

## Which parser decides

**mermaid's own.** Every diagram goes to mermaid's `parse`, and its answer is
the verdict. No DOM is needed, and no other parser runs first.

- The error message is mermaid's own. It names the defect and usually how
  to fix it (``Unclosed node label: the `[` has no closing `]`. Add `]` to close it.``).
  mermaid-lint adds to it in two places only; see
  [Syntax errors](#syntax-errors).
- The semantic rules are mermaid-lint's own and do not use a parser. One
  rule, `mermaid-warnings`, reports what mermaid itself warns about, each
  code under its own id; see [Warnings](#warnings).

To check which version a run used, look at `versions.mermaid` in
`--format json`, or run `mermaid-lint doctor`.

## The version policy

- **Pinned by default.** mermaid-lint lints with the exact mermaid it ships,
  13.0.0, and every release is tested against that copy. So a verdict does
  not change when a project updates its own `mermaid`, and a project with no
  `mermaid` installed is linted the same way.
- **One major at a time.** mermaid-lint bundles one mermaid major, and
  `"project"` accepts that major only. When mermaid-lint moves to a new
  major, the release that does so names the last release for the old one.
- **A hint when yours differs.** With no `mermaid` setting at all, the CLI
  reads the version of the `mermaid` your project installs (only its
  `package.json`; it never loads it), looked up where `"project"` would look.
  When that version is not the bundled one, it prints one line on stderr,
  except under `--format json` or `sarif`:
  - one it can lint with: `note: this project installs mermaid X; linting with the bundled 13.0.0. Set "mermaid": "project" to lint with yours, or "bundled" to silence this note`;
  - one it cannot: `note: this project installs mermaid X, which mermaid-lint cannot lint with; linting with the bundled 13.0.0. Set "mermaid": "bundled" to silence this note`.

  Writing `"mermaid": "bundled"` silences it. `mermaid-lint doctor` reports
  the same fact (`mermaid.installed` in `--format json`). Only the CLI says
  this: the adapters, the MCP server, VS Code and the ESLint plugin do not.
- **A floor.** `"project"` takes 13.0.0 or any later 13.x. A 13 prerelease is
  a config error
  (`project mermaid 13.0.0-beta.6 is a prerelease and is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)`),
  because mermaid-lint relies on behavior only 13.0.0 and later have.
- **`"project"` is the opt-in.** Set it when your docs are rendered by a
  mermaid other than the bundled one and you want that mermaid's verdict.

## A project on mermaid 12

mermaid-lint 0.83.0 is the last release that lints with mermaid 12. From
0.84.0, `"mermaid": "project"` in a project that installs mermaid 12 is a
config error (CLI exit 2), in every integration:

```text
project mermaid 12.4.1 is not supported: mermaid-lint 0.83.0 is the last release that lints with mermaid 12. Upgrade the project's mermaid to 13, or pin mermaid-lint to 0.83.0
```

Two ways forward:

- **Upgrade the project's mermaid to 13**, and keep `"mermaid": "project"`.
- **Pin mermaid-lint to 0.83.0** while your renderer stays on 12.

Without the setting, such a project is linted with the bundled mermaid 13 and
the CLI prints the "cannot lint with" note above. mermaid 12 and 13 agree on
almost all input, but not all: 13 rejects a few diagrams 12 accepted (a C4
relationship to an undeclared element, an xychart with no plot, a sankey link
from a node to itself) and accepts a few 12 rejected (a `%%` comment above
front matter, a `subgraph` with no name, gantt `topAxis`). So if mermaid 12
renders your diagrams, lint with 0.83.0.

### What changed in 0.84.0

0.84.0 removed the mermaid 12 pipeline. Each of these breaks something
written for 0.83.0 or earlier:

- **`"mermaid": "project"` on mermaid 12 is a config error**, with the
  message above. Before, it ran the mermaid 12 pipeline.
- **Twelve rules are gone**, with their markdownlint and ESLint rules:
  `requirement-undefined-reference`, `wardley-undefined-component`,
  `eventmodeling-undefined-frame`, `venn-duplicate-set`, `venn-no-sets`,
  `venn-duplicate-union`, `railroad-duplicate-rule`, `xychart-no-series`,
  `sankey-self-loop`, `c4-undefined-relationship-endpoint`,
  `quadrant-color-without-hash` and `frontmatter-must-be-first`. mermaid
  rejects or reports each defect itself, or draws it right. A config entry
  that names one gets a warning, and a directive that names one is reported;
  [Removed rules](semantic-rules.md#removed-rules) says what reports each
  defect now.
- **`--fix` no longer adds the `#` to a quadrant colour**: the fix went with
  `quadrant-color-without-hash`, since mermaid 13 draws the colour.
- **`raw` is gone from a syntax error**, in core's `ValidationError` and
  `Diagnostic`, the CLI's JSON and SARIF, and the MCP server's results. The
  message is mermaid's own, so there is no second text to keep.
- **`merman` is gone from the engine versions**: core's
  `getEngineVersions()`, `versions` in the CLI's JSON, and the MCP `engine`.
  See [JSON output](json-output.md#changed-in-0840).
- **The CLI's `--cache` schema is 6.** A cache from an earlier release is
  discarded and rebuilt.
- **Core's API lost its per-major parts**: `mermaidMajorOf`, `MermaidMajor`,
  `defaultSeverityOn`, `overlappingMermaidWarnings`, and the `major`
  parameter of `checkSemantics`, `fixBlockBody`, `fixText` and
  `fixAndFormat`. `preloadMermaid13` is now `preloadMermaid`, and
  `Mermaid13Handle` is `MermaidHandle`.
- **The packages no longer depend on** `@mermanjs/web-analysis`, `jsdom` or
  `dompurify`.

## Using `"project"`

- **13.x from 13.0.0.** Any other major is a config error
  (`project mermaid 11.4.0 is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)`),
  and so is a 13 prerelease, and a mermaid 13 build that does not export
  `createMermaid`. A project with no resolvable `mermaid` is also a config
  error (CLI exit 2). It never falls back to the bundled copy.
- **A note.** For a 13.x other than the bundled one the CLI prints one line
  on stderr, except under `--format json` or `sarif`:
  `note: using project mermaid X (tested with 13.0.0)`.

  `--format json` (of the lint run and of `check`) reports the version in use
  as `versions.mermaid`, and `mermaid-lint doctor` shows it. `check` and `fix`
  validate with it too, and `--cache` keeps its results apart by version.
- **Formatting never uses it.** `fmt`, the Prettier plugin and the MCP
  `format_mermaid` tool are whitespace-only and never load `mermaid`.

Where `mermaid` is looked up depends on the surface:

| Surface | Setting comes from | `mermaid` is resolved from |
| --- | --- | --- |
| CLI, MCP server, VS Code | the config file (`.mermaidlintrc*`, `mermaid-lint.config.*`, `package.json#mermaidLint`) | the config file's directory, walking up through `node_modules` (`NODE_PATH` and global folders are ignored) |
| markdownlint, remark, textlint, Jest, Vitest | the adapter's own option; `.mermaidlintrc` is not read | `process.cwd()` |
| ESLint plugin | `preload()`'s option; `.mermaidlintrc` is not read | `preload()`'s `cwd`, or `process.cwd()` |

```js
// markdownlint (.markdownlint-cli2.mjs): per-rule config, on every rule
import mermaid from '@mermaid-lint/markdownlint';
export default {
  customRules: ['@mermaid-lint/markdownlint'],
  config: {
    default: true,
    ...Object.fromEntries(
      mermaid.map((rule) => [rule.names[0], { mermaid: 'project' }]),
    ),
  },
};

// remark: plugin option
//   .use(remarkLintMermaid, { mermaid: 'project' })

// textlint (.textlintrc.js): rule option
//   rules: { '@mermaid-lint/textlint': { mermaid: 'project' } }

// Jest / Vitest
defineMermaidTests({ mermaid: 'project' });

// ESLint (eslint.config.mjs)
await mermaidLint.preload({ mermaid: 'project', cwd: import.meta.dirname });
```

markdownlint takes the option per rule, which is why the example sets it on
every registered rule (`mermaid.all` in place of `mermaid` if you register them
all): a rule without it uses the bundled copy, so setting it only on
`mermaid-syntax` leaves the semantic rules running a second, bundled validation.

Every adapter rejects a value other than `'bundled'` or `'project'` with an
error, rather than quietly using the bundled copy.

**Trust.** Resolving a project's `mermaid` runs that package's code.

- **MCP server:** honors `"mermaid": "project"` only when started with
  `--allow-js-config`, and never for a `path` outside the server's own
  directory.
- **VS Code:** honors it (and JavaScript configs) only in a trusted workspace,
  and only when the config file and the resolved `mermaid` are both inside the
  workspace folder. Otherwise it uses the bundled copy and defaults, with a
  warning. An invalid value shows a config-error diagnostic on each `.mmd`
  file and each Markdown file with a Mermaid block.

**Package managers.** Resolution uses Node's own algorithm from the base
directory (`createRequire(base).resolve('mermaid')`), then loads the entry.

- **npm, Yarn classic, Bun:** flat `node_modules`; works.
- **pnpm:** works when `mermaid` is a direct dependency of the package whose
  directory is the base. A copy that is only transitive is not found, which is
  an error rather than a fallback.
- **Yarn Berry (Plug'n'Play):** works when mermaid-lint runs under the PnP
  runtime (`yarn mermaid-lint`, `yarn markdownlint-cli2`). Run outside it,
  resolution fails with an error that names PnP and says to run through `yarn`.
- **Monorepos:** resolution walks up from the base directory, so a config in a
  workspace package finds that package's `mermaid`; a root config finds the
  root's (under pnpm, only a root direct dependency).

If the bundled `mermaid` itself fails to load (a broken install), validation
throws; it never reports a syntax error in its place.

## Syntax errors

A diagram mermaid rejects gets one error: the first mermaid reports.

- **Position.** The line and column are the ones mermaid reports: an
  unclosed `[` is reported at the bracket, and an unclosed block at the line
  that opens it. An error at the end of the text is on the last line of the
  diagram. Where mermaid places one on a `%%` comment or blank line that
  closes the diagram, it is reported at the end of the last line above that
  is neither, where the missing text belongs.
- **Message.** The message is mermaid's `shortMessage`: the sentence,
  without the position and code frame its full message adds. It cites no line
  (13.0.0 keeps line numbers out of its messages, and a test over the invalid
  parity fixtures holds that), and it is one line: where mermaid quotes a line
  break of the source, it becomes a space.
- **Unknown diagram types.** A block whose first word is not a diagram type
  is reported on that word, as ``unknown diagram type `flowchrat`; did you
  mean `flowchart`?`` when a known type is close, with the corrected header
  as the suggestion. mermaid's own message for it echoes the whole diagram
  and has no position, so this is one of the two places mermaid-lint writes
  the message.
- **A missing `end`.** mermaid reports an unclosed `subgraph`, `loop`, `alt`
  and the like at the line that opens it. Where the indentation shows which
  statement the block was meant to stop before, mermaid-lint ends the
  message with that: ``It probably belongs before `C --> D`.``
- **Suggestions.** Where `--fix` would correct the error's line, the error
  carries that line as `suggestion`, marked `fixable`. A few more mistakes
  get a suggestion read off the line and mermaid's error code, which `--fix`
  does not write, since each is one reading of what was meant: a lowercase
  flowchart direction, a `Note` with no colon, a space in a node id, a label
  closed with the wrong delimiter or never closed, an unquoted `(` in a
  label, and `end` as a node id.
- **`code`, `endLine`, `endColumn`.** In JSON, SARIF and the MCP server, a
  syntax error carries mermaid's own code for the defect (`UNCLOSED`,
  `UNKNOWN_DIRECTION`, `UNSUPPORTED_DIAGRAM`), to key on where the wording may
  change, and `endLine` / `endColumn` mark where the offending text ends,
  when mermaid names a range.

[Error messages](error-messages.md) has an example of each.

## Warnings

mermaid's `parse` returns warnings for a diagram it accepts, each with a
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
  including one a newer mermaid adds; a malformed one (`mermaid/foo`) is a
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
  `packages/core/src/mermaid-backend.ts`. Where mermaid reported every line a
  rule reported, the rule was removed and the warning is the report: see
  [Removed rules](semantic-rules.md#removed-rules).
- **Two codes are errors by default.** `mermaid/VENN_EMPTY` and
  `mermaid/EVENTMODELING_UNKNOWN_SOURCE` each name a defect that was an
  `error` rule of mermaid-lint's own before mermaid reported it, so they
  still fail a run without `--strict`. Set the code to `"warn"` to lower one.
- **In every output and adapter.** `rules`, `strict`, `--no-semantic` and
  suppression directives apply to the codes. JSON, SARIF and the text output
  give the `mermaid/<CODE>` id; SARIF lists a rule for each code a result
  names, linked to `mermaid-warnings`' page; `mermaid-lint explain
  mermaid/<CODE>` explains `mermaid-warnings`. remark, textlint, the test
  runners and the VS Code extension show no rule id, so the id leads the
  message there.
- **markdownlint and the ESLint plugin** have a fixed list of rules, so their
  `mermaid-warnings` rule reports every code, with the code leading the
  message (`STYLE_UNKNOWN_NODE: Style applied ...`). In markdownlint a single
  code cannot be turned off (a directive naming it still works); the ESLint
  rule takes the codes to leave out as its `ignore` option. They also run one
  shared pass per file, and each of their rules reports its own findings. A
  rule that overlaps a warning runs in that pass only when it is registered
  (markdownlint) or on (ESLint), so with it left out or off the warning is
  kept and `mermaid-warnings` reports the defect, as the CLI reports it as
  `mermaid/<CODE>` with that rule `off`. With the rule on, it reports the
  defect once and the warning is left out.

### Where a rule and a warning meet

Most rules report what mermaid does not. These are the ones that share a
defect with a mermaid warning (checked on 13.0.0):

| Rule | mermaid's warning |
| --- | --- |
| `eventmodeling-invalid-flow` | `EVENTMODELING_INVALID_SOURCE`, on the same line: the rule's finding is the report |
| `gitgraph-duplicate-commit-id` | `GIT_DUPLICATE_ID`, on the same line: the rule's finding is the report |
| `pie-duplicate-label` | `PIE_DUPLICATE_SLICE`, on the same line: the rule's finding is the report |
| `radar-curve-length-mismatch` | `RADAR_CURVE_SKIPPED`, on the same line: the rule's finding is the report |
| `requirement-duplicate-name` | `REQUIREMENT_DUPLICATE` and `REQUIREMENT_SHARED_NAME`, on the same line: the rule's finding is the report |
| `venn-non-positive-size` | Reports a size of `0` alone; mermaid reports a negative size as `mermaid/VENN_INVALID_SIZE` |
| `sankey-non-positive-value` | Reports a value of `0` alone; mermaid reports a negative or blank value as `mermaid/SANKEY_INVALID_VALUE` |
| `radar-min-above-max` | Leaves a `min` equal to `max` to mermaid (`mermaid/RADAR_EMPTY_RANGE`) |
| `unclosed-acc-descr` | Leaves an xychart's unclosed `accDescr {` to mermaid (`mermaid/XYCHART_UNCLOSED_DESCRIPTION`) |

A zero is the one value `venn-non-positive-size` and
`sankey-non-positive-value` still report, because it is the one mermaid
accepts without a warning (every spelling: `0`, `-0`, `+0`, `00`, `0.0`; for
sankey also `0e0`, a quoted `"0"` and a decimal too small to hold).

Twelve rules were removed in 0.84.0 because mermaid rejects or reports their
defects itself, or draws them right; [Removed rules](semantic-rules.md#removed-rules)
lists each with what reports it now.

Two more things the rules take from how mermaid 13 reads a diagram:

- **Embedded diagrams.** A flowchart or state diagram's `mermaid <id> { ... }`
  block is checked as a diagram of its own type, at its lines in the file,
  and the host's rules read it as the node `<id>`; see
  [Semantic rules](semantic-rules.md).
- **Frontmatter below a comment.** mermaid reads front matter that only `%%`
  comments or blank lines precede, so such a diagram is an ordinary one and
  its own type's rules check it.

## Render check

`"render": true` in the config, or `--render` on the CLI, also renders every
diagram mermaid's `parse` accepts, as a renderer would. It is off by
default.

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
  `packages/core/src/mermaid-backend.ts`; found by rendering every rule's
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

The ESLint plugin cannot await, so it validates with mermaid's `renderSync`
instead of `parse`. `renderSync` always renders, so the path it must equal is
the async one with the [render check](#render-check) on.
`scripts/sync-probe.mjs` holds the two to each other on a wider corpus than
the parity fixtures: every Mermaid fence in mermaid's own syntax docs, plus
the corpus `scripts/lib/parity-corpus.mjs` builds (the fixtures, every block
in tracked Markdown, and their mutations). Both run on one mermaid, and a
difference in verdict, line, column, message or warnings is a disagreement.
The probe exits 1 on any; it has no list of known ones.

Last full run, on `mermaid@13.0.0` and the docs at that tag
(`packages/docs`, commit `4a84602`):

| Corpus | Bodies | Accepted | Rejected | Disagreements |
| --- | --- | --- | --- | --- |
| mermaid's syntax docs | 647 | 647 | 0 | 0 |
| Parity corpus | 8,161 | 1,916 | 6,245 | 0 |

The docs fence their examples as `mermaid-example`, which the extractor does
not read, so the probe reads that (and `mermaid-nocode`) as `mermaid`.

The first run on 13.0.0 found three disagreements, all embedded diagrams; see
[Embedded diagrams after `preload`](#embedded-diagrams-after-preload).

`packages/eslint/test/cli-parity.test.ts` holds the plugin itself to the
built CLI with the check on, and the weekly `mermaid-drift` workflow runs both
paths over the parity fixtures on the latest mermaid 13.x, so a release that
breaks `preload` or `renderSync` fails there.

### What differs from the CLI without the render check

The CLI's default is `parse` alone. The probe also counts the bodies the
synchronous path reads another way than `parse` alone does, without failing
on them. On the run above there were 69, all in the parity corpus, of two
kinds:

| Difference | Bodies | Diagram types |
| --- | --- | --- |
| `renderSync` rejects, `parse` accepts | 7 | gantt |
| A warning with no position, which only a render returns | 62 | gantt (34), flowchart (11), ER (4), state (4), usecase (3), mindmap (2), block, class, quadrant and requirement (1 each) |

- **The seven are gantt task defects**: a task with no start (`Task A : 20`),
  a trailing comma after a task's last field, too many fields. mermaid
  compiles gantt tasks when it renders, not when it parses. The difference
  holds on 13.0.0 and is pinned in `packages/core/test/validate-sync.test.ts`,
  which fails if a mermaid release changes either side.
- **The 62 are warnings such as `GANTT_UNKNOWN_TASK` and
  `STYLE_VALUE_DROPPED`**, reported at the diagram's first line.

So with the check off, ESLint reports these and the CLI does not; with it on,
the two agree.

To rerun it, build, clone the docs outside the repo, and pass the directory:

```sh
pnpm -r build
git clone --depth 1 --filter=blob:none --sparse \
  --branch mermaid@13.0.0 https://github.com/mermaid-js/mermaid <dir>
git -C <dir> sparse-checkout set packages/docs
pnpm probe:sync <dir>/packages/docs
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
- **Workaround.** `preloadMermaid` parses one small embedded diagram after
  preloading. `validate-sync.test.ts` and `lint-document-sync.test.ts`
  hold an embedded diagram on the synchronous path to the async path (inner
  rule findings, inner warnings and a folded block, in `.mmd` and Markdown),
  and `validate-sync.test.ts` pins the upstream behaviour too: a fresh
  instance, preloaded without that parse, still rejects one. When that pin
  fails, a mermaid release loads the pass on `preload`, and the warm-up
  parse can go.
- **If the warm-up parse fails**, the failure is ignored and `preload` still
  succeeds. A diagram with a block then reports mermaid's "not loaded" error,
  as an error directives cannot suppress; it never passes unchecked.
- **Not settled:** whether this is a gap in mermaid's `preload` or intended
  (mermaid's error points at `prepare()`, which loads what one text needs).
  The warm-up parse is the workaround mermaid's maintainers confirm
  ([#435](https://github.com/jasonworden/mermaid-lint/issues/435)).

## Limits

- **13.x from 13.0.0 only.** A project mermaid of any other major, or a 13
  prerelease (`13.0.0-beta.6`), is a config error. So is a mermaid 13 build
  that does not export `createMermaid`; it is never a silent fallback.
- **The ESLint plugin always renders.** Its `preload()` loads the bundled
  mermaid by default; with `mermaid: "project"` it loads the project's, under
  the same version rules as every other integration. Its synchronous path
  always renders, so it differs from the CLI without the
  [render check](#render-check) in the two ways under
  [What differs from the CLI without the render check](#what-differs-from-the-cli-without-the-render-check).
  What it took to leave its beta (up to 0.85.0) is in
  [ESLint plugin design](eslint-plugin-design.md#leaving-the-beta).
- **The browser entry uses the bundled mermaid.** The
  [playground](https://mermaidlint.com/playground/) and
  `@mermaid-lint/core/browser` have no project to resolve one from.
- **mermaid's warnings with no position are reported only with the
  [render check](#render-check)**, and then at the diagram's first line,
  not at what they are about.
