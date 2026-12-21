# Changelog

## 0.21.0

- A `.mermaid` file is one whole diagram, as a `.mmd` file is: it is linted
  as you type, gets quick fixes and Format Document, and opens with the
  `mermaid` language. Before, it was linted only when another extension had
  given it that language, and never otherwise.

## 0.20.0

- New rules for input mermaid accepts and then draws wrong or drops:
  `direction-text-drops-line`, `unclosed-acc-descr`,
  `trailing-comment-drawn`, `state-truncated-text`, `gantt-ignored-exclude`,
  `keyword-case-ignored`, `sequence-link-label-cut`,
  `node-in-two-containers`, `undefined-target`,
  `gantt-date-format-replaced`, `setting-replaced`, `radar-min-above-max`,
  `block-labelled-edge-start` and, on mermaid 12,
  `quadrant-color-without-hash`.
- Five of them have a quick fix. A quick fix for a rule is offered only
  where that rule reports: not when the rule is off, and not on a line a
  directive suppresses.
- A diagram whose keyword is written without `-beta` (`xychart`, `sankey`,
  `architecture`, ...) gets the same rules as the `-beta` spelling, and
  `no-experimental` no longer flags it.
- Quick fixes run inside an embedded diagram with that diagram's own fixes;
  a flowchart fix no longer rewrites an embedded sequence diagram's arrows.

## 0.19.0

- Each mermaid 13 warning now has its own id, `mermaid/<CODE>`
  (`mermaid/STYLE_UNKNOWN_NODE`), and each occurrence of a defect is its own
  diagnostic at its own line. Set a severity per code in `rules`, or use
  `mermaid-warnings` as the switch for all of them.
- Seven rules are off by default on mermaid 13, because mermaid 13 reports
  the same defects itself: `venn-no-sets`, `venn-duplicate-set`,
  `venn-duplicate-union`, `wardley-undefined-component`,
  `eventmodeling-undefined-frame`, `requirement-undefined-reference` and
  `railroad-duplicate-rule`. The defects are still reported, under mermaid's
  code.
- A warning that points at a second place (where an id was first declared,
  say) shows it as related information.
- New setting in the mermaid-lint config, `"render": true`: also render each
  diagram that parses, which finds defects mermaid only reports when it
  draws (a gantt task with no start, a `style` property it drops). Off by
  default.
- New rules for input mermaid accepts and then draws wrong:
  `agentflow-node-shares-flow-id`, `yaml-folded-line-break`,
  `zenuml-redeclared-participant` and `zenuml-participant-in-two-groups`.
  `timeline-empty-event` now says when a trailing `:` swallows the next line.
- A diagram's diagnostics are in line order, and an embedded diagram opened
  after a `;` is checked.

## 0.18.0

- Diagrams are now validated with mermaid 13, the version the extension
  bundles. Error messages are mermaid 13's own, positions are the ones it
  reports, and a few diagrams get a different verdict than on mermaid 12.
- mermaid 13's own warnings (a `style` naming a node that does not exist, a
  duplicate commit id) show as the new `mermaid-warnings` rule, unless one of
  the existing rules already reports the same line.
- Rules follow the mermaid that validates: three rules whose defect mermaid 13
  rejects itself run on mermaid 12 only, and `frontmatter-must-be-first` is
  off by default on mermaid 13, which reads frontmatter wherever it is. Turn
  it on in `rules` if the diagram must also render on an older mermaid.
- New checks for diagrams mermaid 13 adds: ZenUML gets `zenuml-late-alias`
  and `zenuml-empty-group`, and a flowchart or state diagram's embedded
  diagram (`mermaid <id> { ... }`) is checked with its own type's rules at
  its lines, plus `embedded-config-ignored` for a config setting the embedded
  diagram drops.
- A workspace that renders with mermaid 12 can keep linting with it: install
  mermaid 12 in the project and set `"mermaid": "project"` in the mermaid-lint
  config (in a trusted workspace). A mermaid 13 prerelease is refused. The
  quick-fix for mechanical syntax errors works on both.

## 0.17.0

- A `mermaid` fence quoted inside another fence (a four-backtick block showing
  Markdown, say) is no longer linted, fixed or formatted: it is content of
  that block, as Markdown renders it.
- A fence of any language left open above a `mermaid` fence is now an error at
  that fence. The diagram below it has become part of the block, so it does
  not render. A fence that quotes a diagram properly (a longer fence, or the
  other fence character) is not reported.
- A `<!-- mermaid-lint-disable-file -->` comment after a fence closed at a
  different indent than it opened is no longer mistaken for a documentation
  example.

## 0.16.1

