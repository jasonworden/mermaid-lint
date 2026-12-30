# AGENTS.md

Orientation for AI agents and contributors. Keep changes consistent with what
CI runs, and follow the existing patterns in the package you're editing.

## What this is

`mermaid-lint` validates [Mermaid](https://mermaid.js.org/) diagrams embedded in
Markdown (and standalone `.mmd` and `.mermaid` files). It's a **pnpm workspace** monorepo: one
core engine plus thin adapters that plug it into different linters and editors.

Validation is **mermaid.js itself** (the authoritative parser): the bundled
**mermaid 13**, whose `parse` needs no DOM and gives the verdict and the
line/col. A project may set `"mermaid": "project"` to lint with its own
mermaid 13.x instead; nothing else gives a verdict, and a project on mermaid
12 is refused (0.83.0 is the last release that lints with it). Separately,
semantic checks flag diagrams that parse but render wrong (e.g. duplicate
node IDs) — these are *warnings*, opt-in via `strict`. See
[docs/parsing-vs-linting.md](docs/parsing-vs-linting.md) for the why, and
[docs/mermaid-version.md](docs/mermaid-version.md) for which mermaid decides
and what it reports.

## Packages

| Package | What it is |
|---|---|
| `@mermaid-lint/core` | The engine: extraction, validation, semantic checks, discovery, config, autofix. Everything else depends on it. |
| `@mermaid-lint/cli` | `mermaid-lint` command — scans files / stdin, `--fix`, `--watch`, text, JSON, or SARIF output, `fmt` (whitespace-only layout: statements indented under the header and blocks by nesting in every type whose indentation mermaid ignores; mindmap, kanban, treeView, ishikawa, treemap, venn, eventmodeling, railroad, json and yaml left alone), `check` (lint then `fmt --check` in one pass, for CI and pre-commit), `fix` (`--fix` then `fmt`, written; CLI-only), and `doctor` (a read-only repo report). |
| `mermaid-lint` | `@mermaid-lint/cli` under its short name (`packages/mermaid-lint`): a one-line bin that imports the CLI, and an exact dependency on it. It exists so `npm install -D mermaid-lint` and `npx mermaid-lint` work, and so nobody else holds the name. **Nothing else goes in it**: a CLI change goes in `packages/cli`. The docs tell people to install this one. The workspace root is named `mermaid-lint-workspace`, so pnpm never confuses the two. |
| `@mermaid-lint/markdownlint` | markdownlint async custom rules — one per check (`mermaid-syntax` + `mermaid-<rule-id>`); `recommended`/`all` bundles. `mermaid-syntax` also emits `fixInfo`, so `markdownlint-cli2 --fix` mechanically corrects blocks (arrows, missing colons) via core's `fixBlockBody`; a rule with a fix (`FIXABLE_RULE_IDS`) attaches its own to its own finding, and only when registered. |
| `@mermaid-lint/remark` | remark-lint plugin (`strict` + per-rule `rules` options). remark has no lint-fixer API, so autofix ships as a **separate transformer** `remarkMermaidFix` (mutates `Code` node values via core's `fixBlockBody`); takes effect on `remark --output`. |
| `@mermaid-lint/textlint` | textlint rule (`strict` + per-rule `rules` options); also a **fixer** (`{ linter, fixer }`), so `textlint --fix` mechanically corrects blocks via core's `fixBlockBody` (whole-node `replaceText`). |
| `@mermaid-lint/eslint-plugin` | ESLint plugin (`packages/eslint`): one ESLint rule per check (`mermaid-lint/syntax` + `mermaid-lint/<rule-id>`), `configs.recommended`/`all`, a `mermaid` language for `.mmd`/`.mermaid`, and rules that read `@eslint/markdown`'s language for Markdown. The user's config awaits `preload()`, which loads core's bundled mermaid (or the project's, with `mermaid: 'project'`); every rule after it validates synchronously with core's `lintDocumentSync`. `eslint --fix` writes core's one-line fixes (a syntax error's own corrected line; a rule's through core's `lineFixes`), and a corrected line the fixer would not write is an ESLint suggestion. |
| `@mermaid-lint/jest` / `@mermaid-lint/vitest` | Test-runner adapters: `defineMermaidTests` (with `strict`/`rules`) + `lintMermaidFiles`. |
| `@mermaid-lint/prettier-plugin` | Prettier 3 plugin (`packages/prettier`): declares a `mermaid` language (alias `mermaid`), so Prettier's Markdown printer hands it every `mermaid` fence, and a `mermaid-file` language for `.mmd` files. A thin transport over core's `formatBlockBody` / `formatText`, like `fmt` and `format_mermaid`; reads the config as the MCP server does (JavaScript configs off unless `mermaidLintAllowJsConfig`). Tests hold it to the built CLI's `fmt`. |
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
adapter: it calls core's `lintDocumentSync` on a preloaded mermaid (see
[ESLint plugin](#eslint-plugin-packageseslint) below), with core's extractor
for Markdown. The Prettier plugin formats rather than lints:
it is handed each fence's body by Prettier's own Markdown printer and calls
core's formatter, never the lint adapter.

**`docs-mcp/` is not a package either.** It is a private Cloudflare Worker,
the remote MCP server for these docs at `https://mcp.mermaidlint.com/mcp`
(`search_docs`, `get_page`). It has nothing to do with `@mermaid-lint/mcp`,
the local server that checks diagrams.

- `pnpm docs-mcp:build` reads every page's Markdown version from
  `docs-site/dist` and writes the pages and a keyword index to
  `docs-mcp/dist`, which wrangler bundles. All scoring happens there
  (`build-index.ts`); the Worker only adds weights up (`docs.ts`). Both split
  words with `tokenize.ts`.
- **A request has 10 ms of CPU** (Workers Free plan). Slow first runs happen
  at startup instead (`worker.ts`), where Workers allow no I/O, timers or
  random values. It is public, so anything that lets one request cost more
  than one search is refused in `handler.ts`.
- **No MCP SDK in the Worker.** Its setup for each request took up to 27 ms on
  Cloudflare, so `server.ts` answers the protocol's few messages itself, for
  both the versions with an `initialize` handshake and the stateless one. The
  tests run it through the SDK's client in both; a new protocol version means
  updating the client and that file together.
- `test/built-docs.test.ts` holds real questions to the pages that should
  answer them. When a docs change fails it, fix the page's title and headings
  first; change the weights only if the page is right.
- CI builds it and starts it in the Workers runtime on every PR. Deploys are in
  [docs/cloudflare-docs-setup.md](docs/cloudflare-docs-setup.md#the-docs-mcp-server).

### Core source map (`packages/core/src/`)

- `extract.ts` / `fences.ts` — find Mermaid fenced blocks (CommonMark fences).
  `isDiagramFile` in `fences.ts` says which paths are one whole diagram
  (`.mmd`, `.mermaid`); **never test a path's extension anywhere else**, or
  the entry points disagree about a file, as the CLI and the ESLint plugin
  did over `.mermaid` up to 0.84.2.
- `mermaid-backend.ts` — the one backend (#229, #441): core bundles
  mermaid 13, and `mermaid-source.ts` loads it (or a project's own 13.x under
  `"mermaid": "project"`). **Everything that reads mermaid's results stays in
  that file**; `validate.ts` holds the entry points and hands each body to
  it. Its error message is mermaid's own `shortMessage`, on
  one line; `suggestion` and `fixable` come from `fixBlockBody` for the
  error's line. `hints.ts` adds what mermaid's error lacks and the
  diagram's text shows (`withHint`): the type a mistyped keyword was meant
  to be, a corrected line for a few common mistakes (never `fixable`), and
  where a missing `end` belongs. It keys on mermaid's error `code`, which
  the error also carries with the end of mermaid's range (`code`, `endLine`,
  `endCol`). Its text helpers are in `suggest.ts`, `shapes.ts` and
  `diagram-types.ts`, which read source text only. The warnings mermaid returns for a diagram that parses become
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
  [docs/mermaid-version.md](docs/mermaid-version.md).
- `validate.ts` — the entry points every caller uses; each hands the body
  to `mermaid-backend.ts`. A project on mermaid 12 under
  `"mermaid": "project"` is refused by `mermaid-source.ts`, which names
  0.83.0 as the last release that lints with it.
- `host.ts` — the platform's pieces of the validator (load
  mermaid, the filesystem), which `validate.ts` and the rules call instead of
  importing Node modules. Each entry registers one: `index.ts` imports
  `host-node.ts`, and `browser.ts` (`@mermaid-lint/core/browser`, used by the
  docs site's playground) imports `host-browser.ts`. With none registered,
  validation throws; it never falls back. **A module the browser entry reaches
  imports no Node builtin**: put Node-only code behind the host, or in a
  module only `index.ts` reaches. `test/browser-bundle.test.ts` fails
  otherwise. Core's tests import its internals directly, so `vitest.config.ts`
  registers the Node host as a setup file.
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
  core's extractor does (`.mmd` or `.mermaid` is one diagram, anything else
  Markdown).
- **Zero blocks stays `ok: true`.** `diagramCount` and `diagrams` come straight
  from the blocks `lintDocument` returns, and a file with no diagrams exits 0
  in the CLI too.

### Prettier plugin (`packages/prettier/`)

- **A transport over core's formatter.** The printer calls `formatBlockBody`
  for a fence's body and `formatText` (with a `.mmd` path) for a whole file,
  as `mermaid-lint fmt` does; it has no layout logic of its own. A layout
  change goes in core's `format.ts`, never here.
- **Two languages, not a Markdown override.** `mermaid` (name and alias, no
  extension) is what makes Prettier's Markdown printer route `mermaid` fences
  to the plugin; `mermaid-file` owns the `.mmd` and `.mermaid` extensions, which
  Prettier needs to find files when it expands a directory. `mermaid` stays
  first in the list: a `mermaid` fence matches `.mermaid` too, and Prettier
  takes the first match. Keep them apart: Prettier matches
  a fence's tag against extensions too, so one language with both formats a
  ` ```mmd ` fence, which `fmt` leaves alone (it did, up to 0.84.1). The
  `mermaid-file` parser leaves a fence's body as Prettier prints it without
  the plugin. Don't add a Markdown parser or printer, or an `embed`, to see
  more of the fence: that would take over every Markdown file in a user's
  project. That choice costs some parity with `fmt` (blockquoted fences,
  `fences` naming one marker, mixed CRLF/LF); those cases are tested and
  listed, with the reasons, in [packages/prettier/README.md](packages/prettier/README.md#where-it-cant-match-fmt).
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
  the user's config awaits `preload()` (core's `preloadMermaid`, once per
  process and source), and each file then gets one `lintDocumentSync` pass, cached per
  source code object, whatever number of rules is on; each rule reports the
  diagnostics carrying its own rule id. No validation, extraction or rule
  logic lives in the package: a behavior change goes in core.
- **Fixes are core's, per finding.** A syntax error is reported over
  mermaid's range (`endLine`, `endColumn`). Its corrected line
  (`Diagnostic.suggestion`) is an ESLint fix when core marks it `fixable`,
  and an ESLint suggestion otherwise, never a fix: it is one reading of what
  was meant. A rule in `FIXABLE_RULE_IDS` takes its fix from core's
  `lineFixes` with that rule alone on, so the fix follows the rule and its
  directives. `test/fix.test.ts` holds `eslint --fix` to core's `fixText` in
  both modes. `mermaid-warnings` takes `{ ignore: [<CODE>] }`, the one rule
  option, since ESLint's rule list is fixed.
- **Never a silent pass.** `preload()` loads core's bundled
  mermaid by default, so a project needs no `mermaid` (an optional peer
  dependency). With `mermaid: 'project'` it loads the project's, and rejects
  mermaid 12, a 13 prerelease, or none; any other `mermaid` value throws, as
  in the other adapters. Without it, a `.mmd` file and a processor's fence get a fatal parse
  error and a Markdown file in language mode throws, failing the run. In
  processor mode, `@eslint/markdown` drops any message on the `/* */` lines
  it injects for an `<!-- eslint... -->` comment above a fence, so the plugin
  strips those lines and reports below them (`src/injected.ts`).
  `test/performance.test.ts` counts the mermaid loads and calls, and so the
  cost per file.
- **Two entry points.** Its own `mermaid` language for `.mmd`/`.mermaid`
  (and a processor's virtual files), and a `root` visitor on
  `@eslint/markdown`'s language, which hands core the whole document so the
  result is the CLI's. `configs.recommended` sets no language for `.md`; the
  user does. Processor mode is supported with limits, each pinned in
  `test/processor.test.ts` and listed in
  [packages/eslint/README.md](packages/eslint/README.md#processor-mode-and-its-limits);
  update that list whenever a test there changes.
- **Tests hold it to the built CLI** (`test/cli-parity.test.ts`, `"mermaid":
  "project"`), once as is and once with the CLI's render
  check on. Without the check they differ on what only a render finds (gantt
  task defects that `renderSync` rejects and `parse` accepts, and warnings
  with no range); with it they agree. See
  [docs/mermaid-version.md](docs/mermaid-version.md#the-synchronous-path).
- **A lockstep package since 0.86.0.** It was a prerelease
  (`<version>-beta.N`, dist-tag `beta`) from 0.78.0 to 0.85.0; it now
  versions and publishes with the other `@mermaid-lint/*` packages. The
  conditions it left the beta on are in
  [docs/eslint-plugin-design.md](docs/eslint-plugin-design.md#leaving-the-beta),
  and each still holds as a check: `pnpm probe:sync` must report no
  disagreement (it has no list of known ones), and what differs from a CLI
  run without `--render` is in
  [docs/mermaid-version.md](docs/mermaid-version.md#what-differs-from-the-cli-without-the-render-check).

**`skills/` is not a package either.** It holds agent skills for users. They
carry YAML frontmatter, which a skill needs, so the plain-GFM rule above does
not apply to them, and their links are absolute because the folders are copied
out of this repo. `packages/mcp/test/skills.test.ts` checks both.

- `skills/add-mermaid-lint/` tells an agent how to add mermaid-lint to one
  repository (dev dependency or action, which CI job, what to ignore). When a
  recipe in [docs/ci-and-precommit.md](docs/ci-and-precommit.md) changes, check
  the skill still agrees with it.
- `skills/mermaid-lint/` tells an agent how to check, fix and format the
  diagrams it writes, with the MCP tools or the CLI. The docs site serves the
  same file at `/skill.md`. The test holds its tool table to the tools
  `@mermaid-lint/mcp` registers, with their inputs and results, and its
  commands to the built CLI's `--help`; a new tool needs a row there.

**`.agents/skills/` is for work on this repo**, and `skills/` is for users: a
skill that only helps here goes in `.agents/skills/`. `review-pr` reviews a
pull request and gives the maintainer a verdict (Approve, Not ready, or Needs
maintainer decision). It points to this file for the rules, so a rule changes
here and not in the skill. `.claude/skills/review-pr` is a symlink to it,
since Claude Code reads only that folder.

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
pnpm docs-site:check                            # astro check: types in the docs site's .astro and .ts files (needs build)
pnpm docs-site:lint:baseline                    # ESLint: the docs site's CSS and browser code against Baseline 2025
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
  knip, the docs site's Baseline check (`pnpm docs-site:lint:baseline`),
  actionlint + zizmor, build, `lint:mermaid`, and the docs site step
  (build, then `pnpm docs-site:check`, which is `astro check` and type-checks
  the site's `.astro` and `.ts` files; then the Cloudflare safety check, and `docs-site/test/built-site.test.ts`,
  which needs the built site and so runs nowhere else), then the docs MCP
  server (`docs-mcp/`: type-check, tests, build, and one search in the Workers
  runtime), then the playground's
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
  each package manager and checks `"mermaid": "project"` through it, once as
  `@mermaid-lint/cli` and once as `mermaid-lint` alone
  (`pnpm test:pm <npm|pnpm|yarn-pnp>`; needs a build and the network). It is
  not part of the gate, so a registry outage can't block a merge.
- `test`, the aggregate gate over `quality`, the matrix and Windows. It is the
  **single required check** in the branch ruleset; keep its name.
- `changes`, which runs first and decides which of the jobs above a pull
  request needs, from the files it changes (`scripts/ci-scope.mjs`, tested in
  `packages/core/test/ci-scope.test.ts`). A change to prose, pictures or the
  docs site alone keeps `quality` and one test leg (the `.nvmrc` Node) and
  skips the other Node lines, Windows, `e2e` and `pm-integration`; a change
  inside a package the extension never loads skips `e2e`, one the
  package-manager job never packs skips `pm-integration`, and one that touches
  neither the site nor core skips the Playwright step. It only takes jobs
  away for paths its lists name: anything else, a root config, a workflow or
  the lockfile included, runs everything, and so does a push to `main`. The
  exception on both is a change to contributor guides alone (`GUIDES` in the
  script: this file, `CONTRIBUTING.md` and the like), which are on no page
  and in no package: `quality` skips the site, runs only the tests that read
  them (`GUIDE_TESTS`), and the test matrix and the deploy are skipped. A new
  test that reads one goes in that list and in `ci.yml`'s step. **A
  new package or top-level directory runs everything until it is listed
  there; list it only in the sets whose job cannot read it.** Never use a
  workflow-level `paths:` filter instead: the required `test` check would
  never report, and the PR could not merge. The gate accepts a skipped
  Windows job or Node matrix only when `changes` succeeded and asked for it.
- `deploy docs`, on a push to `main` only: calls `docs.yml` (a reusable
  workflow, also runnable by hand) to build and deploy the docs site to
  mermaidlint.com once `test` and `e2e` pass, so a commit that fails CI
  never ships its docs. It skips on pull requests; keep the deploy here rather
  than giving `docs.yml` a `push` trigger of its own.

A separate weekly workflow, `mermaid-drift.yml`, runs the parity fixtures
against the latest mermaid 13.x (`pnpm drift:mermaid <dir>`), on the async
path and on the synchronous one the ESLint plugin uses; it never runs on
pull requests. The fixtures record the bundled mermaid's verdicts: `valid/`
parses and `invalid/` does not, and `parity.test.ts` and the drift script hold
mermaid to both lists. See [docs/node-support.md](docs/node-support.md) for why it's
split this way.
`mermaid.yml` exists only for the README's mermaid-lint badge, since a badge
covers a whole workflow file and `lint:mermaid` is one step of `quality`. It
lints nothing: after each CI run on `main` (`workflow_run`, never on pull
requests) it reads that step's outcome through the API and passes only if the
step passed. It finds the step by the `quality` job's and the step's names, so
renaming either means updating it; a step it cannot find fails the badge.
Only the Windows job splits the vitest files across runners (`--shard`,
balanced by `vitest.sequencer.ts`), showing as two checks (`1/2`, `2/2`); each
Node version is one check. A new push to a PR cancels that PR's older run. The
Windows job is the only place `win32`-gated tests run, so a change to path
handling, glob expansion, or discovery is not verified until it is green there.
Run these locally before pushing; [CONTRIBUTING.md](CONTRIBUTING.md#checks)
maps each CI step to its local command. **Lint/format is
[Biome](https://biomejs.dev), not ESLint** (ESLint runs one check, the docs
site's browser support target; see
[docs/docs-site-browser-support.md](docs/docs-site-browser-support.md)) — and
run the repo's pinned binaries rather than `npx`; see
[docs/package-manager.md](docs/package-manager.md).

Workflow rules:

- **Every job installs through `.github/actions/setup`**: pnpm from
  `packageManager`, Node from `.nvmrc` (a `node-version` input for the matrix),
  `pnpm install --frozen-lockfile`, and a pnpm store cache that the publishing
  workflows turn off (`cache: 'false'`). `release.yml` sets up inline instead:
  its `build` job installs only when there is something to publish, and its
  npm publishing jobs install nothing (see the trusted publishing rule
  below); its actions are pinned the same way.
- **Pin every `uses:` to a full commit SHA with a `# vX.Y.Z` comment.**
  Dependabot (`.github/dependabot.yml`) bumps actions and npm dependencies
  weekly, after a 7-day cooldown. typos, zizmor and actionlint are not on npm:
  bump their pinned versions in `ci.yml`'s `quality` job by hand (actionlint
  with its SHA-256).
- **Checkouts set `persist-credentials: false`**, except `release.yml`'s
  `github-release` job, which pushes the release tag with them.
- **No `${{ ... }}` expressions inside `run:` scripts.** Pass step outputs and
  other values through `env:` and use `"${VAR}"` (PowerShell: `$env:VAR`);
  zizmor flags interpolation as template injection.
- **Ignores need a reason.** typos ignores go in `_typos.toml`, zizmor ones in
  `.github/zizmor.yml` or an inline `# zizmor: ignore[...]` comment, knip ones
  in `knip.json`. Current knip ignores: `unified` in remark
  (a dev dependency satisfying its own peer dependency), `@vscode/vsce` and
  `ovsx` (run by `scripts/package-vsix.sh` and `publish-vscode.yml`, not
  imported), `mermaid-lint.config.example.js` (documentation), `@fontsource/fredoka` at the root
  (its font files are loaded by path in `scripts/brand.mjs`, not imported),
  `baseline-browser-mapping` in docs-site (browserslist reads it; listed so
  Dependabot keeps the Baseline data current), and the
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
- **A breaking change is marked and described on its PR.** Put `!` in the
  title (`feat(core)!: ...`) and a `## Breaking changes` section in the
  description: what breaks for someone upgrading, and what to do instead.
  `pr-title.yml`'s `breaking changes` check fails a `!` title without that
  text ("None" and an empty section do not count), and `release.yml` copies
  each merged PR's section, as written, to the top of the GitHub Release
  notes (`scripts/breaking-changes.mjs`). So write it for a reader of the
  release page, not for the reviewer. In a stack, each PR describes its own
  breaks, whichever PR carries the bump. A change that breaks something and
  has no `!` passes the check: marking it is on the author. The release never
  fails over its notes; a `!` PR with no text shows there as "Not described".
  Only a section whose author can push to the repo (GitHub's
  `author_association` of owner, member or collaborator) is copied: anyone
  can edit their PR's description, after the merge too, so an outside
  contributor's section and title stay on the PR and the notes point to it
  by number. Don't widen that list.
- **A run that newly fails by design is not a breaking change.** A break is
  something a user has to change: a rule, option, export, flag or output
  field removed or renamed, a default changed, a higher Node or peer floor.
  A new rule on by default, a mermaid bump, a false accept closed, or
  `fmt --check` covering another diagram type gets no `!`. When a reader
  would want to know before upgrading, describe it under `## Upgrade notes`
  in the description: `release.yml` copies that section too, below the
  breaking changes, under the same author rule. Nothing checks for it; keep
  it that way.
- **A mermaid bump is a change to review.** Core pins `mermaid` exactly, and
  the docs site's `mermaid` must agree with it (its figures and the
  playground's preview; `docs-site/test/scaffold.test.ts` holds it to core's
  pin). After a bump, run `pnpm test` (`parity.test.ts`,
  `mermaid-backend.test.ts`, `validate-*.test.ts` and `mermaid-behavior.test.ts` pin verdicts and
  wording), `pnpm probe:sync`, and update the versions quoted in
  [docs/mermaid-version.md](docs/mermaid-version.md),
  [docs/json-output.md](docs/json-output.md) and the MCP README.
- **Versioning:** `mermaid-lint` and the `@mermaid-lint/*` packages move in **lockstep**; bump them
  together (minor for features, patch for fixes). `mermaid-lint-vscode` versions
  on its own track. `.github/workflows/release.yml` publishes when a version
  bump lands on `main`, then creates the `v*` tag and GitHub Release itself.
  **Bump with `pnpm bump <patch|minor|major|x.y.z>`** (`scripts/bump-version.mjs`;
  add `--dry-run` to print each file and line it would change), never by hand.
  It refuses to run unless the lockstep packages already agree on one version,
  and it stops before writing anything if a pin it expects has moved, so
  update its `EDITS` list when you move or add one. It rewrites: `version` in
  every package on the `stable` list in release.yml's "Inspect release state"
  step, and `<new>-<tag>.0` for any on its `prereleases` list (none at
  present; `release.yml` publishes those under their own dist-tag from its
  `publish-prerelease` job, never as `latest`); the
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
  commit them as the release PR. pre-commit installs
  this repo's root as an npm git dependency, so keep the root `prepare` script
  as `husky || true`: npm runs it there without the dev dependencies.
- **Who bumps depends on how many open PRs need a release.** Before bumping,
  check `gh pr list`. A lone PR carries its own bump. When several separate
  PRs that each need a release are open at once, none of them bumps (take out
  a bump already made): they would all conflict on the same version lines.
  Once they have merged, one release PR (`chore(release): x.y.z`) runs
  `pnpm bump` with the highest bump any of them needs, and ships them
  together. PRs that need no release (docs, CI, most Dependabot updates) don't
  count, and a stack counts as one PR.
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
  on npmjs.com for *each* package, keyed on this repository, the workflow
  filename `release.yml` and the GitHub environment `npm`, which only `main`
  can deploy to. So: don't rename that file or move the publish jobs
  to another workflow, keep `id-token: write` and `environment: npm` on them,
  give no other job that environment, and don't reintroduce a
  token. **A job with `id-token: write` runs nothing from the repository or
  its dependencies**: any code in such a job can trade its OIDC token for a
  publish credential. The `build` job (`contents: read`) installs, lints,
  builds, tests and `pnpm pack`s every package; `publish` and
  `publish-prerelease` check nothing out, install nothing, use no cache, and
  only `npm publish --ignore-scripts` the tarballs it uploaded, in the order
  it recorded. Keep any new install, build or script step in `build`;
  `docs-consistency.test.ts` checks this.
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
  packages must stay compatible with `package.json` `engines.node` (`>=22.12.0`:
  mermaid 13 itself asks for Node 20 or later, Node 20 is past end of life,
  and 22.12 is the oldest line CI proves); CI's
  `test` matrix (Node 22/24/26) fails the lower legs if you use a newer API.
  Single-version jobs (`quality`, the Windows test job, `e2e`,
  `pm-integration`, and the `docs`, `release`, `publish-vscode` and
  `mermaid-drift` workflows) run the latest LTS (Node 26) from `.nvmrc`; when
  the next LTS lands, change `.nvmrc` and add the new line to the matrix. The
  consumer-facing support statement lives in
  [docs/node-support.md](docs/node-support.md) — keep it in sync.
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
  semantic rule's finding, so it shares that rule's recognizer and follows
  the rule: it applies only where the rule would report the line, under the
  `rules` the caller passes, the default rule set when none,
  and never on a line a suppression directive covers for that rule. Every
  caller threads what its linter reads: the CLI and MCP their config's rules, remark and textlint their `rules` and `strict` (`errorsOnly` when
  not strict), markdownlint and ESLint one rule per registered (or enabled)
  rule, attaching the fix to that rule's finding, never to the syntax rule
  (both through core's `lineFixes`, which maps `fixBlockBody`'s changed
  lines to document lines). `mermaid-lint fix` runs it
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
  A rule that is `off` by default has its example run turned on, through a
  `rules` map from `resolveRules`; build every `rules` map in the repo with
  `resolveRules`. A rule whose defect mermaid comes to reject or report
  itself is removed, not switched off: delete it and add its id to
  `REMOVED_RULES` in `rules.ts` with the release and the reason, so a config
  or directive that still names it gets a message and its docs page a
  redirect ([docs/semantic-rules.md](docs/semantic-rules.md#removed-rules)).
  `MERMAID_WARNING_OVERLAPS` covers the narrower case, a mermaid warning on
  the same line as a rule's finding
  (`packages/core/test/mermaid-warning-coverage.test.ts` pins the coverage).
  `mermaid-behavior.test.ts` reads each fact the rules stand on from the
  bundled mermaid's model; probe a rule there before changing it. The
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
- **A syntax error's position and message are mermaid's.** The position
  comes from the error's own `line`/`column`, already counted in the body
  mermaid was handed (front matter and comments included), so
  `ValidationError` is body-relative and `markdown-adapter.ts`'s body→file
  step is the only mapping. The message cites no line (13.0.0;
  `mermaid-backend.test.ts` fails if a release starts citing one), so there
  is no prose to map. `suggestion` must never be mapped or reworded: it
  quotes the author's own corrected source line.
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

## Brand

`brand/` holds the wordmark and lockups, a 512px mark and the guide
([brand/README.md](brand/README.md)). `pnpm brand` (`scripts/brand.mjs`)
writes them, and the docs site's share card, from
`packages/core/assets/favicon.svg`, which stays the one drawing of the mark.
After changing the mark or the wordmark's colors (`--ml-color-wordmark` in the
site's `site.css`), run it and commit the result; `scripts/brand.test.mjs`
fails until you do.

- **Copies outside this repo.** mermaid-lint keeps its own brand, apart from
  the merfolk-js org's. merfolk-js/brand copies two things from here for its
  joint Ko-fi cover: `packages/core/assets/favicon.svg` (to
  `vendor/mermaid-lint/favicon.svg`) and the "lint" accent from
  `docs-site/src/styles/site.css` (`MERMAID_LINT_ACCENT` in
  `scripts/sister.mjs`). When you change either, open a pull request there in
  the same task; its AGENTS.md says how. Its weekly `upstream logo` workflow
  catches a stale mark, but nothing catches a stale accent. Nothing from
  merfolk-js/brand belongs in this repo.
- **Don't move or rename `packages/core/assets/favicon.svg`.** Each package
  README embeds it by its raw URL on `main`, and the npm pages show those
  READMEs.
- **Logos in GitHub Markdown.** To show a different version per theme, embed
  both with GitHub's fragments, as `brand/README.md` does:
  `lockup-on-light.svg#gh-light-mode-only` and
  `lockup-on-dark.svg#gh-dark-mode-only`. A `<picture>` with a
  `prefers-color-scheme` source follows the reader's OS, not their GitHub
  theme, so it shows the wrong version when the two differ. The mark itself
  has no background and needs neither.

## More docs

- [docs/parsing-vs-linting.md](docs/parsing-vs-linting.md) — parsing vs. linting, and why some hosts can't run the validator.
- [docs/package-manager.md](docs/package-manager.md) — pinned toolchain versions and the "use the repo's binary, not `npx`" rule.
- [docs/node-support.md](docs/node-support.md) — supported Node versions and how the CI matrix proves compatibility.
- [docs/configuration.md](docs/configuration.md) — the configuration reference (config files, keys, `fmt`).
- [docs/mermaid-version.md](docs/mermaid-version.md) — which mermaid decides, the `"mermaid": "project"` setting, a project on mermaid 12, mermaid's warnings, the render check and the synchronous path.
- [docs/eslint-plugin-design.md](docs/eslint-plugin-design.md) — why the ESLint plugin is built the way it is: each decision and the alternative turned down.
- [docs/docs-site-browser-support.md](docs/docs-site-browser-support.md) — the docs site's browser support target (Baseline 2025), what follows it, and what a feature outside it needs.
- [README.md](README.md) — overview, quick start, CLI, and short pointers to the docs and package READMEs.
