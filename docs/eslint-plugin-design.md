# ESLint plugin design

How `@mermaid-lint/eslint-plugin` is built, and why. It records each decision
with the alternative that was turned down, so the reasoning can be checked and
revisited. For setup and options, see the
[package README](../packages/eslint/README.md).

## The problem

ESLint runs rules synchronously. A rule visits a tree and reports; it cannot
await. Until mermaid 13, validating a diagram with mermaid itself was
asynchronous at every step:

- mermaid 12's `parse` was async and needed a DOM, which in Node meant jsdom.
- The fast Rust parser mermaid-lint then ran in front of it
  ([merman](https://github.com/Latias94/merman)) started asynchronously, as
  WASM does.

So the ESLint adapter was the one integration mermaid-lint could
not ship ([#39](https://github.com/jasonworden/mermaid-lint/issues/39)), as
[Parsing vs. linting](parsing-vs-linting.md) explains. The ways around it each
gave something up:

| Approach | What it costs |
|---|---|
| A separate synchronous parser, written for the linter | The verdict is that parser's, not mermaid's. It has to track every mermaid release, and can accept what mermaid rejects. |
| A worker thread with a blocking wait | Worked with mermaid 12, but each ESLint process paid for a worker, jsdom and a message hop per diagram. |
| Wait for ESLint async rules ([eslint/rfcs#159](https://github.com/eslint/rfcs/pull/159)) | Nothing ships until the RFC lands and releases. |

## What mermaid 13 changes

mermaid 13 needs no DOM, and it splits loading from work. After an async
`preload()` of diagram types and themes, `renderSync()` validates a diagram
synchronously and throws the same located error `parse()` rejects with.

An ESLint flat config is an ES module, so it can `await`. That is the whole
design: do the one async step in the config, then everything a rule does is
synchronous.

```js
await mermaidLint.preload();   // async, once per process
export default [ /* ... */ ];  // rules run synchronously after this
```

```mermaid
flowchart TD
    accTitle: How one file is linted
    accDescr: The config preloads mermaid 13 once. Each file then takes one synchronous pass through core, and every enabled rule reports from that cached result.
    config["eslint.config.mjs<br/>await preload()"] --> handle["mermaid 13, every type<br/>and theme loaded"]
    file["a .mmd or Markdown file"] --> first["first enabled rule to run"]
    first --> pass["core: lintDocumentSync<br/>one pass, cached per file"]
    handle --> pass
    pass --> rules["each rule reports the<br/>findings with its own id"]
```

## Decisions

### 1. mermaid gives the verdict

The plugin validates with mermaid 13 itself: by default the copy
`@mermaid-lint/core` bundles, the same one the CLI and every other adapter
use, so a project needs no `mermaid` of its own and ESLint agrees with the
CLI. With `preload({ mermaid: "project" })` it uses the mermaid the project
installs, the one its site or docs render with, and "ESLint passes" then means
"my mermaid accepts it". A linter-owned parser can be faster to start, but it
answers a different question, and the two drift apart with every mermaid
release.

*Cost:* none since 0.84.0, when mermaid 13 became the only major every
integration lints with. Before that the plugin was the one integration that
could not lint a project on mermaid 12.

### 2. A transport over core, with no logic of its own

Every mermaid-lint integration is a thin adapter over `@mermaid-lint/core`,
and this one is too. Core gained a synchronous twin of its document linter,
`lintDocumentSync`, for a preloaded mermaid 13. The twin shares every step
with the async path except the parser call, and tests hold the two equal on
the same input. The plugin has no extraction, validation or rule code.

*Why:* a second implementation is a second set of bugs. The plugin's tests
compare ESLint's output with the built CLI's, line by line.

### 3. Rules on `@eslint/markdown`'s language, not its processor

`@eslint/markdown` can hand Markdown to other plugins in two ways.

| | Processor | Language (chosen) |
|---|---|---|
| What a rule sees | One fence at a time, as a virtual file | The whole document |
| Markdown prose rules in the same run | No | Yes |
| File-scope directives, document-level findings | Cannot work | Work |
| Positions | Mapped back by the processor | Core's own, as in the CLI |

In language mode a rule visits the document once and gives core the full
text. Core extracts the fences itself, so the result is the CLI's: the same
fences, positions, file-scope suppression directives, unclosed-fence errors
and document-level findings.

*Cost:* the plugin reads the Markdown the way core does, not the way the
Markdown parser does. Core does not read fences inside a blockquote, or fences
tagged `mmd`, so neither does the plugin. That is one behavior across every
mermaid-lint tool, and the place to change it is core.

The plugin's own language, which exists for `.mmd` and `.mermaid` files, also accepts a
processor's virtual files. A project that lints JavaScript fences with the
processor still gets its mermaid fences linted, with the limits the
[README](../packages/eslint/README.md#processor-mode-and-its-limits) lists.

### 4. One pass per file, one ESLint rule per check

Each check is its own ESLint rule (`mermaid-lint/syntax`,
`mermaid-lint/no-self-loop`, and so on), so severity is set the way ESLint
users expect. Running core once per rule would multiply the work, so the first
rule to reach a file runs one pass and caches the diagnostics on that file's
source code object. Every rule then reports only the findings with its own id.

Each rule also registers only the listener its file's language can call.
ESLint pays for every registered listener on every file, and with about a
hundred rules that was the one measurable waste in the plugin.

### 5. A syntax error is a rule, not a parse failure

The plugin's language always "parses": it wraps the text in one node and
never calls mermaid. Syntax is reported by the `syntax` rule.

*Why:* ESLint treats a language's parse failure as fatal. It cannot be turned
off, downgraded or suppressed, and it stops every other rule on that file, so
a diagram with a syntax error would get no semantic findings.

### 6. Never a pass because something was not loaded

A linter that silently checks nothing is worse than one that fails. Every
path where mermaid is not ready is an error:

| Situation | Result |
|---|---|
| `preload()` never called, `.mmd` file | Fatal parse error on the file |
| `preload()` never called, Markdown | The run stops with a config error |
| `mermaid: "project"`, and the project has mermaid 12, a 13 prerelease, or none | `preload()` rejects; ESLint cannot load the config |
| `mermaid` set to anything but `"bundled"` or `"project"` | `preload()` throws |
| mermaid reports a type or theme it had not loaded | An error on the diagram that directives cannot suppress |

The Markdown case throws, where a reported message would seem friendlier. A
message takes the severity of whichever rule reports it, so a config with only
warning-level rules would exit 0 with nothing checked.

The same rule shaped the processor path. `@eslint/markdown` turns an
`<!-- eslint-disable ... -->` comment above a fence into comment lines at the
top of the virtual file, and drops any message reported on them. The plugin
strips those lines and shifts positions, so an error can never land where it
would be discarded.

### 7. Fast enough to leave on

Speed is pinned by tests that count calls, not by timings that flake:

- one `preload()` per process, shared by concurrent callers;
- one mermaid call per diagram, however many rules are on;
- no mermaid call for a Markdown file with no mermaid fence.

Measured numbers are in [Performance](performance.md#eslint-plugin). In short:
about 210 ms to preload, once, and about 60 ms for a 241-file corpus, most of
it ESLint's own work.

## Checking the synchronous path against mermaid

`renderSync` is not `parse`, so the plugin could disagree with the CLI. A
probe compares the two on every diagram in mermaid's own syntax docs and on a
generated corpus of valid and broken diagrams: 8,808 bodies at the last run,
on mermaid 13.0.0. `renderSync` always renders, so the probe holds it to the
CLI's path with the render check on, and the two agreed on verdict, line,
column, message and warnings for every body. Against `parse` alone, the
CLI's default, 69 bodies differ: seven gantt diagrams with task defects that
mermaid only detects when it renders, which the plugin reports as errors, and
62 with a warning only a render returns.
[The synchronous path](mermaid-version.md#the-synchronous-path) has the
tables and the command to rerun it.

## What would change the design

- **A synchronous parse in mermaid.** `renderSync` draws an SVG the plugin
  throws away. `parse` alone takes about a quarter of the time. If mermaid
  exposes a public synchronous parse, the plugin should use it; a test already
  holds any such path to `parse` on every fixture.
- **ESLint async rules.** If the RFC ships, `preload()` can go, and the
  plugin can use the same validator as every
  other adapter. The rules, the config and the two entry points stay.

## Leaving the beta

The plugin was published as a prerelease (`@beta`) from 0.78.0 to 0.85.0,
because its synchronous path was newer than the CLI's and had been checked on
one mermaid release. "Held on more mermaid 13 releases" is not a test anyone
can run, so these were the conditions for leaving the beta, each one a check
in the repo. All four held, and 0.86.0 is its first stable release. They are
still checked:

| Condition | Check | Now |
| --- | --- | --- |
| The synchronous path equals the CLI's path with the render check on, with no exception | `pnpm probe:sync`, which exits 1 on any disagreement | 0 of 8,808 bodies on 13.0.0 |
| The plugin's own output equals the built CLI's | `packages/eslint/test/cli-parity.test.ts`, in `pnpm test` | Passes |
| A new mermaid 13.x that breaks `preload` or `renderSync` is caught without anyone looking | The weekly `mermaid-drift` workflow, which runs both paths on the latest 13.x | Passes on 13.0.0: 123 fixtures on both paths, none drifted |
| What differs from a CLI run without `--render` is written down, with counts | [What differs from the CLI without the render check](mermaid-version.md#what-differs-from-the-cli-without-the-render-check) | Two kinds, 69 bodies |

Two things upstream were once reasons to wait, and are settled: mermaid's
maintainers confirm that gantt tasks are compiled at render and that
`preload` does not load the embedded-diagram pass, and that the warm-up parse
is the way to load it
([#435](https://github.com/jasonworden/mermaid-lint/issues/435),
[#436](https://github.com/jasonworden/mermaid-lint/issues/436)). Neither is
expected to change, and each is pinned by a test that fails if it does.

Leaving the beta was a release change, made on its own: the package moved from
the `prereleases` list to the `stable` one in `release.yml`, and is published
under `latest` with the other packages, replacing the placeholder version that
reserved the name.

## Not in scope

MDX and formatting. `mermaid-lint fmt` and the
[Prettier plugin](../packages/prettier/README.md) format.

Fixes are in scope and are core's: `eslint --fix` writes the lines core's
fixer would write (`lineFixes`: every syntax fix of the diagram a fixable
syntax error is in, and a rule's own fix on its finding), so it agrees with
`mermaid-lint --fix`, which a test holds it to. mermaid reports one syntax
error per diagram, so a fix for that line alone would need one ESLint pass
per broken line, and ESLint stops after ten. A corrected line the fixer
would not write is an ESLint suggestion.
