# @mermaid-lint/markdownlint

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

[markdownlint](https://github.com/DavidAnson/markdownlint) **async custom rules** that validate Mermaid diagrams as part of your existing markdownlint run — in CI, on the command line, and inline in VS Code. Uses the official `mermaid.parse()` API, so it catches real syntax errors, not just missing diagram-type keywords — plus opt-in semantic checks (self-loops, duplicate ids, orphan nodes, …).

**[Full docs and examples →](https://mermaidlint.com)**

## Install

```bash
npm install --save-dev @mermaid-lint/markdownlint markdownlint-cli2
```

## CLI / CI usage

The package exports **one rule per check** (mirroring how markdownlint's own
built-in rules work). The default export is the **`recommended`** bundle, so the
zero-config string form registers a sensible set:

```js
// .markdownlint-cli2.mjs
export default {
  config: { default: true },
  customRules: ['@mermaid-lint/markdownlint'],
};
```

Run it: `npx markdownlint-cli2 "**/*.md"`.

Use **`markdownlint-cli2 >= 0.17.0`** — earlier versions bundle a `markdownlint` older than `0.37`, which predates async custom rules, so the rules are **silently skipped** (zero errors reported).

## Rules

Each check is its own markdownlint rule, named after the underlying
[`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core) rule id
as `mermaid-<rule-id>`. One rule is the exception: core's `mermaid-warnings`,
which already starts with `mermaid-`, keeps its name rather than become
`mermaid-mermaid-warnings`.

| Rule name | What it flags | In `recommended`? |
| --- | --- | --- |
| `mermaid-syntax` | Diagram fails to parse (won't render) | ✅ |
| `mermaid-duplicate-ids` | Node id reused with a conflicting label | ✅ |
| `mermaid-prefer-flowchart` | Legacy `graph` keyword instead of `flowchart` | ✅ |
| `mermaid-require-direction` | Diagram has no explicit direction | ✅ |
| `mermaid-no-experimental` | Experimental diagram type with unstable syntax | ✅ |
| `mermaid-no-duplicate-edges` | The same edge is defined more than once | ✅ |
| `mermaid-no-self-loop` | A node has an edge to itself | ✅ |
| `mermaid-no-empty-labels` | A node has an empty label | ✅ |
| `mermaid-no-duplicate-node-declarations` | A node is declared more than once with the same label | ✅ |
| `mermaid-no-activate-without-deactivate` | Sequence activation without a matching deactivation | ✅ |
| `mermaid-sequence-duplicate-participant` | A sequence participant is declared more than once | ✅ |
| `mermaid-class-duplicate-class` | A class is declared more than once | ✅ |
| `mermaid-no-duplicate-methods` | A class declares a duplicate method | ✅ |
| `mermaid-state-duplicate-state` | A state is declared more than once | ✅ |
| `mermaid-journey-task-without-actor` | A journey task has no actor | ✅ |
| `mermaid-quadrant-missing-x-axis` | A quadrantChart has no x-axis label | ✅ |
| `mermaid-quadrant-missing-y-axis` | A quadrantChart has no y-axis label | ✅ |
| `mermaid-no-orphan-nodes` | A node is declared but never connected | — (`all` only) |
| `mermaid-prefer-explicit-participants` | Sequence participant used before being declared | — (`all` only) |
| `mermaid-frontmatter-must-be-first` | Frontmatter below a comment or blank line, which mermaid 12 does not read | — (`all` only; see below) |
| `mermaid-venn-no-sets` and the six others mermaid 13 reports itself | A defect mermaid 13 reports itself: the rule reports on mermaid 12, `mermaid-warnings` on 13 (see below) | ✅ |
| `mermaid-warnings` | A warning mermaid 13 returns for a diagram it parses (see [below](#mermaid-warnings-and-the-shared-pass)) | ✅ |
| `mermaid-format` | Diagram `mermaid-lint fmt` would change (report-only; see [below](#reporting-unformatted-diagrams-mermaid-format)) | — (`all` only) |

**Granularity comes from which rules you register**, not from a config map —
markdownlint has no severity levels, so a rule simply reports (as an error) when
it's registered and enabled.

`recommended` follows core's defaults on mermaid 13, the version the CLI
bundles. So it leaves out `mermaid-frontmatter-must-be-first`, a portability
check that is `off` by default on mermaid 13, which reads frontmatter wherever
it sits. A project on mermaid 12, or one whose diagrams must still render
there, registers `mermaid.rules['frontmatter-must-be-first']` itself (or uses
`all`); registered, it reports on mermaid 13 too. The seven rules mermaid 13
reports itself are the other exception: they are `off` by default on 13 and
still in `recommended`, because on mermaid 12 nothing else reports their
defects (see [below](#mermaid-warnings-and-the-shared-pass)).

Which mermaid validates is known only when a rule runs (its `mermaid`
setting and the project's installed `mermaid` are read then), not when the
rules are registered, so `recommended` is one fixed list for both majors.
Each rule that runs on one major only (the ZenUML rules on 13, three rules
whose defect mermaid 13 rejects itself on 12) is in it and reports nothing on
the other major.

### `mermaid-warnings` and the shared pass

Every registered rule reads one validation pass per document, and each rule
reports only its own findings. Core leaves a mermaid warning out where one of
its own rules reports the same defect on the same line (a repeated pie label
is both mermaid's `PIE_DUPLICATE_SLICE` and `pie-duplicate-label`), so the
defect is reported once. In that pass such a rule runs only when it is
registered and enabled: register `mermaid-warnings` but not
`mermaid-pie-duplicate-label`, and `mermaid-warnings` reports the defect as
`PIE_DUPLICATE_SLICE`, as the CLI does with `pie-duplicate-label` `off`;
register both, and `mermaid-pie-duplicate-label` reports it. The pairs are
`MERMAID_WARNING_OVERLAPS` in `packages/core/src/validate13.ts`.

The seven rules mermaid 13 reports in their place are the exception: the
shared pass leaves them at core's default, `off` on mermaid 13 and on with
mermaid 12, so on mermaid 13 `mermaid-warnings` reports each of their defects
once, under `recommended` and `all` alike, and the rule itself reports
nothing, even when registered. markdownlint does not tell a rule which others
are registered. Keep `mermaid-warnings` registered to see those defects. See
[Rules mermaid 13 reports in their place](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-13.md#rules-mermaid-13-reports-in-their-place).

### One rule for every mermaid warning code

The CLI and core report each mermaid 13 warning under its own id,
`mermaid/` and mermaid's code (`mermaid/STYLE_UNKNOWN_NODE`), and their
`rules` map can set one code apart from the rest. markdownlint's rules are a
fixed list, so here `mermaid-warnings` reports every code, once per defect,
with the code leading the detail:

```text
docs/flow.md:6 mermaid-warnings ... [STYLE_UNKNOWN_NODE: Style applied to unknown node "pay". ...]
```

A warning that points elsewhere too (where a repeated name was first
declared, say) has each such place written after the detail, as
`(line N: ...)`, `N` a line of the file.

Turning a single code off is a CLI and core config feature that is not
available here. A suppression directive naming the code
(`%% mermaid-lint-disable-next-line mermaid/STYLE_UNKNOWN_NODE: reason`)
still works, as does one naming `mermaid-warnings`.

## Choosing which rules to run

To enable every check, including the higher-false-positive `no-orphan-nodes`
and `prefer-explicit-participants`, spread the `all` bundle:

```js
// .markdownlint-cli2.mjs
// A namespace import: `all`, `recommended` and `rules` are named exports (the
// default export is the recommended array).
import * as mermaid from '@mermaid-lint/markdownlint';

export default {
  config: { default: true },
  customRules: [
    ...mermaid.all,        // every check, including the off-by-default ones
    // ...mermaid.recommended  // the default-on set (same as the string form)
    // mermaid.rules.syntax, mermaid.rules['no-self-loop']  // cherry-pick
  ],
};
```

Exports: the **default** export (= `recommended`), plus named `recommended`,
`all`, and `rules` (a map keyed by `syntax`, `format` and each core rule id,
e.g. `rules.syntax`, `rules.format`, `rules['no-self-loop']`).

## Disabling a rule

Standard markdownlint config — by name, globally or inline:

```js
export default {
  customRules: [/* ...mermaid.all */],
  config: {
    'mermaid-no-self-loop': false, // turn one check off
  },
};
```

```md
<!-- markdownlint-disable mermaid-no-orphan-nodes -->
```

## Configuration: fences

Each rule accepts an optional `fences` array (which CommonMark fence markers to
recognize); invalid values fall back to the default of both backtick and tilde:

```js
export default {
  customRules: ['@mermaid-lint/markdownlint'],
  config: {
    'mermaid-syntax': { fences: ['backtick'] }, // ignore ~~~mermaid fences
  },
};
```

## Configuration: mermaid

By default a diagram the fast parser rejects is checked against the `mermaid`
this package ships. Each rule that reports from validation (all but
`mermaid-format`) also accepts `mermaid: 'project'`, which checks it against
the `mermaid` installed in the directory markdownlint runs from (the current
working directory), so a diagram is judged by the version your docs are
rendered with. The option is not read from `.mermaidlintrc`. Any value other
than `'bundled'` or `'project'` is an error (`mermaid-syntax: mermaid must be
"bundled" or "project", got: "Project"`), not a silent fall back to the bundled
copy. If no usable `mermaid` is found, linting fails with an error that says so.

The same rules accept `render: true`, the render check: each diagram mermaid
13 parses is also rendered, so what only a render rejects (a gantt task with
no start) is a `mermaid-syntax` error, and mermaid's warnings with no
position are reported by `mermaid-warnings` at the diagram's first line. It
is off by default, not read from `.mermaidlintrc`, and does nothing on
mermaid 12; a value that is not a boolean is an error. Set it on every rule
you register, as with `mermaid`. See
[Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-13.md#render-check).

Set it on every rule you register, so they all judge with the project's copy:

```js
// .markdownlint-cli2.mjs
import mermaid from '@mermaid-lint/markdownlint';

export default {
  customRules: ['@mermaid-lint/markdownlint'],
  config: {
    default: true,
    // { 'mermaid-syntax': { mermaid: 'project' }, 'mermaid-duplicate-ids': ... }
    ...Object.fromEntries(
      mermaid.map((rule) => [rule.names[0], { mermaid: 'project' }]),
    ),
  },
};
```

The option is per rule: a rule without it validates against the bundled copy,
so setting it only on `mermaid-syntax` leaves the semantic rules running a
second, bundled validation of the same file. (Use `mermaid.all` in place of
`mermaid` above if you register every rule.)

## Reporting unformatted diagrams (`mermaid-format`)

`mermaid-format` reports each Mermaid block that
[`mermaid-lint fmt`](https://www.npmjs.com/package/@mermaid-lint/cli) would
change, once, at the block's opening fence. It is off by default: it is not in
`recommended`, so register it on its own or through `all`:

```js
// .markdownlint-cli2.mjs
import * as mermaid from '@mermaid-lint/markdownlint';

export default {
  customRules: [...mermaid.recommended, mermaid.rules.format],
  config: {
    'mermaid-format': { indent: 2 }, // match your .mermaidlintrc fmt.indent
  },
};
```

It asks core's formatter whether a block would change, so a diagram `fmt`
leaves alone (a type it does not lay out, or one it declines, such as a block
whose `end`s do not balance) is never reported. `indent` is one level of
indentation, 1 to 8 spaces or `"tab"` (default 4, as in `fmt`); the rule does
not read `.mermaidlintrc`, so set it to the same `fmt.indent`. An invalid
`indent` is an error rather than a fallback. It also takes `fences`, as every
rule does.

**Report only.** It never offers a fix, so `markdownlint-cli2 --fix` leaves the
diagram as it is: formatting can change a block's line count, and
markdownlint's fixer maps fixes line by line. Run `mermaid-lint fmt` to lay the
diagram out.

## Autofix (`--fix`)

The rules plug into markdownlint's native autofix, so `markdownlint-cli2 --fix`
corrects mechanical mistakes inside your Mermaid blocks alongside your other
Markdown fixes:

```bash
npx markdownlint-cli2 --fix "**/*.md"
```

It applies the same meaning-preserving corrections as the CLI's `--fix`.
`mermaid-syntax` offers the syntax fixes:

- normalize flowchart/graph arrows (`->` → `-->`)
- insert a missing sequence-message colon (`A->>B msg` → `A->>B: msg`)

Five semantic rules offer a fix on their own finding, so each applies only
when that rule is registered and enabled, and never on a line a suppression
directive covers for it:

- `mermaid-state-truncated-text`: put a space after a state note's `:`
  (`note left of A:text` → `note left of A: text`), which mermaid would
  otherwise cut
- `mermaid-gantt-ignored-exclude`: rewrite a gantt `excludes` word mermaid
  ignores that can mean one day only (`excludes weekend` → `excludes weekends`,
  `sat` → `saturday`)
- `mermaid-keyword-case-ignored`: rewrite the case of a word mermaid reads in
  one case only (`%%{INIT:` → `%%{init:`, `xychart Horizontal` → `xychart horizontal`)
- `mermaid-sequence-link-label-cut`: put the `@` into a sequence `link`
  (`link A: Docs https://x.io` → `link A: Docs @ https://x.io`)
- `mermaid-quadrant-color-without-hash`: put the `#` into a quadrant colour
  (`color: f00` → `color: #f00`), which mermaid 12 does not draw; it runs only
  on a project on mermaid 12, as the rule does

Other semantic checks (self-loops, duplicate ids, …) are reported but never
auto-changed, and closing an unclosed fence stays CLI-only (use
[`mermaid-lint --fix`](https://www.npmjs.com/package/@mermaid-lint/cli)).

## VS Code (inline squiggles, no separate extension)

Install the [markdownlint extension](https://marketplace.visualstudio.com/items?itemName=DavidAnson.vscode-markdownlint) (**v0.50+**; it bundles a recent `markdownlint-cli2`, so async rules run), add this package to your workspace (`npm i -D @mermaid-lint/markdownlint`), then in `.vscode/settings.json`:

```json
{
  "markdownlint.customRules": ["./node_modules/@mermaid-lint/markdownlint"]
}
```

You must **trust the workspace** — the extension blocks custom-rule JavaScript in untrusted workspaces. Invalid ` ```mermaid ` blocks in `.md` files then get inline diagnostics as you type. (`.mmd` files are not covered — see [What this covers](#what-this-covers).)

## What this covers

| Surface | Supported | Notes |
| --- | --- | --- |
| ` ```mermaid ` blocks in Markdown (`.md`, `.markdown`, …) | ✅ | CLI, CI, and in-editor squiggles |
| Standalone `.mmd` files | ❌ | markdownlint only processes Markdown; it never invokes the rules on `.mmd`. Use the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode) for `.mmd` coverage in the editor. |
| Zero-config editor setup | ❌ | Requires the [VS Code steps above](#vs-code-inline-squiggles-no-separate-extension) (npm install + setting + workspace trust). |
| Autofix via `markdownlint-cli2 --fix` | ✅ | `mermaid-syntax` corrects arrows and missing colons; five semantic rules fix their own findings (a state note's colon, gantt `excludes` words, keyword case, a sequence `link`'s `@`, a quadrant colour's `#` on mermaid 12) when registered; other semantic rules never autofix. |
| Unformatted diagrams | ✅ (opt-in) | `mermaid-format` reports each diagram `mermaid-lint fmt` would change. It is in `all`, not `recommended`, and never fixes; see [Reporting unformatted diagrams](#reporting-unformatted-diagrams-mermaid-format). |

Requires `markdownlint >= 0.37.0` for async custom rule support. Validation is delegated to [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core).
