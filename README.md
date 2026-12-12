# mermaid-lint 🧜‍♂️

<img src="packages/core/assets/favicon.svg" alt="" width="96" align="right">

Validate Mermaid diagrams embedded in Markdown files. Uses the official `mermaid.parse()` API — catches real syntax errors, not just missing diagram-type keywords.

**[jasonworden.com/mermaid-lint](http://jasonworden.com/mermaid-lint)**

The full documentation is at [docs.mermaidlint.com](https://docs.mermaidlint.com).

[![npm version](https://img.shields.io/npm/v/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli)
[![npm downloads](https://img.shields.io/npm/dm/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli)
[![CI](https://github.com/jasonworden/mermaid-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/jasonworden/mermaid-lint/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

⚡ **Fast by default** — a Rust/WASM parser validates the happy path in ~0.1 ms/diagram; the heavyweight pure-JS `mermaid.parse()` path loads only when a diagram errors, or is of a type the fast parser under-checks (class and mindmap diagrams, and a few rarer ones). [See the benchmarks](docs/performance.md)

Catches real syntax errors as you type — here the [VS Code extension](packages/vscode) flagging an unterminated edge label in a `.mmd` file:

![Invalid Mermaid diagram flagged inline in VS Code](packages/vscode/media/demo-mmd.png)

## Quick start

```bash
npx mermaid-lint            # validate every Mermaid block in your git-tracked Markdown
```

No install, no config. mermaid-lint discovers your `.md` / `.mdx` / `.markdown` / `.mmd` files, validates every ` ```mermaid ` block, and reports the precise line and column of any error:

```text
docs/architecture.md:42:5: error: sequence message is missing a colon (sequenceDiagram)
```

The exit code is non-zero on failure, so it drops straight into CI or a pre-commit hook. From here:

- **Editor** — [VS Code extension](#vs-code-extension): live squiggles as you type, for both ` ```mermaid ` blocks and standalone `.mmd` files
- **Tests** — [Vitest](#vitest) / [Jest](#jest) adapters: fail your test run on a broken diagram
- **Lint pipeline** — [remark](#remark) · [markdownlint](#markdownlint) · [textlint](#textlint)
- **Formatter** — [Prettier plugin](#prettier): `mermaid-lint fmt`'s layout on `prettier --write`
- **CI** — [GitHub Action](#github-actions) with inline PR annotations
- **Library** — `@mermaid-lint/core`: the programmatic API, with the full [API reference](https://docs.mermaidlint.com/api/)

## Why mermaid-lint

mermaid-lint gives you actual Mermaid validation anywhere you write diagrams:

- 💥 Catches Mermaid **syntax errors** across all **32 diagram types**
- 📍 Reports the precise **line and column** of the error
- 🧠 Adds opt-in **semantic** warnings like duplicate node IDs
- 🔧 **Auto-fixes** mechanical issues with `--fix`
- 🌈 Shows **editor squiggles** as you type in VS Code
- 🚀 Fits into **CI**, pre-commit hooks, and existing lint pipelines with one command

Plain Markdown linters don't validate diagram bodies — but mermaid-lint plugs
into the ones you already run: [markdownlint](#markdownlint), [remark](#remark),
and [textlint](#textlint) all gain Mermaid validation via a mermaid-lint rule.

## Packages

| Package | Published | Description |
|---|---|---|
| [`@mermaid-lint/cli`](packages/cli) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli) | Command-line runner |
| [`@mermaid-lint/remark`](packages/remark) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/remark.svg)](https://www.npmjs.com/package/@mermaid-lint/remark) | remark-lint plugin |
| [`@mermaid-lint/markdownlint`](packages/markdownlint) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/markdownlint.svg)](https://www.npmjs.com/package/@mermaid-lint/markdownlint) | markdownlint async custom rule |
| [`@mermaid-lint/textlint`](packages/textlint) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/textlint.svg)](https://www.npmjs.com/package/@mermaid-lint/textlint) | textlint rule (async) |
| [`@mermaid-lint/vitest`](packages/vitest) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/vitest.svg)](https://www.npmjs.com/package/@mermaid-lint/vitest) | Vitest adapter |
| [`@mermaid-lint/prettier-plugin`](packages/prettier) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/prettier-plugin.svg)](https://www.npmjs.com/package/@mermaid-lint/prettier-plugin) | Prettier plugin — formats `mermaid` fences and `.mmd` files with `mermaid-lint fmt`'s layout |
| [`@mermaid-lint/mcp`](packages/mcp) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/mcp.svg)](https://www.npmjs.com/package/@mermaid-lint/mcp) | MCP server — `validate_mermaid`, `fix_mermaid`, `format_mermaid` and `tidy_mermaid` tools for AI coding agents |
| [`@mermaid-lint/jest`](packages/jest) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/jest.svg)](https://www.npmjs.com/package/@mermaid-lint/jest) | Jest adapter |
| [`@mermaid-lint/core`](packages/core) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/core.svg)](https://www.npmjs.com/package/@mermaid-lint/core) | Core utilities (extract, validate, discover) — [API docs](https://docs.mermaidlint.com/api/) |
| [`mermaid-lint-vscode`](packages/vscode) | [![VS Code Marketplace](https://img.shields.io/badge/Marketplace-VS%20Code-007ACC?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode) [![Open VSX](https://img.shields.io/open-vsx/v/mermaid-lint/mermaid-lint-vscode.svg?label=Open%20VSX)](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode) | VS Code extension — live squiggles in Markdown (`.md`, `.markdown`) blocks + standalone `.mmd` files |

> **Versioning note:** the published `@mermaid-lint/*` npm packages move in
> lockstep and share one version. `mermaid-lint-vscode` does **not** mirror that
> numbering: it is versioned independently, may skip npm package version
> numbers, and may ship a newer published `@mermaid-lint/core` without renaming
> itself to match. See [`packages/vscode/PUBLISHING.md`](packages/vscode/PUBLISHING.md).

## CLI

**Exit codes:** `0` = all valid · `1` = validation failures (or warnings with `--strict`) · `2` = usage/IO error

Run `npx mermaid-lint doctor` for a read-only report on your diagrams: counts
by type, the largest diagram, findings by rule, and suppressions, as `text`,
`json`, `mermaid`, `badge`, or `markdown` (for a job summary or shields.io
badge). It exits `0` whenever it produces a report, and always reports on every
discovered file (no `--changed`, `--since`, or `--cache`). See
[Doctor](docs/cli.md#doctor).

Run `npx mermaid-lint fmt` to lay out diagrams: indent blocks by nesting in
flowchart, sequence, state, class, block, ER, C4 and requirement diagrams, and
trim trailing whitespace and collapse blank lines in those and in the types
with no nesting (gantt, journey, pie, gitGraph, quadrant, XY, Sankey, packet,
architecture and radar charts). Only whitespace changes, so diagrams render as
before. Use
`fmt --check` in CI (`fmt --diff` also prints what would change), or
`mermaid-lint check`, which runs the lint and `fmt --check` in one pass;
`mermaid-lint fix` applies `--fix` and then `fmt`, the one fix for both. Like the
lint run, it ends with a summary line on stderr. See
[Formatting](docs/cli.md#formatting). markdownlint, remark, and textlint can
also report unformatted diagrams through an opt-in, report-only rule
(`mermaid-format`, or the `fmt` option), and the [Prettier plugin](#prettier)
formats with the same layout.

See [docs/cli.md](docs/cli.md) for discovery modes, linting only changed files
(`--changed` / `--since <ref>`), glob flags, stdin, JSON
output, strict mode, semantic toggles, and `--fix` examples.

**JSON output** (`--format json`) is documented in
[docs/json-output.md](docs/json-output.md) — the full schema, field reference,
and a CI-scripting example. **SARIF 2.1.0** (`--format sarif`) for GitHub code
scanning and other SARIF consumers is documented
in [docs/sarif-output.md](docs/sarif-output.md).

For a selective project arc instead of a full changelog, see
[Release history](docs/release-history.md).

### Beyond JavaScript projects

mermaid-lint only requires Node.js ≥22.12 and runs via `npx`, so it works in any
project regardless of language. See [docs/ci-and-precommit.md](docs/ci-and-precommit.md)
for Python/Go/Rust recipes, pre-commit hooks (`pre-commit`, husky + lint-staged),
and CI usage.

### Integration guides

Framework-specific setup notes live in [docs/integrations/README.md](docs/integrations/README.md).

## GitHub Actions

In CI and pre-commit, run `mermaid-lint check`: it lints every diagram and
checks its layout as `fmt --check` does, in one run, and fails on either. A
pipeline that runs only `mermaid-lint` leaves formatting unchecked.

```yaml
- run: npx mermaid-lint check
```

The `pre-commit` hook is `mermaid-lint-check`; see
[docs/ci-and-precommit.md](docs/ci-and-precommit.md). For inline PR
annotations, use the action:

```yaml
- uses: jasonworden/mermaid-lint-action@v1
  with:
    files: 'docs/**/*.md **/*.mmd'
    strict: true
```

See [mermaid-lint-action](https://github.com/jasonworden/mermaid-lint-action) for full options and inline PR annotation support.
To send findings to GitHub code scanning instead, upload `--format sarif`
output — see [docs/ci-and-precommit.md](docs/ci-and-precommit.md#github-code-scanning-sarif).

## Configuration

mermaid-lint auto-discovers a config file in your project root. Supported names (in priority order):

- `mermaid-lint.config.js` / `.cjs` / `.mjs`
- `.mermaidlintrc` / `.mermaidlintrc.json`
- `.mermaidlintrc.js` / `.cjs` / `.mjs`
- `package.json` → `"mermaidLint"` field

CLI flags always override config values. A starter template is provided at [`mermaid-lint.config.example.js`](mermaid-lint.config.example.js).

```js
// mermaid-lint.config.js
export default {
  // Glob patterns to validate (used when no CLI paths given and --all not set)
  files: ['docs/**/*.md', '**/*.mmd'],

  // Glob patterns to exclude
  ignore: ['node_modules/**', 'dist/**'],

  // Treat semantic warnings as errors — equivalent to --strict
  strict: false,

  // false disables ALL semantic rules — equivalent to --no-semantic
  semantic: true,

  // Per-rule severity ('off' | 'warn' | 'error'), layered over the defaults.
  // Most rules default to 'warn'; 'duplicate-ids' and
  // 'frontmatter-must-be-first' default to 'error'.
  rules: {
    'prefer-flowchart': 'warn',  // legacy `graph` keyword → prefer `flowchart`
    'require-direction': 'warn', // `flowchart`/`graph` with no direction (defaults to TD)
    'no-experimental': 'warn',   // `*-beta` diagram types (unstable syntax)
    'duplicate-ids': 'error',    // same node id, conflicting labels (wrong output)
  },

  // 'text' (default), 'json', or 'sarif'
  format: 'text',

  // Code-fence markers to recognize. Defaults to both, matching CommonMark:
  //   'backtick' → ```mermaid … ```
  //   'tilde'    → ~~~mermaid … ~~~
  // Restrict to ['backtick'] to ignore tilde fences.
  fences: ['backtick', 'tilde'],

  // `mermaid-lint fmt` settings: one indentation level, 1-8 spaces or 'tab'
  // (default 4). `--indent` overrides it.
  fmt: { indent: 4 },

  // Which mermaid gives the verdict when the fast parser rejects a diagram:
  // 'bundled' (default) is the copy mermaid-lint ships; 'project' is the one
  // your project installs. See "Using your project's mermaid".
  mermaid: 'bundled',
};
```

Or as JSON in `.mermaidlintrc.json`:

```json
{
  "files": ["docs/**/*.md"],
  "ignore": ["dist/**"],
  "strict": true
}
```

Or inline in `package.json`:

```json
{
  "mermaidLint": {
    "ignore": ["dist/**"],
    "strict": true
  }
}
```

### Using your project's mermaid

By default a diagram that the fast parser rejects is judged by the `mermaid`
that mermaid-lint ships (12.4.1). If your docs are rendered with a different
12.x, set `"mermaid": "project"` so the verdict comes from the `mermaid`
package your project installs:

```json
{ "mermaid": "project" }
```

- **Same major only.** Another major is a config error
  (`project mermaid 11.4.0 is not supported; mermaid-lint supports 12.x (tested with 12.4.1)`).
  A project with no resolvable `mermaid` is also a config error (CLI exit 2).
  It never falls back to the bundled copy.
- **Slower, and a note.** For any version other than the bundled one the fast
  parser is skipped and every diagram goes to `mermaid.parse()`. The CLI
  prints one line on stderr (`note: using project mermaid X (tested with 12.4.1); line numbers may be off where mermaid changed its preprocessing`),
  except under `--format json` or `sarif`. `--format json` (of the lint run and
  of `check`) reports the version in use as `versions.mermaid`, and
  `mermaid-lint doctor` shows it. `check` and `fix` validate with it too, and
  `--cache` keeps its results apart by version.
- **Formatting never uses it.** `fmt`, the Prettier plugin and the MCP
  `format_mermaid` tool are whitespace-only and never load `mermaid`.

Where `mermaid` is looked up depends on the surface:

| Surface | Setting comes from | `mermaid` is resolved from |
| --- | --- | --- |
| CLI, MCP server, VS Code | the config file (`.mermaidlintrc*`, `mermaid-lint.config.*`, `package.json#mermaidLint`) | the config file's directory, walking up through `node_modules` (`NODE_PATH` and global folders are ignored) |
| markdownlint, remark, textlint, Jest, Vitest | the adapter's own option; `.mermaidlintrc` is not read | `process.cwd()` |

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
now throws instead of reporting a syntax error.

## remark

```ts
import { remark } from 'remark';
import remarkLint from 'remark-lint';
import remarkLintMermaid from '@mermaid-lint/remark';

const result = await remark()
  .use(remarkLint)
  .use(remarkLintMermaid)
  .process(markdown);

// result.messages contains any mermaid validation errors
```

Or in `.remarkrc.mjs` to run from the command line (`npx remark --frail .`):

```js
export default {
  plugins: [
    'remark-lint',
    '@mermaid-lint/remark',
  ]
};
```

Enable strict mode (treat semantic warnings as errors):

```js
export default {
  plugins: [
    'remark-lint',
    ['@mermaid-lint/remark', { strict: true }],
  ]
};
```

Tune individual rules with `rules` (same shape as the CLI's [`rules`](#configuration)
config) — e.g. enable an off-by-default rule or silence one:

```js
['@mermaid-lint/remark', { rules: { 'no-orphan-nodes': 'error', 'no-self-loop': 'off' } }]
```

Set `fmt` (`true`, or `{ indent }` matching your config's `fmt.indent`) to also
report each diagram [`mermaid-lint fmt`](docs/cli.md#formatting) would change. It is off by
default and only reports; `remarkMermaidFix` never formats. See the
[package README](packages/remark/README.md#reporting-unformatted-diagrams-fmt).

### Autofix

remark has no lint-fixer API, so fixing ships as a **separate transformer**,
`remarkMermaidFix`, alongside the report-only lint rule. It applies the same
mechanical corrections as the CLI's [`--fix`](#cli) (normalize `->` arrows, add
missing sequence-message colons; never semantic changes):

```ts
import { remark } from 'remark';
import remarkLintMermaid, { remarkMermaidFix } from '@mermaid-lint/remark';

const result = await remark()
  .use(remarkLintMermaid)   // report
  .use(remarkMermaidFix)    // fix
  .process(markdown);
```

A transformer only takes effect when remark serializes, so fixes apply under
`npx remark file.md --output` (and are inert in pure-lint runs). `remark --output`
already reserializes the whole document via `remark-stringify` on every run; the
fixer changes only the Mermaid fence bodies within that.

## markdownlint

A set of [markdownlint](https://github.com/DavidAnson/markdownlint) async custom
rules that validate Mermaid blocks as part of your existing markdownlint run — in
CI, on the command line, and inline in VS Code. There's **one rule per check**
(`mermaid-syntax` for parse errors, `mermaid-no-self-loop`, `mermaid-duplicate-ids`,
…); the default export is the `recommended` bundle, and `all`/individual rules let
you opt into more or cherry-pick. See the
[package README](packages/markdownlint/README.md#rules) for the full rule list.

### What this provides today

| Surface | Supported | Notes |
|---|---|---|
| ```` ```mermaid ```` blocks in **Markdown** (`.md`, `.markdown`, …) | ✅ | CLI, CI, and in-editor squiggles |
| Standalone **`.mmd`** diagram files | ❌ | markdownlint only processes Markdown; it never invokes the rule on `.mmd`. Use the [VS Code extension](#vs-code-extension) for `.mmd` coverage in the editor. |
| Zero-config editor setup | ❌ | requires the steps below (npm install + setting + workspace trust) |
| **Autofix** via `markdownlint-cli2 --fix` | ✅ | `mermaid-syntax` applies the same mechanical corrections as the CLI's `--fix` (normalize `->` arrows, add missing sequence-message colons). Semantic rules never autofix. |
| Unformatted diagrams | ✅ (opt-in) | `mermaid-format` reports each diagram [`mermaid-lint fmt`](docs/cli.md#formatting) would change. It is in `all`, not `recommended`, and never fixes; see the [package README](packages/markdownlint/README.md#reporting-unformatted-diagrams-mermaid-format). |

### Autofix (`--fix`)

The `mermaid-syntax` rule wires Mermaid into markdownlint's native autofix, so
`markdownlint-cli2 --fix` corrects the mechanical mistakes inside your diagram
blocks alongside your other Markdown fixes:

```bash
npx markdownlint-cli2 --fix "**/*.md"
```

It applies exactly the corrections the [CLI's `--fix`](#cli) does — normalizing
flowchart arrows (`->` → `-->`) and inserting missing sequence-message colons.
These are meaning-preserving; semantic findings (self-loops, duplicate ids, …)
are reported but never auto-changed. Closing an unclosed fence remains CLI-only.

### CLI / CI usage

```bash
npm install --save-dev @mermaid-lint/markdownlint markdownlint-cli2
```

```js
// .markdownlint-cli2.mjs
export default {
  config: { default: true },
  customRules: ['@mermaid-lint/markdownlint'],
};
```

Run it: `npx markdownlint-cli2 "**/*.md"`. Use **`markdownlint-cli2 >= 0.17.0`** —
earlier versions bundle a `markdownlint` older than `0.37`, which predates async
custom rules, so the rules are **silently skipped** (zero errors reported).

To enable every check (including the higher-false-positive `no-orphan-nodes` and
`prefer-explicit-participants`), spread the `all` bundle:

```js
import * as mermaid from '@mermaid-lint/markdownlint';
export default { config: { default: true }, customRules: [...mermaid.all] };
```

### VS Code (inline squiggles, no separate extension)

Install the [markdownlint extension](https://marketplace.visualstudio.com/items?itemName=DavidAnson.vscode-markdownlint)
(**v0.50+**; it bundles a recent `markdownlint-cli2`, so async rules run), add the
package to your workspace (`npm i -D @mermaid-lint/markdownlint`), then in
`.vscode/settings.json`:

```json
{
  "markdownlint.customRules": ["./node_modules/@mermaid-lint/markdownlint"]
}
```

You must **trust the workspace** — the extension blocks custom-rule JavaScript in
untrusted workspaces. Invalid ```` ```mermaid ```` blocks in `.md` files then get
inline diagnostics as you type. (`.mmd` files are not covered — see the table
above.)

Requires `markdownlint >= 0.37.0` for async custom rule support.

## textlint

A [textlint](https://textlint.org) rule that validates ```` ```mermaid ````
blocks as part of a textlint run. textlint awaits a Promise returned from a rule,
so — unlike ESLint, whose rules are synchronous — it runs the **full** async
validator (merman + mermaid.js), the same engine the CLI uses.

```bash
npm install --save-dev textlint @textlint/textlint-plugin-markdown @mermaid-lint/textlint
```

```js
// .textlintrc.js
module.exports = {
  plugins: ['@textlint/markdown'],
  rules: {
    '@mermaid-lint/textlint': true,
  },
};
```

Run it: `npx textlint "**/*.md"`. Pass `{ strict: true }` to also report semantic
warnings (e.g. duplicate node IDs):

```js
rules: {
  '@mermaid-lint/textlint': { strict: true },
},
```

Or pass `rules` (same shape as the CLI's [`rules`](#configuration) config) to
enable an off-by-default rule or silence one:

```js
rules: {
  '@mermaid-lint/textlint': { rules: { 'no-orphan-nodes': 'error' } },
},
```

The rule is also a textlint **fixer**, so `textlint --fix` applies the same
mechanical corrections as the CLI's [`--fix`](#cli) (normalize `->` arrows,
insert missing sequence-message colons) inside your Mermaid blocks:

```bash
npx textlint --fix "**/*.md"
```

These corrections are meaning-preserving; semantic findings are reported but
never auto-changed. (List-indented fences are a no-op — textlint de-indents the
block body; use the CLI for those.)

Set `fmt` (`true`, or `{ indent }` matching your config's `fmt.indent`) to also
report each diagram [`mermaid-lint fmt`](docs/cli.md#formatting) would change. It is off by
default and only reports; `textlint --fix` never formats. See the
[package README](packages/textlint/README.md#reporting-unformatted-diagrams-fmt).

> **Why textlint and not ESLint?** ESLint rules must be synchronous, so they
> cannot run Mermaid's async parser. See the
> [parsing-vs-linting explainer](docs/parsing-vs-linting.md) and tracking issues
> [#39](https://github.com/jasonworden/mermaid-lint/issues/39) (ESLint) and
> [#38](https://github.com/jasonworden/mermaid-lint/issues/38) (Biome).

## VS Code extension

A dedicated extension (`mermaid-lint-vscode`, in [`packages/vscode`](packages/vscode))
validates Mermaid as you type, including Markdown fences and standalone `.mmd`
files. It reports inline diagnostics, hover messages, Problems-panel entries,
and quick-fix code actions while honoring the same mermaid-lint config as the
CLI. It also formats diagrams with `mermaid-lint fmt`'s layout: Format Document
and format on save for `.mmd` files, and a command (or an opt-in setting) for
Markdown; see [its README](packages/vscode/README.md#formatting).

Install it from the
[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode)
or [Open VSX](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode),
or run `code --install-extension mermaid-lint.mermaid-lint-vscode`.

The extension's version is independent from the lockstep `@mermaid-lint/*` npm
package version. An extension release may therefore lag, skip, or package a
newer published core version without using the same version number as npm.

## Vitest

```ts
// mermaid.test.ts
import { defineMermaidTests } from '@mermaid-lint/vitest'

defineMermaidTests()                      // auto-discovers git-tracked *.md
defineMermaidTests({ root: '/my/docs' })  // explicit root
defineMermaidTests({ strict: true })      // also fail on semantic warnings
```

## Jest

```ts
// mermaid.test.mjs
import { defineMermaidTests } from '@mermaid-lint/jest'

defineMermaidTests()
```

Requires `NODE_OPTIONS=--experimental-vm-modules` (Jest + native ESM).

Both fail a test on any **syntax error** or `error`-severity semantic finding (e.g. a duplicate id); pass `strict: true` to also fail on warnings, or `rules` to tune individual checks. Need the results without registering tests? Call `lintMermaidFiles(opts)`. Full options in the [vitest](packages/vitest) / [jest](packages/jest) READMEs.

## Prettier

`@mermaid-lint/prettier-plugin` lays out `mermaid` fences in Markdown, and
`.mmd` files, with [`mermaid-lint fmt`](docs/cli.md#formatting)'s layout when
Prettier runs, so a repo that already formats with Prettier needs no second
tool:

```bash
npm install --save-dev prettier @mermaid-lint/prettier-plugin
```

```json
{ "plugins": ["@mermaid-lint/prettier-plugin"] }
```

It reads the project's [config](#configuration) (`fmt.indent`, and `fences:
[]`) the way the CLI does, leaves the diagrams `fmt` declines alone, and
agrees with `fmt --check`; the few cases where Prettier's handling of the
Markdown around a fence gets in the way are listed in the
[package README](packages/prettier/README.md#where-it-cant-match-fmt).

## MCP server (AI agents)

`@mermaid-lint/mcp` gives AI coding agents a `validate_mermaid` tool, so a
diagram is checked while the agent writes it. It runs the same engine as the
CLI, honors the project's [config](#configuration) (the one nearest the file,
when the agent passes its `path`), and returns `{ ok, errors, warnings }` with
a line, column, and rule for each finding, plus how many diagrams it checked,
their types, and whether `format_mermaid` would change the text. A separate `fix_mermaid` tool applies the fixes
`mermaid-lint --fix` makes and returns the corrected text, what changed, and
the verdict on the result, `format_mermaid` lays a diagram out as
`mermaid-lint fmt` does, and `tidy_mermaid` does both in one call, returning
what `mermaid-lint fix` writes and the verdict on it; none of them writes
anything.

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp
```

Any other MCP client takes the same command (`npx -y @mermaid-lint/mcp`) in its
`mcpServers` config. Another tool, `explain_rule`, tells the agent what a
reported rule is for: the same data as `mermaid-lint explain <rule-id>`. The
same data is served as resources (`mermaid-lint://rules` and
`mermaid-lint://rules/<rule-id>`), and a `tidy_diagram` prompt asks the model
to make a diagram or file valid and formatted with these tools, stopping only
when `validate_mermaid` reports `ok` and `formatted`. See
[packages/mcp](packages/mcp) for each tool's input and output.

## How it works

```mermaid
flowchart LR
    src[".md / .mdx / .mmd files"]
    discover["discoverFiles()"]
    extract["extractMermaidBlocks()"]
    validate["validateBlock()"]
    ok(["✓ valid"])
    err(["✗ error + location"])

    src --> discover
    discover --> extract
    extract --> validate
    validate --> ok
    validate --> err
```

- **Discovery:** `git ls-files -- '*.md' '*.mdx' '*.markdown' '*.mmd'` by default; `--all` falls back to recursive filesystem scan. Add extensions with `--ext crv,foo` or `extensions: ['crv']` in config to discover other fenced-Markdown file types (e.g. [Carve](https://github.com/markup-carve/carve) `.crv`). Files you name explicitly are always linted, whatever their extension. `--changed` / `--since <ref>` narrow any of these to the files git reports as changed (see [docs/cli.md](docs/cli.md#changed-files-only)).
- **Extraction:** Parses CommonMark fenced `mermaid` blocks — backtick (` ```mermaid ` ) and tilde (`~~~mermaid`) markers, variable-length fences (4+ chars, so a body can contain ` ``` `), CRLF, indentation, info-strings, and unclosed fences. A `mermaid` fence quoted inside another fence (a four-backtick block showing Markdown, say) is content, not a diagram; but a fence of any language left open above a `mermaid` fence is an error at that fence, because the diagram has become part of it and does not render. Restrict recognized markers with the [`fences`](#configuration) config option. Only `.mmd` files are treated as a single whole-file diagram — every other extension uses fenced-block extraction
- **Validation:** Primary pass via [`@mermanjs/web-analysis`](https://github.com/Latias94/merman) WASM (Rust; 3.4–4.0× faster than parsing everything with mermaid.js when it was introduced). On any error, falls back to `mermaid.parse()` via jsdom for precise line/col locations and authoritative verdict. Class, block, mindmap, kanban, eventmodeling, and agentflow diagrams always take that path, because merman accepts malformed bodies of those types
- **Error messages:** where the defect matches a recognized shape (a missing sequence-message colon, a single-dash flowchart arrow, an unclosed node shape, …), the reported message names it directly instead of echoing mermaid's grammar-token wording, and includes a corrected-line suggestion when the fix is mechanical. mermaid's original message is still available via `--format json`'s `error.raw`. See [docs/error-messages.md](docs/error-messages.md).

## Semantic rules

In addition to syntax errors, mermaid-lint runs semantic rules over diagrams
that `mermaid.parse()` accepts but which are legacy, ambiguous, or render
incorrectly. Each rule has a per-rule severity (`off` | `warn` | `error`), and
you can tune any rule via the [`rules` config key](#configuration).

See [docs/semantic-rules.md](docs/semantic-rules.md) for every rule by diagram
type, with default severities. Each rule has its own page on the docs site,
such as [`duplicate-ids`](https://docs.mermaidlint.com/rules/duplicate-ids/),
showing a diagram the rule reports, the output, and the fix.

Suppress rules with directives. A reason after `:` is required.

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

To keep [`mermaid-lint fmt`](docs/cli.md#turning-formatting-off-for-one-diagram)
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
[docs/semantic-rules.md](docs/semantic-rules.md). A body-scope directive
(`-disable-next-line`/`-disable`/`-disable-diagram`) is judged against its own
diagram; a file-scope (`<!-- -->`) one against the whole document, and is
reported once, at the comment's own line, only if no diagram in the file used
it.

File-scope directive diagnostics need a whole-document view, so today only the
[VS Code extension](#vs-code-extension) surfaces them. The CLI, remark,
textlint, and the test-runner adapters validate one diagram at a time and
report body-scope directives only — they still *honor* a file directive, they
just never tell you one is broken or stale.

> **markdownlint caveat.** markdownlint blanks out the contents of HTML
> comments before handing a document to custom rules, so the markdownlint
> integration cannot see `<!-- -->` directives at all — a file-scope
> suppression neither applies nor gets reported there. Use a `%%` body-scope
> directive instead when linting through markdownlint.

Disable everything for a run with `--no-semantic`.

## Diagram types

mermaid-lint validates all 32 Mermaid diagram types using the official `mermaid.parse()` API. Some alternative linters (e.g. [`maid`](https://github.com/egoist/maid)) only validate 5 types and silently pass all input for the other 27 (gantt, erDiagram, journey, mindmap, gitGraph, etc.). Every type in the table below is actively validated — none are pass-through.

Syntax validation is inherited from the bundled parser, so newly released
diagram types work as soon as the mermaid dependency carries them. Semantic
rules are hand-written per type, so the **Related rules** column is the honest
measure of how much analysis a given type gets beyond "does it parse".

| Type | Keyword | Supported | Related rules | Notes |
|---|---|---|---|---|
| Flowchart | `flowchart` / `graph` | ✅ | `duplicate-ids`, `prefer-flowchart`, `require-direction`, `no-duplicate-edges`, `no-self-loop`, `no-empty-labels`, `no-orphan-nodes`, `no-duplicate-node-declarations`, `click-target-not-found`, `require-acc-title`, `low-contrast-style` | `graph` is an alias for `flowchart` |
| Sequence | `sequenceDiagram` | ✅ | `no-activate-without-deactivate`, `prefer-explicit-participants`, `sequence-duplicate-participant`, `require-acc-title` | |
| Class | `classDiagram` | ✅ | `class-duplicate-class`, `no-duplicate-methods`, `require-acc-title`, `low-contrast-style` | |
| State | `stateDiagram-v2` | ✅ | `state-duplicate-state`, `state-duplicate-transition`, `state-empty-composite`, `state-self-transition`, `require-acc-title`, `low-contrast-style` | |
| Entity-Relationship | `erDiagram` | ✅ | `er-duplicate-attribute`, `er-duplicate-entity`, `er-standalone-entity`, `require-acc-title`, `low-contrast-style` | |
| Pie chart | `pie` | ✅ | `pie-duplicate-label`, `pie-zero-value`, `pie-no-data`, `require-acc-title` | |
| Gantt | `gantt` | ✅ | `gantt-duplicate-task-id`, `gantt-undefined-dependency`, `gantt-empty-section`, `click-target-not-found`, `require-acc-title` | |
| Git graph | `gitGraph` | ✅ | `gitgraph-duplicate-commit-id`, `gitgraph-duplicate-tag`, `gitgraph-no-commits`, `require-acc-title` | |
| User journey | `journey` | ✅ | `journey-empty-section`, `journey-score-out-of-range`, `journey-task-without-actor`, `journey-no-tasks`, `require-acc-title` | |
| Mindmap | `mindmap` | ✅ | `mindmap-duplicate-sibling`, `mindmap-no-nodes`, `mindmap-deep-nesting` | |
| Quadrant chart | `quadrantChart` | ✅ | `quadrant-duplicate-point`, `quadrant-no-points`, `quadrant-missing-x-axis`, `quadrant-missing-y-axis`, `quadrant-duplicate-quadrant`, `require-acc-title` | |
| Requirement | `requirementDiagram` | ✅ | `requirement-duplicate-name`, `requirement-duplicate-id`, `requirement-undefined-reference`, `require-acc-title`, `low-contrast-style` | |
| C4 Context | `C4Context` | ✅ | `c4-duplicate-id`, `c4-undefined-relationship-endpoint`, `c4-undefined-element-style`, `c4-undefined-relationship-style-endpoint`, `require-acc-title` | |
| Timeline | `timeline` | ✅ | `timeline-empty-section`, `timeline-empty-event`, `timeline-no-entries` | |
| XY chart | `xychart-beta` | ✅ | `no-experimental`, `xychart-missing-x-axis`, `xychart-missing-y-axis`, `xychart-no-series`, `xychart-series-length-mismatch`, `require-acc-title` | Experimental |
| Sankey | `sankey-beta` | ✅ | `no-experimental`, `sankey-non-positive-value`, `sankey-duplicate-link`, `sankey-self-loop` | Experimental; duplicate-link keys on repeated `source,target` pairs regardless of `value` |
| Block | `block-beta` | ✅ | `no-experimental`, `block-no-blocks`, `low-contrast-style` | Experimental |
| Packet | `packet-beta` | ✅ | `no-experimental`, `packet-no-fields`, `packet-empty-labels`, `require-acc-title` | Experimental |
| Architecture | `architecture-beta` | ✅ | `no-experimental`, `architecture-no-elements`, `architecture-no-edges`, `architecture-duplicate-edge`, `require-acc-title` | Experimental |
| Kanban | `kanban` | ✅ | `kanban-duplicate-column`, `kanban-duplicate-task-id`, `kanban-empty-column`, `kanban-no-columns` | Columns and cards share one id namespace |
| Event modeling | `eventmodeling` | ✅ | `eventmodeling-undefined-frame`, `eventmodeling-invalid-flow` | |
| Radar | `radar-beta` | ✅ | `no-experimental`, `radar-no-curves`, `radar-curve-length-mismatch`, `radar-duplicate-axis`, `require-acc-title` | Experimental |
| Treemap | `treemap-beta` | ✅ | `no-experimental`, `treemap-zero-value`, `treemap-no-leaves`, `treemap-duplicate-sibling`, `treemap-branch-with-value`, `require-acc-title`, `low-contrast-style` | Experimental |
| Venn | `venn-beta` | ✅ | `no-experimental`, `venn-duplicate-set`, `venn-non-positive-size`, `venn-single-set`, `venn-self-union`, `venn-no-sets`, `venn-duplicate-union` | Experimental; `set`/`union` declarations are never deduplicated |
| Ishikawa | `ishikawa-beta` | ✅ | `no-experimental`, `ishikawa-no-causes`, `ishikawa-empty-category`, `ishikawa-deep-nesting`, `ishikawa-duplicate-sibling` | Experimental; one problem node, and every later line nests under it |
| Wardley map | `wardley-beta` | ✅ | `no-experimental`, `wardley-undefined-component`, `wardley-orphan-component`, `wardley-no-components`, `wardley-mixed-coordinate-scale`, `wardley-duplicate-component`, `require-acc-title` | Experimental |
| Tree view | `treeView-beta` | ✅ | `no-experimental`, `treeview-no-nodes`, `treeview-duplicate-sibling`, `require-acc-title` | Experimental; indented or `├──` box-drawing form, node labels quoted or bare (bare needs mermaid ≥ 11.16) |
| Swimlane | `swimlane-beta` | ✅ | `duplicate-ids`, `no-experimental`, `no-duplicate-edges`, `no-self-loop`, `no-empty-labels`, `no-orphan-nodes`, `no-duplicate-node-declarations`, `require-acc-title`, `low-contrast-style` | Experimental; flowchart syntax with each `subgraph` drawn as a lane, so the flowchart node and edge rules apply |
| Railroad | `railroad-beta` / `railroad-ebnf-beta` / `railroad-abnf-beta` / `railroad-peg-beta` | ✅ | `no-experimental`, `railroad-duplicate-rule`, `require-acc-title` | Experimental; EBNF, ABNF and PEG notations each have a keyword, and the bare one takes mermaid's own constructor form |
| Cynefin | `cynefin-beta` | ✅ | `no-experimental`, `require-acc-title` | Experimental |
| Use case | `usecase-beta` | ✅ | `no-experimental`, `require-acc-title`, `low-contrast-style` | Experimental; needs mermaid ≥ 12.0 |
| Agentflow | `agentflow` / `agentflow-beta` | ✅ | `duplicate-ids`, `no-experimental`, `no-duplicate-edges`, `no-self-loop`, `no-empty-labels`, `no-orphan-nodes`, `no-duplicate-node-declarations`, `require-acc-title`, `low-contrast-style` | Needs mermaid ≥ 12.0 (the bare keyword ≥ 12.4); not trusted to the Rust fast path — always checked by mermaid.js. Declares nodes and edges in flowchart syntax, so the flowchart node and edge rules apply, with a `flow` container sharing the node id namespace. `no-experimental` flags the `-beta` spelling only |
| ZenUML | `zenuml` | ❌ | - | Not bundled in mermaid 12 (it needs the separate [`@mermaid-js/mermaid-zenuml`](https://www.npmjs.com/package/@mermaid-js/mermaid-zenuml) package), so verdicts are unreliable: a block the Rust fast path accepts passes without mermaid.js checking it, and a broken one is reported as ``unknown diagram type `zenuml` `` rather than at its defect. See [#212](https://github.com/jasonworden/mermaid-lint/issues/212) |

The table is only true of one mermaid release, so `@mermaid-lint/core` pins
mermaid exactly (12.4.1) rather than accepting a range. The newest rows are the
reason: `usecase-beta` and `agentflow` arrived in mermaid 12, `swimlane-beta`,
`railroad-beta` and `cynefin-beta` in 11.16, and `venn-beta`, `ishikawa-beta`,
`wardley-beta`, `treeView-beta` and `eventmodeling` in 11.15. An older mermaid
rejects each of those with "No diagram type detected". Under a floating range a
consumer could resolve one and see valid diagrams reported as errors, so the
pin is what makes the table above a guarantee instead of an observation.

`no-experimental` picks up every `*-beta` type automatically, so those warn
without any per-type wiring.

The keywords in this table, with a readable name and a mermaid.js.org syntax
page for each, are exported from `@mermaid-lint/core` as `DIAGRAM_TYPE_INFO`
and `getDiagramTypeInfo(keyword)`, for sites that caption each diagram by its
type; see the [core README](packages/core/README.md#type-detection).

## Performance

The Rust/WASM fast path avoids the fixed mermaid.js + jsdom startup cost for
valid diagrams of most types, while mermaid.js remains the authoritative
fallback for parser errors, for precise line/column diagnostics, and for the
types the fast path under-checks (class and mindmap diagrams among them).

See [docs/performance.md](docs/performance.md) for benchmarks, parser-accuracy
checks, and reproduction steps.

## Further reading

Posts on [jasonworden.com](https://jasonworden.com/blog/) about how
mermaid-lint works and why:

- [Introducing mermaid-lint: Stop Shipping Broken Diagrams](https://jasonworden.com/blog/introducing-mermaid-lint/)
- [How to Add Markdown and Mermaid Linting to an Astro Blog](https://jasonworden.com/blog/lint-markdown-and-mermaid-in-astro/)
- [Introducing astro-mermaid-starter: An Astro Template for Sites Full of Diagrams](https://jasonworden.com/blog/introducing-astro-mermaid-starter/):
  the same setup as a ready-to-use Astro template, with a live demo at
  [astro.mermaidlint.com](https://astro.mermaidlint.com)
- [Trusting a Fast Parser That Disagrees With the Official One](https://jasonworden.com/blog/trusting-a-fast-parser/):
  how the Rust/WASM fast path is checked against mermaid.js
- [Publishing to npm, the VS Code Marketplace and Open VSX Without Tokens](https://jasonworden.com/blog/publishing-without-tokens/):
  the trusted-publishing setup this repo releases with
- [Let Your Agent Check Its Own Mermaid Diagrams](https://jasonworden.com/blog/mermaid-lint-mcp-server/):
  the MCP server
- [A Mermaid Formatter That Only Touches Whitespace](https://jasonworden.com/blog/formatting-mermaid-diagrams/):
  `mermaid-lint fmt` and the Prettier plugin

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, every check CI runs and its
local command, and the pull request title convention.

```bash
pnpm install
pnpm test                              # vitest (core + cli + vitest adapter)
pnpm --filter @mermaid-lint/jest test  # jest adapter
pnpm lint                              # biome
```
