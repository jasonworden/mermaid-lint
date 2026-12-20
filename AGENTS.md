# AGENTS.md

Orientation for AI agents and contributors. Keep changes consistent with what
CI runs, and follow the existing patterns in the package you're editing.

## What this is

`mermaid-lint` validates [Mermaid](https://mermaid.js.org/) diagrams embedded in
Markdown (and standalone `.mmd` files). It's a **pnpm workspace** monorepo: one
core engine plus thin adapters that plug it into different linters and editors.

Validation is **mermaid.js itself** (the authoritative parser): by default the
bundled **mermaid 13**, whose `parse` needs no DOM and gives the verdict and
the line/col. A project that installs mermaid 12 and sets `"mermaid":
"project"` runs the **legacy pipeline** instead, which is two-tier: a fast
Rust/WASM parser ([merman](https://github.com/Latias94/merman)) first, and on
any error mermaid 12 on jsdom. Separately, semantic checks flag diagrams that
parse but render wrong (e.g. duplicate node IDs) — these are *warnings*, opt-in
via `strict`. See [docs/parsing-vs-linting.md](docs/parsing-vs-linting.md) for
the why, and [docs/mermaid-13.md](docs/mermaid-13.md) for what differs between
the two.

## Packages

| Package | What it is |
|---|---|
| `@mermaid-lint/core` | The engine: extraction, validation, semantic checks, discovery, config, autofix. Everything else depends on it. |
| `@mermaid-lint/cli` | `mermaid-lint` command — scans files / stdin, `--fix`, `--watch`, text, JSON, or SARIF output, `fmt` (whitespace-only layout: statements indented under the header and blocks by nesting in every type whose indentation mermaid ignores; mindmap, kanban, treeView, ishikawa, treemap, venn, eventmodeling, railroad, json and yaml left alone), `check` (lint then `fmt --check` in one pass, for CI and pre-commit), `fix` (`--fix` then `fmt`, written; CLI-only), and `doctor` (a read-only repo report). |
| `@mermaid-lint/markdownlint` | markdownlint async custom rules — one per check (`mermaid-syntax` + `mermaid-<rule-id>`); `recommended`/`all` bundles. `mermaid-syntax` also emits `fixInfo`, so `markdownlint-cli2 --fix` mechanically corrects blocks (arrows, missing colons) via core's `fixBlockBody`; a rule with a fix (`FIXABLE_RULE_IDS`) attaches its own to its own finding, and only when registered. |
| `@mermaid-lint/remark` | remark-lint plugin (`strict` + per-rule `rules` options). remark has no lint-fixer API, so autofix ships as a **separate transformer** `remarkMermaidFix` (mutates `Code` node values via core's `fixBlockBody`); takes effect on `remark --output`. |
| `@mermaid-lint/textlint` | textlint rule (`strict` + per-rule `rules` options); also a **fixer** (`{ linter, fixer }`), so `textlint --fix` mechanically corrects blocks via core's `fixBlockBody` (whole-node `replaceText`). |
| `@mermaid-lint/eslint-plugin` | ESLint plugin (`packages/eslint`), **a beta and mermaid 13 only**: one ESLint rule per check (`mermaid-lint/syntax` + `mermaid-lint/<rule-id>`), `configs.recommended`/`all`, a `mermaid` language for `.mmd`/`.mermaid`, and rules that read `@eslint/markdown`'s language for Markdown. The user's config awaits `preload()`, which loads core's bundled mermaid 13 (or the project's, with `mermaid: 'project'`); every rule after it validates synchronously with core's `lintDocumentSync`. Published as `<lockstep version>-beta.N` under the npm dist-tag `beta`. No autofix. |
| `@mermaid-lint/jest` / `@mermaid-lint/vitest` | Test-runner adapters: `defineMermaidTests` (with `strict`/`rules`) + `lintMermaidFiles`. |
| `@mermaid-lint/prettier-plugin` | Prettier 3 plugin (`packages/prettier`): declares a `mermaid` language (`.mmd`, alias `mermaid`), so Prettier's Markdown printer hands it every `mermaid` fence. A thin transport over core's `formatBlockBody` / `formatText`, like `fmt` and `format_mermaid`; reads the config as the MCP server does (JavaScript configs off unless `mermaidLintAllowJsConfig`). Tests hold it to the built CLI's `fmt`. |
| `@mermaid-lint/mcp` | MCP server (`mermaid-lint-mcp` bin, stdio) with `validate_mermaid`, `fix_mermaid`, `format_mermaid`, `tidy_mermaid` and `explain_rule` tools, rule-doc resources and a `tidy_diagram` prompt. A thin transport over core; see [MCP server](#mcp-server-packagesmcp) below. |
| `mermaid-lint-vscode` | VS Code extension — inline squiggles, hover, quick-fix; honors config `strict`/`semantic`/`rules`/`fences`. |

**`docs-site/` is not a package you publish.** It is a private Astro
[Starlight](https://starlight.astro.build) app that builds
[mermaidlint.com](https://mermaidlint.com) from the Markdown already
in the repo (`pnpm docs-site:dev`, `pnpm docs-site:build`; both need
`pnpm -r build` first). Its own rules are in
[docs-site/AGENTS.md](docs-site/AGENTS.md). Two of them bind changes outside
the site:

- **A new `docs/*.md`, package README or root-README `##` section needs a
  manifest entry.** Add it to `docs-site/src/content-sync/manifest.ts` as a
  page or to an exclude list; `docs-site/test/manifest.test.ts` (part of
  `pnpm test`) fails otherwise.
- **Source Markdown stays plain GFM.** No frontmatter, MDX or Starlight
  syntax: the same files render on GitHub and npm.

**Integrations are thin.** They extract Mermaid blocks from the host's AST (or
via core's extractor) and delegate to core's shared adapter —
`blockToDiagnostics(block)` / `lintMarkdown(path, text, opts)` in
`packages/core/src/markdown-adapter.ts` — which returns normalized `Diagnostic`
objects. When changing validation behavior, change it in core; the adapters
should stay lockstep. Note that `remark`/`textlint` rely on the host's own
CommonMark parser, while `cli`/`markdownlint`/`jest`/`vitest`/`vscode` use
core's `extractMermaidBlocks`. The ESLint plugin is the one synchronous
adapter: it calls core's `lintDocumentSync` on a preloaded mermaid 13 (see
[ESLint plugin](#eslint-plugin-packageseslint) below), with core's extractor
for Markdown. The Prettier plugin formats rather than lints:
it is handed each fence's body by Prettier's own Markdown printer and calls
core's formatter, never the lint adapter.

### Core source map (`packages/core/src/`)

- `extract.ts` / `fences.ts` — find Mermaid fenced blocks (CommonMark fences).
- `validate13.ts` — the mermaid 13 backend, **the default** (#229): core
  bundles mermaid 13, and `mermaid-source.ts` loads it (or a project's own 13
  under `"mermaid": "project"`). 13 needs no merman, jsdom, `preprocess.ts` or
  `explain/`, so **13-only logic stays in that file**; `validate.ts` holds one
  dispatch line to it. Its error message is mermaid's own `shortMessage`, on
  one line; `suggestion` and `fixable` come from `fixBlockBody` for the
  error's line. `validate13-hints.ts` adds what mermaid's error lacks and the
  diagram's text shows (`withHint`): the type a mistyped keyword was meant
  to be, a corrected line for a few common mistakes (never `fixable`), and
  where a missing `end` belongs. It keys on mermaid's error `code`, which
  the error also carries with the end of mermaid's range (`code`, `endLine`,
  `endCol`). Its text helpers are in `suggest.ts`, `shapes.ts` and
  `diagram-types.ts`, which read source text only and are shared with the
  legacy `explain/`: a hint for 13 goes in `validate13-hints.ts`, never in
  `explain/`. The warnings mermaid returns for a diagram that parses become
  findings there too (`mermaidWarningFindings`), one per defect, each with
  the id `mermaid/<CODE>` (`isMermaidWarningId` in `rules.ts`), an open set
  that `rules` and directives accept by pattern; `MERMAID_WARNING_OVERLAPS`
  drops one an own rule already reports on the same line. The rest of what a
  warning lists (where a name was first declared, and so on) goes on its
  findings as `related` (`assignContext`), body-relative, and
  `markdown-adapter.ts` maps it with the finding's own position. They belong to the
  rule `mermaid-warnings`, the switch for every code, which has metadata and
  an example pair like any other, but no module under `semantic/rules/`. An
  adapter with a fixed rule list (markdownlint, ESLint) reports every code
  through that rule. The opt-in render check (`render: true`, `--render`;
  always on for the synchronous path) also renders a diagram that parses,
  turning a render throw into the syntax error and placing warnings with no
  range at the diagram's first line (`rangelessWarnings`). User-facing notes are in
  [docs/mermaid-13.md](docs/mermaid-13.md).
- `validate.ts` + `merman.ts` — the entry points every caller uses, and the
  **legacy mermaid 12 pipeline** (WASM → mermaid 12 on jsdom, with
  `preprocess.ts` and `explain/`). It runs only for a project on mermaid 12
  (`"mermaid": "project"`), and merman only when that mermaid is exactly
  `LEGACY_TESTED_VERSION` (12.4.1). Core tests it against the dev-only alias
  `mermaid-12`; a test of that pipeline imports from `test/helpers/legacy.ts`,
  which defaults `mermaid` to a project on the real mermaid 12. It gets fixes,
  not features: don't grow it, and don't make the 13 path depend on it.
- `host.ts` — the platform's pieces of the validator (run merman, load
  mermaid, the filesystem), which `validate.ts` and the rules call instead of
  importing Node modules. Each entry registers one: `index.ts` imports
  `host-node.ts`, and `browser.ts` (`@mermaid-lint/core/browser`, used by the
  docs site's playground) imports `host-browser.ts`. With none registered,
  validation throws; it never falls back. **A module the browser entry reaches
  imports no Node builtin**: put Node-only code behind the host, or in a
  module only `index.ts` reaches. `test/browser-bundle.test.ts` fails
  otherwise. Core's tests import its internals directly, so `vitest.config.ts`
  registers the Node host as a setup file.
- `preprocess.ts` — legacy pipeline only: maps a line mermaid 12 reports back
  to its body line, undoing the whole-line deletions mermaid makes before
  parsing.
- `semantic/` — opt-in semantic warnings. `index.ts` is the entry point
  (`checkSemantics`); `registry.ts` holds the rule list, whose **order is the
  output order among findings at one position** (a block's findings are in
  line, then column, order: `inLineOrder`); `types.ts` and `helpers.ts` are
  shared internals; and
  `rules/<diagram>.ts` holds one diagram type's rules and its own helpers —
  nothing under `rules/` imports from a sibling, so a shared helper belongs in
  `helpers.ts`. A new rule goes in its diagram's module and gets appended to
  `registry.ts`; its tests go in the matching `test/semantic/<diagram>.test.ts`.
  `embedded.ts` finds mermaid 13's embedded diagrams (`mermaid <id> { ... }`
  in a flowchart or state diagram); `index.ts` reads the host with each block
  as its node and checks each inner diagram with its own type's rules
  (`ctx.embedded` set), at the host's lines.
- `rule-examples/` — each rule's example pair (`incorrect`, `correct`), one
  file per diagram type, named as the module under `semantic/rules/` that holds
  the rule. They are part of `explainRule`, so `mermaid-lint explain`, the MCP
  rule resources and the docs site's page per rule all show them. `index.ts`
  lists the groups in the order the rules index does; `RULE_GROUPS` in
  `rules.ts` is that list with each group's rule ids.
- `markdown-adapter.ts` — `blockToDiagnostics` / `lintMarkdown` / `lintDocument` (the shared API; `lintDocument` returns per-block plus document-level findings and is what the CLI uses).
- `rules.ts` — every rule's metadata, and `REMOVED_RULES`: the ids of rules
  that no longer exist, each with the release and the reason. **A change that
  deletes a rule adds its id there**, so a directive that names it keeps
  working for its other ids and says why (`Directive.removed`), and a config
  that names it gets a warning, not a silent no-op.
- `config.ts` — `.mermaidlintrc` / config-file loading (`findConfig` / `loadConfig`) and `validateConfig`, the one check of config values every integration shares.
- `fix.ts` — `--fix` autofixer. `fix-and-format.ts` — `fixAndFormat`, the two in order, for `mermaid-lint fix` and MCP `tidy_mermaid`. `format.ts` — `mermaid-lint fmt`: whitespace-only layout, free to change line counts, so never wired into the host fixers. `discover.ts` — file discovery. `type-detect.ts` — diagram-type sniffing.

### MCP server (`packages/mcp/`)

- **A transport over core, called in-process.** No validation logic of its
  own, and never a wrapper around the CLI; the reasons are in
  [packages/mcp/README.md](packages/mcp/README.md#why-it-calls-core-instead-of-running-the-cli).
- **Tools.** `validateMermaid` calls core's `lintDocument` and only splits the
  diagnostics by severity and lists the blocks. `fixMermaid` calls core's
  `fixText` exactly as `mermaid-lint --fix` does (same `fences`, same
  `.mmd`-or-Markdown mode) and returns the corrected text, the changed lines,
  and `validateMermaid`'s verdict on it; it writes nothing. `formatMermaid`
  calls core's `formatText` exactly as `mermaid-lint fmt` does (same `fences`,
  same mode, indent from the call, then the config's `fmt.indent`) and returns
  the whole text and `changed`, with no verdict; `validate_mermaid` reports
  whether that call would change anything as `formatted`. `tidyMermaid`
  calls core's `fixAndFormat`, the very function `mermaid-lint fix` calls
  (`fixText`, then `formatTextWithReport`; same `fences`, mode and indent),
  and returns the final text, `changed`, `changes` in input lines (as
  `formatMermaid`'s, the fixes included), `skipped`, and `validateMermaid`'s
  verdict on the text; it writes nothing, and it is a tool of its own rather
  than a flag on `fix_mermaid`, so each tool keeps one behavior. `explain_rule`
  returns core's `explainRule` data for one rule id, or every rule when given
  none. Tests hold the tools to the built CLI's output.
- **Resources and prompt.** Each rule's `explainRule` data is also a
  `text/markdown` resource (`mermaid-lint://rules/<id>`, listed from a
  template, plus the index `mermaid-lint://rules`), rendered in
  `resources.ts`. The `tidy_diagram` prompt (`prompt.ts`) is text only: it
  tells the model to use `tidy_mermaid`, then fix the rest by hand, until
  `validate_mermaid` reports `ok` and `formatted` both true. Neither holds
  logic or data of its own; a rule change belongs in core.
- **`validate_mermaid` is validation only.** Any autofix or normalization ships
  as its own tool, never as an option or mode of this one. *Reporting* is not
  a change, so the result may say what another tool would do: its `formatted`
  (and `formatHint`) says whether `format_mermaid` would change the text,
  computed with `formatStatus` in `format.ts` (the same `formatText` call), and
  it never changes the text or its verdict.
- **Config.** Every tool that reads a diagram finds it per call through
  `loadProjectConfig` in `config.ts` (core's `findConfig`, checked with
  `validateConfig`, as the CLI does), so they never disagree about which
  config applies.
- **JavaScript configs never run by default.** The server starts in whatever
  project is open, so it passes `findConfig` `javascript: false` unless started
  with `--allow-js-config`; don't loosen that default. A `path` outside the
  server's directory never runs one, even with the flag: the flag is the user
  trusting one project, and the caller picks `path`.
- **`path` is a hint, never a file to open.** It moves the start of the config
  search to that file's directory and picks the mode from its extension, as
  core's extractor does (`.mmd` is one diagram, anything else Markdown).
- **Zero blocks stays `ok: true`.** `diagramCount` and `diagrams` come straight
  from the blocks `lintDocument` returns, and a file with no diagrams exits 0
  in the CLI too.

### Prettier plugin (`packages/prettier/`)

- **A transport over core's formatter.** The printer calls `formatBlockBody`
  for a fence's body and `formatText` (with a `.mmd` path) for a whole file,
  as `mermaid-lint fmt` does; it has no layout logic of its own. A layout
  change goes in core's `format.ts`, never here.
- **A language, not a Markdown override.** The plugin declares a `mermaid`
  language (extension `.mmd`, alias `mermaid`), which is what makes Prettier's
  Markdown printer route `mermaid` fences to it. Don't add a Markdown parser or
  printer, or an `embed`, to see more of the fence: that would take over
  every Markdown file in a user's project. Keep the `.mmd` extension too:
  Prettier finds files by extension when it expands a directory. Both choices
  cost some parity with `fmt` (` ```mmd ` and blockquoted fences, `fences`
  naming one marker, mixed CRLF/LF); those cases are tested and listed, with
  the reasons, in [packages/prettier/README.md](packages/prettier/README.md#where-it-cant-match-fmt).
  Update that list whenever a test there changes.
- **Indentation comes from `fmt.indent` only**, never Prettier's `tabWidth` or
  `useTabs`, so `prettier --check` and `fmt --check` agree.
- **Config is read in the (async) parser**, through core's `findConfig` and
  `validateConfig`, as the MCP server reads it. A bad config throws
  (`mermaid-lint config error: ...`) rather than falling back to defaults.
  JavaScript configs run only with the `mermaidLintAllowJsConfig` option;
  don't loosen that default.
- **Line breaks:** `hardline`, except a `literalline` after a line that ends
  in whitespace, so `fmt`'s kept tails (a `subgraph S ` header) survive and
  blank lines in list-item fences stay empty.
- **Tests hold it to the built CLI.** `test/prettier.test.ts` compares the
  plugin's output byte for byte with what `mermaid-lint fmt` writes, and the
  `prettier --check` CLI with `fmt --check`, across configs, plus a second
  Prettier pass. A new `fmt` behavior needs a fixture there.
- **Never a lint fixer**: `fmt`'s layout changes line counts, so it is not
  wired into the markdownlint, remark or textlint fixers (see `fixBlockBody`
  below).

### ESLint plugin (`packages/eslint/`)

- **A transport over core's synchronous path.** ESLint rules cannot await, so
  the user's config awaits `preload()` (core's `preloadMermaid13`, once per
  process and source), and each file then gets one `lintDocumentSync` pass, cached per
  source code object, whatever number of rules is on; each rule reports the
  diagnostics carrying its own rule id. No validation, extraction or rule
  logic lives in the package: a behavior change goes in core, and 13-only
  logic in `validate13.ts`.
- **mermaid 13 only, never a silent pass.** `preload()` loads core's bundled
  mermaid 13 by default, so a project needs no `mermaid` (an optional peer
  dependency). With `mermaid: 'project'` it loads the project's, and rejects
  mermaid 12, a 13 prerelease, or none; any other `mermaid` value throws, as
  in the other adapters. Without it, a `.mmd` file and a processor's fence get a fatal parse
  error and a Markdown file in language mode throws, failing the run. In
  processor mode, `@eslint/markdown` drops any message on the `/* */` lines
  it injects for an `<!-- eslint... -->` comment above a fence, so the plugin
  strips those lines and reports below them (`src/injected.ts`). An ESLint
  run never loads jsdom, merman or mermaid 12;
  `test/performance.test.ts` counts the calls that hold that, and the cost
  per file.
- **Two entry points.** Its own `mermaid` language for `.mmd`/`.mermaid`
  (and a processor's virtual files), and a `root` visitor on
  `@eslint/markdown`'s language, which hands core the whole document so the
  result is the CLI's. `configs.recommended` sets no language for `.md`; the
  user does. Processor mode is supported with limits, each pinned in
  `test/processor.test.ts` and listed in
  [packages/eslint/README.md](packages/eslint/README.md#processor-mode-and-its-limits);
  update that list whenever a test there changes.
- **Tests hold it to the built CLI** (`test/cli-parity.test.ts`, `"mermaid":
  "project"` on mermaid 13), once as is and once with the CLI's render
  check on. Without the check they differ on what only a render finds (gantt
  task defects that `renderSync` rejects and `parse` accepts, and warnings
  with no range); with it they agree. See
  [docs/mermaid-13.md](docs/mermaid-13.md#the-synchronous-path).
- **A prerelease of the lockstep version.** Its `version` is
  `<lockstep version>-beta.N`: N is 0 on every lockstep bump, and may be
  raised for a fix to the plugin alone between lockstep releases (a bump
  that changes no other package). `release.yml` publishes it with
  `--tag beta`, apart from the recursive publish and as the release job's
  last step, so it never becomes `latest` and a failure there cannot hold
  back the other packages, the tag or the GitHub Release; a rerun publishes
  just the plugin. It stays a beta while its synchronous path is newer than
  the CLI's: it differs from the CLI in the known ways in
  [docs/mermaid-13.md](docs/mermaid-13.md#the-synchronous-path), and the
  [embedded-diagram finding](docs/mermaid-13.md#embedded-diagrams-after-preload)
  there was found only on mermaid 13.0.0.

## Build, test, lint

```sh
pnpm install                                   # install workspace deps
pnpm -r build                                  # build every package (tsc / esbuild)
pnpm test                                      # vitest run (core, cli, adapters)
pnpm --filter @mermaid-lint/jest test          # jest adapter suite
pnpm --filter mermaid-lint-vscode test:e2e     # VS Code extension-host e2e (needs a display)
pnpm lint                                       # biome check . (lint + format)
pnpm lint:mermaid                               # our own CLI on the repo's diagrams: `check` (lint + fmt --check; needs build)
pnpm lint:spelling                              # typos (config: _typos.toml)
pnpm lint:unused                                # knip: unused files, dependencies, exports (config: knip.json)
pnpm lint:workflows                             # actionlint + zizmor on .github (config: .github/zizmor.yml)
brew bundle                                     # installs typos, actionlint and zizmor (not on npm; see Brewfile)
```

**If a script stops with `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`, run `pnpm install`.**
`verifyDepsBeforeRun: error` in `pnpm-workspace.yaml` checks `node_modules`
against the lockfile before running any script, so a checkout that moved past a
dependency change fails fast instead of failing later as unrelated test errors —
a stale mermaid shows up as `mermaid-behavior.test.ts` probe failures, which
read like a semantic regression. This matters most in a long-lived checkout that
advances by `git pull` between installs. To bypass it deliberately (a patched
`node_modules`, say), pass `--no-verify-deps-before-run`.

CI (`.github/workflows/ci.yml`) has four jobs plus a gate and a deploy:

- `quality`, run once on the Node in `.nvmrc`, holds every check that doesn't
  depend on the Node version, one step each: Biome (`pnpm lint`), typos,
  knip, actionlint + zizmor, build, `lint:mermaid`, and the docs site step
  (build, then type-check, because the build generates the types the check
  needs; then the Cloudflare safety check, and `docs-site/test/built-site.test.ts`,
  which needs the built site and so runs nowhere else), then the playground's
  Playwright tests (`pnpm docs-site:e2e`) against that build. Each step runs even if
  an earlier one failed
  (`if: !cancelled() && steps.setup.outcome == 'success'`); `lint:mermaid` and
  the docs site build wait on the build step's outcome instead. Add a new
  version-independent check here, never to the test jobs.
- `test (node-22|24|26)`, a Node matrix that only installs, builds and runs the
  vitest and jest suites: it proves `engines.node`.
- `test (windows, 1/2|2/2)`, the same suites on `windows-latest` and the
  `.nvmrc` Node.
- `e2e (vscode-stable|min)`, the VS Code extension host.
- `pm-integration (npm|pnpm|yarn-pnp)`, which installs the packed CLI with
  each package manager and checks `"mermaid": "project"` through it
  (`pnpm test:pm <npm|pnpm|yarn-pnp>`; needs a build and the network). It is
  not part of the gate, so a registry outage can't block a merge.
- `test`, the aggregate gate over `quality`, the matrix and Windows. It is the
  **single required check** in the branch ruleset; keep its name.
- `deploy docs`, on a push to `main` only: calls `docs.yml` (a reusable
  workflow, also runnable by hand) to build and deploy the docs site to
  mermaidlint.com once `test` and `e2e` pass, so a commit that fails CI
  never ships its docs. It skips on pull requests; keep the deploy here rather
  than giving `docs.yml` a `push` trigger of its own.

A separate weekly workflow, `mermaid-drift.yml`, runs the parity fixtures
against the latest mermaid 13.x and 12.x (`pnpm drift:mermaid <dir>`, one job
per major); it never runs on pull requests. The fixtures record mermaid 12's
verdicts, and `test/fixtures/parity/mermaid-13.json` lists the `invalid/` ones
mermaid 13 accepts; `parity13.test.ts` and the drift script both read it. See [docs/node-support.md](docs/node-support.md) for why it's
split this way.
Only the Windows job splits the vitest files across runners (`--shard`,
balanced by `vitest.sequencer.ts`), showing as two checks (`1/2`, `2/2`); each
Node version is one check. A new push to a PR cancels that PR's older run. The
Windows job is the only place `win32`-gated tests run, so a change to path
handling, glob expansion, or discovery is not verified until it is green there.
Run these locally before pushing; [CONTRIBUTING.md](CONTRIBUTING.md#checks)
maps each CI step to its local command. **Lint/format is
[Biome](https://biomejs.dev), not ESLint** — and run the repo's pinned binaries
rather than `npx`; see [docs/package-manager.md](docs/package-manager.md).

Workflow rules:

- **Every job installs through `.github/actions/setup`**: pnpm from
  `packageManager`, Node from `.nvmrc` (a `node-version` input for the matrix),
  `pnpm install --frozen-lockfile`, and a pnpm store cache that the publishing
  workflows turn off (`cache: 'false'`). `release.yml` sets up inline instead,
  because it installs only when there is something to publish and needs
  `registry-url`; its actions are pinned the same way.
- **Pin every `uses:` to a full commit SHA with a `# vX.Y.Z` comment.**
  Dependabot (`.github/dependabot.yml`) bumps actions and npm dependencies
  weekly, after a 7-day cooldown. typos, zizmor and actionlint are not on npm:
  bump their pinned versions in `ci.yml`'s `quality` job by hand (actionlint
  with its SHA-256).
- **Checkouts set `persist-credentials: false`**, except `release.yml`'s
  `release` job, which pushes the release tag with them.
- **No `${{ ... }}` expressions inside `run:` scripts.** Pass step outputs and
  other values through `env:` and use `"${VAR}"` (PowerShell: `$env:VAR`);
  zizmor flags interpolation as template injection.
- **Ignores need a reason.** typos ignores go in `_typos.toml`, zizmor ones in
  `.github/zizmor.yml` or an inline `# zizmor: ignore[...]` comment, knip ones
  in `knip.json`. Current knip ignores: `dompurify` (declared by
  core but loaded only by mermaid, never imported by our code), `unified` in remark
  (a dev dependency satisfying its own peer dependency), `@vscode/vsce` and
  `ovsx` (run by `scripts/package-vsix.sh` and `publish-vscode.yml`, not
  imported), `mermaid-lint.config.example.js` (documentation), and the
  `recommended`/`default` duplicate export in markdownlint (both are API).
  knip ignores exports used in their own file; a package's public API is
  whatever its `exports`/`bin` reach.
- **PR titles** use Conventional Commits (`feat(cli): ...` scopes allowed);
  PRs are squash-merged, so the title is the commit on `main`.
  `pr-title.yml` checks it. The repo setting "Automatically delete head
  branches" is on, so GitHub deletes a PR's branch when it merges: don't
  delete it by hand, and `git fetch --prune` before deciding one is still
  there.

## Conventions

- **Match the surrounding code** — comment density, naming, and idioms vary a
  little per package; follow the file you're in.
- **Commits and PR titles:** Conventional Commits (`feat:`, `fix(cli):`, `chore:`, `docs:`…); the `pr-title` check enforces it on PR titles.
- **A mermaid bump is a change to review.** Core pins `mermaid` exactly, and
  two other copies must agree with it or stay put: the docs site's `mermaid`
  (its figures and the playground's preview; `docs-site/test/scaffold.test.ts`
  holds it to core's pin) and core's dev-only `mermaid-12` (the legacy pipeline's tests;
  stays on 12). After a bump, run `pnpm test` (`parity13.test.ts`,
  `validate13*.test.ts` and `mermaid-behavior.test.ts` pin verdicts and
  wording), `pnpm probe:sync13`, and update the versions quoted in
  [docs/mermaid-13.md](docs/mermaid-13.md), [docs/mermaid-version.md](docs/mermaid-version.md),
  [docs/json-output.md](docs/json-output.md) and the MCP README.
- **Versioning:** the `@mermaid-lint/*` packages move in **lockstep**; bump them
  together (minor for features, patch for fixes). `mermaid-lint-vscode` versions
  on its own track. `.github/workflows/release.yml` publishes when a version
  bump lands on `main`, then creates the `v*` tag and GitHub Release itself.
  **Bump with `pnpm bump <patch|minor|major|x.y.z>`** (`scripts/bump-version.mjs`;
  add `--dry-run` to print each file and line it would change), never by hand.
  It refuses to run unless the lockstep packages already agree on one version,
  and it stops before writing anything if a pin it expects has moved, so
  update its `EDITS` list when you move or add one. It rewrites: `version` in
  every package on the `stable` list in release.yml's "Inspect release state"
  step, and `<new>-beta.0` for those on its `prereleases` list; the
  `--format json` `version` assertions in `packages/cli/test/cli.test.ts`;
  the `@mermaid-lint/cli@x.y.z` pins and `rev: vx.y.z` in
  `.pre-commit-hooks.yaml` and
  [docs/ci-and-precommit.md](docs/ci-and-precommit.md); both `version`
  fields in `packages/mcp/server.json` (the MCP registry listing, which
  release.yml's `mcp-registry` job publishes; a registry version can never be
  published twice); the JSON and SARIF examples in
  [docs/json-output.md](docs/json-output.md),
  [docs/sarif-output.md](docs/sarif-output.md) and `packages/mcp/README.md`;
  and the example version in `packages/eslint/index.ts`. It also lists any
  other tracked line naming the old version, which it leaves alone (history,
  or a pin to add). It only edits files: run `pnpm install` (the
  workspace versions changed; the lockfile does not) and `pnpm test`, then
  commit them as the release PR.
  `@mermaid-lint/eslint-plugin` takes the same version
  plus `-beta.N` (`x.y.z-beta.N`): N is 0 on every lockstep bump, and may be
  raised for a plugin-only fix between lockstep releases (by hand; the script
  does lockstep bumps only). Its tests check
  the base; it is published under the `beta` dist-tag. pre-commit installs
  this repo's root as an npm git dependency, so keep the root `prepare` script
  as `husky || true`: npm runs it there without the dev dependencies.
- **A stack of PRs (`gh stack`) that will merge together bumps the version
  once, on its top PR.** The lower PRs leave every version line and pin alone,
  so the stack is one release and its branches do not all conflict on the same
  lines. Use the highest bump any PR in the stack needs. Give a lower PR its
  own bump only when the stack will not merge in one go: a breaking change
  that should be a release of its own, or a PR meant to ship well before the
  rest. In that case merge bottom-up and wait for each release to publish
  before merging the next PR. A PR in a stack cannot be merged with
  `gh pr merge`; use `gh stack merge <pr-number>`, which merges everything up
  to and including that PR. After a lower PR is squash-merged, the PR above
  it is retargeted to `main` and shows conflicts with the squashed copy of
  work it already contains: merge `main` into it and check that its diff
  against `main` is only its own change.
- **Releases authenticate by npm trusted publishing (OIDC); there is no
  `NPM_TOKEN`.** npm matches the publish against a trusted publisher configured
  on npmjs.com for *each* package, keyed on this repository and the workflow
  filename `release.yml`. So: don't rename that file or move the publish step
  to another workflow, keep `id-token: write`, and don't reintroduce a token.
  Every published package needs a `repository` field pointing at this repo —
  npm rejects the publish without it, and `pnpm test` checks for it. A new
  published package also needs its own trusted publisher, which only a
  maintainer can create. Setup, the 2-day expiry on unused configurations, and
  failure symptoms are in
  [packages/vscode/PUBLISHING.md](packages/vscode/PUBLISHING.md#how-the-workflow-authenticates-trusted-publishing).
  The VS Code extension publishes the same way, to the Marketplace and Open
  VSX, from `publish-vscode.yml`: each registry holds a trusted publisher keyed
  on this repository and that filename, so the same rules hold there, and
  adding a GitHub `environment:` to its job breaks publishing until both name
  it too. Neither registry restricts the branch, so keep the job's `main`-only
  guard. When a workflow can't publish, the manual fallbacks for all three
  registries are in
  [packages/vscode/PUBLISHING.md](packages/vscode/PUBLISHING.md#5-manual-fallbacks);
  never fix a failed release by adding a token secret.
- **Read the closest `AGENTS.md` first.** When editing inside a package or
  subdirectory, follow the nearest guide before this root one; `packages/vscode/AGENTS.md`
  is especially important for extension work, and `docs-site/AGENTS.md` for
  the docs site.
- **Keep published packages on the declared runtime floor.** Code in published
  packages must stay compatible with `package.json` `engines.node` (`>=22.12.0`,
  the floor mermaid 12 declares, which the legacy pipeline still loads); CI's
  `test` matrix (Node 22/24/26) fails the lower legs if you use a newer API.
  Single-version jobs (`quality`, the Windows test job, `e2e`,
  `pm-integration`, and the `docs`, `release`, `publish-vscode` and
  `mermaid-drift` workflows) run the latest LTS (Node 26) from `.nvmrc`; when
  the next LTS lands, change `.nvmrc` and add the new line to the matrix. The
  consumer-facing support statement lives in
  [docs/node-support.md](docs/node-support.md) — keep it in sync.
- **merman is pinned to an exact version, and loaded around its public entry.**
  It is the fast path of the legacy mermaid 12 pipeline only; the default
  (mermaid 13) never loads it, and neither does the browser entry.
  Every `@mermanjs/web*` release after 0.7 refuses to initialize outside a
  browser, and upstream's Node packages (`@mermanjs/node`, `@mermanjs/node-wasm`)
  only render — neither exposes `validate`. So `merman.ts` resolves the exported
  `@mermanjs/web-analysis/wasm` file and imports the wasm-bindgen glue sitting
  beside it, which is a file layout rather than an API. Treat a version bump as
  a change to review, not a refresh: keep the pin exact, and before trusting a
  new version diff its verdicts against mermaid.js on broken input
  (`pnpm probe:parity --merman <dir>`, see [docs/performance.md](docs/performance.md)), because a
  new parser can accept things the old one rejected (0.12 did, across class
  diagrams — see `MERMAN_UNTRUSTED_TYPES` in `validate.ts`). The same goes for
  a mermaid bump: merman tracks upstream syntax on its own schedule, so it can
  already accept a type or construct the pinned mermaid rejects, and the other
  way round. If
  upstream adds analysis to a Node package, switch to it and drop this.
- **Every published package needs a `README.md`.** npm shows "no README data"
  for any package without one, and a README only reaches npm on the *next*
  publish — so a README added after a version shipped won't appear until the
  version is bumped again. When you add a package (or change one's purpose/API),
  add or update its `README.md` in the same change; the root [README.md](README.md)'s
  `## Integrations` section holds only install + minimal config per tool, so the
  package README is the reference. `mermaid-lint-vscode` is
  `private` (Marketplace, not npm) but still ships a README.
- **Treat `fixBlockBody` as a mechanical contract.** Keep it line-count
  preserving and limited to one-line, meaning-preserving fixes so
  markdownlint, remark, and textlint can map fixes back to source correctly.
  The syntax fixes (arrows, missing colons) always apply. A rule-backed fix
  (`RULE_FIXES` in `fix.ts`, listed as `FIXABLE_RULE_IDS`) corrects a
  semantic rule's finding, so it shares that rule's recogniser and follows
  the rule: it applies only where the rule would report the line, under the
  `rules` (and `major`) the caller passes, the default rule set when none,
  and never on a line a suppression directive covers for that rule. Every
  caller threads what its linter reads, the major included (`mermaidMajorOf`
  of the `mermaid` it validates with, so `quadrant-color-without-hash`'s fix
  runs on mermaid 12 only): the CLI and MCP their config's rules, remark and textlint their `rules` and `strict` (`errorsOnly` when
  not strict), markdownlint one rule per registered rule, attaching the fix
  to that rule's finding, never to `mermaid-syntax`. `mermaid-lint fix` runs it
  (through `fixText`) and then `fmt`, in that order, so the layout is applied
  to fixed text; both steps live in core's `fixAndFormat`
  (`fix-and-format.ts`), which the MCP `tidy_mermaid` tool calls too. Since
  `fmt` changes line counts, neither is ever wired into the host fixers.
- **When validation behavior changes, update core first and test both surfaces.**
  For extraction, line mapping, or diagnostics, cover fenced Markdown and
  standalone `.mmd` flows whenever they could differ.
- **Docs consistency tests cover release/documentation drift.** When adding or
  removing a package, bumping package versions, changing the CLI JSON version,
  moving docs, or editing package-manager docs, update the matching package
  `README.md`, root README package table, [docs/json-output.md](docs/json-output.md),
  [docs/sarif-output.md](docs/sarif-output.md),
  [docs/package-manager.md](docs/package-manager.md), and local Markdown link
  paths as needed. `pnpm test` fails if package READMEs, lockstep versions,
  workspace dependencies, documented current versions, or local doc link paths
  drift.
- **Semantic rule docs stay in sync.** When adding, removing, renaming, or
  changing a semantic rule, update the rule metadata in
  `packages/core/src/rules.ts`, its example pair in
  `packages/core/src/rule-examples/<diagram>.ts`, the rule's entry in its
  group's row of the Rule Reference table in
  [docs/semantic-rules.md](docs/semantic-rules.md), and its `docsScope`, which
  its docs page shows as the diagram types it checks. `pnpm test` includes a
  coverage check that fails when these drift.
- **Every diagram type has a row in [docs/diagram-types.md](docs/diagram-types.md).**
  `rule-docs.test.ts` fails unless that table covers every type in
  `DIAGRAM_TYPE_INFO`, and marks a type *Experimental* exactly when all its
  keywords end in `-beta`. Keep the cells short (a word or two) and put
  anything longer in the Notes section below the table: the table is read at
  GitHub's and the docs site's width. The README's `## Diagram types` is a
  one-paragraph summary that links there; keep it free of a table.
- **Every rule has an example pair, and the tests run it.** `incorrect` is a
  whole diagram that mermaid.js accepts and only this rule reports; `correct`
  is the same diagram fixed, clean under the default rules (bar
  `no-experimental`). `packages/core/test/rule-examples.test.ts` checks all of
  that for every rule, so an example cannot drift from what the rule does.
  A rule that mermaid 13 makes moot runs on mermaid 12 only (`majors` in
  `rules.ts`; `checkSemantics` skips it for a block 13 validates): three flag
  what 13 rejects itself (`INCORRECT_DOES_NOT_PARSE` in that test), and
  one what 13 draws right (`DRAWN_RIGHT_BY_13`). On 13
  their `incorrect` gets the syntax error alone, and the test holds that on
  mermaid 12 the rule is its only report. `frontmatter-must-be-first` flags
  what 13 draws and 12 does not, so it runs on both and is `off` by default
  on 13 (`offByDefaultOn`; `defaultSeverityOn` gives a rule's default on a
  major). There it runs only where a `rules` map from `resolveRules` names
  it, or gives it a severity other than its default (`severityOn`); a map
  built any other way is read literally, so build every map in the repo with
  `resolveRules`. Its example runs turned on. Seven more are `off` by
  default on 13 because mermaid 13 reports every line each reports itself
  (`overlappingMermaidWarnings` names the codes; the coverage is pinned in
  `packages/core/test/mermaid-warning-coverage.test.ts`), and their examples
  run turned on too. markdownlint's and ESLint's shared pass leaves those
  seven at core's defaults, so `mermaid-warnings` reports their defects
  there. A rule whose message depends on how the major
  draws the defect reads `ctx.major`. The rules were checked again on 13.0.0
  (the table in [docs/mermaid-13.md](docs/mermaid-13.md#semantic-rules)), and
  `mermaid-behavior.test.ts` reads each fact they stand on from both majors
  (mermaid 12's db and 13's model, which must agree unless a test names
  13's value); its header lists the few facts pinned on 12 alone, and why.
  Probe a rule on 13 before changing it. The
  rule's page at mermaidlint.com/rules/`<rule-id>`/ is generated from the
  pair at site build (`docs-site/src/content-sync/rule-pages.ts`), with the
  linter's real output for `incorrect`; there is no Markdown file to edit for
  it. Keep the examples short and realistic: they are rendered on that page.
- **A rule that names a line number in its message must map it with
  `ctx.fileLine`.** Rules count from the diagram body, but messages are read
  beside a `file:line` position, and inside a Markdown fence the two disagree.
  `RuleFinding.line` stays body-relative (suppression indexes body lines) —
  only the number you interpolate into message text gets mapped. The rule
  tests in `test/semantic/` run on `.mmd` fixtures where both spaces
  coincide, so also add a fenced-Markdown case in `markdown-adapter.test.ts`;
  a source-scanning guard in `test/semantic/conventions.test.ts` catches the
  common phrasing but cannot catch a wrong argument.
- **The next three bullets are about the legacy mermaid 12 pipeline.** On
  mermaid 13 the position comes from the error's own `line`/`column` (already
  counted in the body mermaid was handed, front matter and comments included),
  its message cites no line (13.0.0; `validate13.test.ts` fails if a release
  starts citing one), and nothing is preprocessed or translated.
- **Parser prose is body-relative too, and is mapped on the way out.** Every
  "on line N" mermaid prints counts from the diagram body, because the body is
  all it was handed. There is no interpolation site to wrap as there is for
  rules, so `mapParserMessageLines` (in `validate.ts`, applied by
  `markdown-adapter.ts`) maps the finished string. It matches only mermaid's own
  error *headers*, anchored to the start of a message line — jison echoes the
  user's diagram into the message, and a diagram may legitimately contain the
  text "Parse error on line 9". Keep any new pattern anchored.

  `ValidationError` now splits mermaid's failure across three fields, and the
  mapping duty above moved with the citations rather than staying on
  `message`. `message` is the *translated* text from `packages/core/src/explain/`
  (see `docs/error-messages.md`) — it names the defect and cites no line of its
  own, because the position is already carried structurally in
  `ValidationError.line`. The one exception is mermaid's, not ours: a
  diagram-*module* failure (raised after parsing already succeeded) passes
  mermaid's own prose through byte for byte, so for that family `message` is
  `raw` and is mapped exactly as `raw` is. Three modules are known to cite a
  line, each in its own wording, and `mapParserMessageLines` recognizes each
  only where that module puts it: treeView-beta opens with `Line 2: Unexpected
  indentation...` (matched at the very start of the message, since a treeView
  body is a list of filenames and `Line 12:` is plausible content);
  usecase-beta closes every failure with `at line 3, column 3 [25,26)` (matched
  at the very end, since the text before it echoes the author's tokens; its
  declaration-conflict checks cite twice, `...; previous declaration at line 2,
  ...`, and both are mapped, with the first taken as the position). Only its
  post-parse checks reach `message` that way — its Chevrotain parser and lexer
  failures (`Error parsing usecase diagram: ...`) are translated like any other
  token-carrying family; and
  eventmodeling's `Duplicate event modeling frame ID "1" on line 3` is matched
  whole. A module citing a line in any other wording is still neither mapped
  nor guaranteed to agree with `ValidationError.line`. `raw` is
  what inherited `message`'s old mapping duty: it is mermaid's original text
  with every citation `mapParserMessageLines` recognizes rewritten into body
  coordinates (and, one hop further out, `markdown-adapter.ts` maps those into
  file coordinates alongside everything else in a `Diagnostic`). `suggestion`
  must never be mapped — it quotes the author's own corrected source line, and
  running the citation regex over it risks rewriting a number the author
  actually typed rather than one mermaid cited.
- **Syntax-error positions come from `loc.first_line`, not `hash.line`.**
  mermaid offers several signals and none is reliable alone, so `validate.ts`
  falls back in this order: the offending token's own start line
  (`hash.loc.first_line`), then Langium's structured `err.result`, then the
  number cited in the error prose. `hash.line` is deliberately *not* in the
  chain — for most jison grammars it is a 0-indexed cursor one line above the
  defect, and no error was found that publishes it and nothing better.
  `err.result` is what rescues the Langium-based types (pie, packet, gitGraph,
  architecture, treemap,
  eventmodeling), which throw with no `hash` at all. Some cases still
  resolve to nothing — radar-beta prints a literal `on line ?`, its
  end-of-input token carrying `-1` for a position (`NaN` before Chevrotain 13)
  — and those fall back to the last consumed token, then to the block opener. When touching this, check both a bad-token defect
  and an unclosed-delimiter one: the signals disagree in opposite directions
  between the two.
- **mermaid counts lines in a *preprocessed* copy, so map through
  `parsedLineToBodyLine` before anything else.** `preprocessDiagram` deletes
  whole lines before the parser runs — a leading frontmatter block, `%%{...}%%`
  directives, `%%` comments, and (via `cleanupComments`' trailing `trimStart`)
  whatever blank lines are left at the top. Every line mermaid then reports,
  in both the position and the message prose, indexes the survivors. `preprocess.ts`
  replicates those deletions to map back; `validate.ts` applies it so
  `ValidationError` stays wholly body-relative and the adapters' body→file step
  remains the only other hop. Since mermaid 12 the deletions depend on the
  diagram type: a diagram that sets `preserveCommentsWhenParsing` (eventmodeling
  and agentflow, as of 12.4.1) is parsed with its `%%` comments and leading
  blank lines still in place, so only frontmatter and directives shift its
  numbers. `PRESERVES_COMMENTS` in `preprocess.ts` lists them. This matters here more than most projects because
  our own suppression directives are `%%` comments. `validate.test.ts` carries a
  drift guard that asks mermaid for the shift rather than hardcoding it — if
  upstream changes what it strips, that test fails rather than the numbers
  quietly rotting.
- **We dogfood the CLI.** The pre-commit hook (`lint-staged.config.mjs`) runs
  this checkout's built CLI, `fmt` then lint, on changed Markdown and
  `.mmd` files, and CI's `quality` job runs `pnpm lint:mermaid` on all of them.
  The root `.mermaidlintrc.json` ignores the test fixtures and VS Code demo,
  which are broken on purpose, and sets `strict` so warnings fail too; a new deliberately broken diagram belongs under
  an ignored path, or behind a suppression directive in the docs. Keep `fmt`
  settings out of that file: the Prettier tests resolve config from the repo
  root and expect the defaults.
- **Don't skip hooks** (`--no-verify`); if husky/lint-staged blocks, fix the cause.
- **Docs site (Cloudflare Pages):** nothing may land at the root of
  `docs-site/dist/` as `functions/` or `_worker.js`: Cloudflare Pages reserves
  both and silently drops those paths from the deploy. `starlight-typedoc`
  writes the API reference under `/api/`, so its `functions/` folder sits at
  `/api/functions/`; keep it there. CI, `release.yml` and `docs.yml` enforce
  this by running `scripts/check-docs-cloudflare-safe.mjs docs-site/dist`; see
  [docs/cloudflare-docs-setup.md](docs/cloudflare-docs-setup.md).

## More docs

- [docs/parsing-vs-linting.md](docs/parsing-vs-linting.md) — parsing vs. linting, and why some hosts can't run the validator.
- [docs/package-manager.md](docs/package-manager.md) — pinned toolchain versions and the "use the repo's binary, not `npx`" rule.
- [docs/node-support.md](docs/node-support.md) — supported Node versions and how the CI matrix proves compatibility.
- [docs/configuration.md](docs/configuration.md) — the configuration reference (config files, keys, `fmt`).
- [docs/mermaid-version.md](docs/mermaid-version.md) — the `"mermaid": "project"` setting and how it picks the project's mermaid.
- [docs/eslint-plugin-design.md](docs/eslint-plugin-design.md) — why the ESLint plugin is built the way it is: each decision and the alternative turned down.
- [docs/mermaid-13.md](docs/mermaid-13.md) — mermaid 13, the default: which parser decides, what differs from 12, and linting a project that is still on mermaid 12.
- [README.md](README.md) — overview, quick start, CLI, and short pointers to the docs and package READMEs.