- New extension icon: a duster whose two swept heads make a mermaid tail,
  redrawn as a vector so it stays sharp at small sizes.

## 0.16.0

- Honor `"mermaid": "project"` in the mermaid-lint config: a diagram the fast
  parser rejects is judged by the `mermaid` installed next to the config
  instead of the bundled copy. Like a JavaScript config, this runs project
  code, so it applies only in a trusted workspace and only when the config
  file and the resolved `mermaid` are inside the workspace folder; otherwise
  the extension uses the bundled copy with a warning.
- JavaScript configs (`mermaid-lint.config.js` and the like) are no longer run
  in an untrusted workspace, from outside the workspace folder (a config found
  in a parent directory, say), or for a file that is not in any workspace
  folder. The extension uses the defaults instead and shows a warning saying
  which config it skipped. JSON and YAML configs, and `package.json`'s
  `mermaidLint` key, load as before.
- An invalid value for any config setting (`mermaid`, `format`, `fences`,
  `rules`, `fmt`, …) now shows one `mermaid-lint config error: …` diagnostic
  on line 1, in place of the file's other findings, as the CLI stops with a
  config error. Previously the extension linted with the invalid value. The
  diagnostic appears only on `.mmd` files and on Markdown files that contain
  at least one Mermaid block (a ```` ```mermaid ```` or `~~~mermaid` fence);
  a Markdown file with no diagram gets none.

## 0.15.1

- The quick-fix (*Fix auto-fixable Mermaid issues*) now follows the
  mermaid-lint config's `fences`, as diagnostics, formatting and
  `mermaid-lint --fix` already did. With `fences: ["backtick"]` it no longer
  rewrites a `~~~mermaid` block the linter ignores, and under the default
  config it is now offered for files whose diagrams use `~~~mermaid` (or
  `` ``` mermaid `` with a space), which it previously skipped.

## 0.15.0

- Format Mermaid from the editor, with the same layout as `mermaid-lint fmt`
  (whitespace only). Format Document, Format Selection, and format on save
  work on `.mmd` files. In Markdown, the new **Mermaid Lint: Format Mermaid
  diagrams in this file** command formats only the diagrams, whatever
  formatter Markdown uses; turn on `mermaidLint.format.markdown` to register
  the extension as a Markdown formatter too (off by default, so it never
  competes with one you already use). Indentation comes from `fmt.indent` in
  the mermaid-lint config file, so the editor agrees with
  `mermaid-lint fmt --check`.

## 0.14.0

- New diagnostic: a `<!-- mermaid-lint-disable-file -->` (or `-disable-file
  <rule>`) comment that suppressed nothing anywhere in the document is now
  flagged `suppression-unused`, the same as a stale body-scope `%%` directive
  already was. Previously a file-scope suppression could outlive the problem
  it was added for with no warning.
- Requires VS Code 1.101 or newer (was 1.85). The extension runs on the
  Node.js that VS Code bundles, and the bundled mermaid needs Node.js 22.12+;
  1.101 is the first release whose extension host runs Node.js 22.
- Ships `@mermaid-lint/core` 0.55.1 (mermaid 12.4.1): adds the diagram types
  released since 0.13.0 — `usecase-beta`, `agentflow`, venn, ishikawa,
  wardley, treeView, eventmodeling, swimlane, railroad, and cynefin — and
  closes several cases where the fast parser accepted diagrams mermaid
  rejects, including parenthesized values such as `rgb()` in flowchart
  styles.
- Semantic checks: swimlane and agentflow diagrams get the flowchart node
  and edge rules, a new `railroad-duplicate-rule` flags a railroad rule
  defined twice, and `usecase-beta` syntax errors read in plain words.
  Fixes false positives on typed requirement keywords, on frontmatter read
  as diagram content, and on `click … call callback()` lines.

## 0.13.0

- Honor the `rules` key from the project's mermaid-lint config file: the editor
  now applies per-rule severity (and can enable off-by-default rules such as
  `no-orphan-nodes`) exactly like the CLI, instead of silently ignoring it.

## 0.11.2

- Marketplace icon: brighter (whitened) brush strokes so the crossed makeup
  brushes read clearly against the red mermaid tail.
- Docs: accurate supported-file description (Markdown `.md`/`.markdown` fenced
  blocks and standalone `.mmd`); Marketplace + Open VSX install badges; release
  runbook in `PUBLISHING.md`.

## 0.11.1

- Added the Marketplace/Open VSX listing icon.

## 0.11.0

- Initial release: live Mermaid validation for `.md` fenced blocks and `.mmd`
  files — inline diagnostics, hover messages, Problems-panel entries, debounced
  on-type validation, project config-file support, and quick-fix code actions
  backed by mermaid-lint's `--fix`.
