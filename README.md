# mermaid-lint 🧜‍♂️

<img src="packages/core/assets/favicon.svg" alt="" width="96" align="right">

Validate Mermaid diagrams embedded in Markdown files. Uses the official `mermaid.parse()` API — catches real syntax errors, not just missing diagram-type keywords.

**[jasonworden.com/mermaid-lint](http://jasonworden.com/mermaid-lint)**

The full documentation is at [mermaidlint.com](https://mermaidlint.com). To try it
without installing anything, paste a diagram into the
[playground](https://mermaidlint.com/playground/). For AI tools, the same docs are
plain text at [mermaidlint.com/llms.txt](https://mermaidlint.com/llms.txt); see
[Use with agents](docs/ai-tools.md).

[![npm version](https://img.shields.io/npm/v/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli)
[![npm downloads](https://img.shields.io/npm/dm/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli)
[![CI](https://github.com/jasonworden/mermaid-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/jasonworden/mermaid-lint/actions/workflows/ci.yml)
[![mermaid-lint](https://img.shields.io/github/actions/workflow/status/jasonworden/mermaid-lint/mermaid.yml?branch=main&label=mermaid-lint&labelColor=24292f&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI%2BPGRlZnM%2BPHBhdGggaWQ9ImhlYWQiIGQ9Ik0yNiAzNFYyM0MyNiAxMyA0MCA3IDYyIDRDNTQgMTAgNDYgMTggNDYgMjdWMzRaIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8%2BPGcgaWQ9ImJydXNoIj48dXNlIGhyZWY9IiNoZWFkIiBmaWxsPSIjZTIzZDc4IiBzdHJva2U9IiNlMjNkNzgiIHN0cm9rZS13aWR0aD0iMiIvPjxwYXRoIGQ9Ik0zMi41IDMwVjI1QzMyLjUgMTkgMzggMTQgNDUgMTFNMzkuNSAzMFYyN0MzOS41IDIzIDQyIDE5IDQ1LjUgMTciIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2E4MWY1NSIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48L2c%2BPG1hc2sgaWQ9ImdhcCI%2BPHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiBmaWxsPSIjZmZmIi8%2BPHVzZSBocmVmPSIjaGVhZCIgZmlsbD0iIzAwMCIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjYuNSIvPjwvbWFzaz48L2RlZnM%2BPHBhdGggZD0iTTMyIDUxVjU5IiBzdHJva2U9IiMwZTlmOGUiIHN0cm9rZS13aWR0aD0iOSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8%2BPHBhdGggZD0iTTE4IDM4SDQ2VjQwQTkgOSAwIDAgMSAzNyA0OUgyN0E5IDkgMCAwIDEgMTggNDBaIiBmaWxsPSIjZjA4YzAwIiBzdHJva2U9IiNmMDhjMDAiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxnIG1hc2s9InVybCgjZ2FwKSI%2BPHVzZSBocmVmPSIjYnJ1c2giIHRyYW5zZm9ybT0ibWF0cml4KC0xIDAgMCAxIDY0IDApIi8%2BPC9nPjx1c2UgaHJlZj0iI2JydXNoIi8%2BPC9zdmc%2B)](https://github.com/jasonworden/mermaid-lint/actions/workflows/mermaid.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![mermaid-lint MCP server on Glama](https://glama.ai/mcp/servers/jasonworden/mermaid-lint/badges/score.svg)](https://glama.ai/mcp/servers/jasonworden/mermaid-lint)

⚡ **Fast by default** — validates with the bundled mermaid 13, whose parser needs no DOM: about 100 ms to start and ~0.1 ms/diagram after that, for every diagram type. [See the benchmarks](docs/performance.md)

Catches real syntax errors as you type — here the [VS Code extension](packages/vscode) flagging an unterminated edge label in a `.mmd` file:

![Invalid Mermaid diagram flagged inline in VS Code](packages/vscode/media/demo-mmd.png)

## Quick start

```bash
npm install --save-dev mermaid-lint
npx mermaid-lint            # validate every Mermaid block in your git-tracked Markdown
```

Installing it pins the version in your lockfile, so CI and your machine run the
same one. To try it first, `npx mermaid-lint` also works with nothing installed.
([`@mermaid-lint/cli`](packages/cli) is the same tool under its longer name.)

There is nothing to configure. mermaid-lint discovers your `.md` / `.mdx` / `.markdown` / `.mdoc` / `.markdoc` / `.mmd` / `.mermaid` files, validates every ` ```mermaid ` block, and reports the precise line and column of any error:

```text
docs/architecture.md:42:5: error: sequence message is missing a colon (sequenceDiagram)
```

The exit code is non-zero on failure, so it drops straight into CI or a pre-commit hook. From here:

- **Editor** — [VS Code extension](packages/vscode/README.md): live squiggles as you type, for both ` ```mermaid ` blocks and standalone `.mmd` files
- **Tests** — [Vitest](packages/vitest/README.md) / [Jest](packages/jest/README.md) adapters: fail your test run on a broken diagram
- **Lint pipeline** — [remark](packages/remark/README.md) · [markdownlint](packages/markdownlint/README.md) · [textlint](packages/textlint/README.md)
- **Formatter** — [Prettier plugin](packages/prettier/README.md): `mermaid-lint fmt`'s layout on `prettier --write`
- **CI** — [GitHub Action](#github-actions) with inline PR annotations
- **Library** — `@mermaid-lint/core`: the programmatic API, with the full [API reference](https://mermaidlint.com/api/)

## Why mermaid-lint

mermaid-lint gives you actual Mermaid validation anywhere you write diagrams:

- 💥 Catches Mermaid **syntax errors** across all **35 diagram types**
- 📍 Reports the precise **line and column** of the error
- 🧠 Adds opt-in **semantic** warnings like duplicate node IDs
- 🌏 Reads names and labels in **any language**: Chinese, Japanese, Korean, Cyrillic, Greek, accented Latin and the rest are checked as ASCII is
- 🔧 **Auto-fixes** mechanical issues with `--fix`
- 🌈 Shows **editor squiggles** as you type in VS Code
- 🚀 Fits into **CI**, pre-commit hooks, and existing lint pipelines with one command

Plain Markdown linters don't validate diagram bodies — but mermaid-lint plugs
into the ones you already run: [markdownlint](packages/markdownlint/README.md), [remark](packages/remark/README.md),
and [textlint](packages/textlint/README.md) all gain Mermaid validation via a mermaid-lint rule.

## Packages

| Package | Published | Description |
|---|---|---|
| [`mermaid-lint`](packages/mermaid-lint) | [![npm](https://img.shields.io/npm/v/mermaid-lint.svg)](https://www.npmjs.com/package/mermaid-lint) | The command-line runner, under its short name |
| [`@mermaid-lint/cli`](packages/cli) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/cli.svg)](https://www.npmjs.com/package/@mermaid-lint/cli) | The command-line runner itself; `mermaid-lint` runs it |
| [`@mermaid-lint/remark`](packages/remark) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/remark.svg)](https://www.npmjs.com/package/@mermaid-lint/remark) | remark-lint plugin |
| [`@mermaid-lint/markdownlint`](packages/markdownlint) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/markdownlint.svg)](https://www.npmjs.com/package/@mermaid-lint/markdownlint) | markdownlint async custom rule |
| [`@mermaid-lint/textlint`](packages/textlint) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/textlint.svg)](https://www.npmjs.com/package/@mermaid-lint/textlint) | textlint rule (async) |
| [`@mermaid-lint/eslint-plugin`](packages/eslint) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/eslint-plugin.svg)](https://www.npmjs.com/package/@mermaid-lint/eslint-plugin) | ESLint plugin (mermaid 13) |
| [`@mermaid-lint/vitest`](packages/vitest) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/vitest.svg)](https://www.npmjs.com/package/@mermaid-lint/vitest) | Vitest adapter |
| [`@mermaid-lint/prettier-plugin`](packages/prettier) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/prettier-plugin.svg)](https://www.npmjs.com/package/@mermaid-lint/prettier-plugin) | Prettier plugin — formats `mermaid` fences and `.mmd` files with `mermaid-lint fmt`'s layout |
| [`@mermaid-lint/mcp`](packages/mcp) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/mcp.svg)](https://www.npmjs.com/package/@mermaid-lint/mcp) | MCP server — `validate_mermaid`, `fix_mermaid`, `format_mermaid` and `tidy_mermaid` tools for AI coding agents |
| [`@mermaid-lint/jest`](packages/jest) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/jest.svg)](https://www.npmjs.com/package/@mermaid-lint/jest) | Jest adapter |
| [`@mermaid-lint/core`](packages/core) | [![npm](https://img.shields.io/npm/v/@mermaid-lint/core.svg)](https://www.npmjs.com/package/@mermaid-lint/core) | Core utilities (extract, validate, discover) — [API docs](https://mermaidlint.com/api/) |
| [`mermaid-lint-vscode`](packages/vscode) | [![VS Code Marketplace](https://img.shields.io/badge/Marketplace-VS%20Code-007ACC?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode) [![Open VSX](https://img.shields.io/open-vsx/v/mermaid-lint/mermaid-lint-vscode.svg?label=Open%20VSX)](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode) | VS Code extension — live squiggles in Markdown (`.md`, `.markdown`) blocks + standalone `.mmd` files |

> **Versioning note:** `mermaid-lint` and the published `@mermaid-lint/*` npm
> packages move in lockstep and share one version. `mermaid-lint-vscode` does **not** mirror that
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

Run `npx mermaid-lint fmt` to lay out diagrams: indent each statement under
its diagram's header and each block by nesting (subgraphs, sequence blocks,
state composites, class bodies, gantt and journey sections, and the like),
trim trailing whitespace in the types whose parsers never read it, and
collapse blank lines, in every type whose indentation means nothing to mermaid. Types where
it does (mindmap, kanban, treeView, ishikawa, treemap, venn) and data types
are left alone. Only whitespace changes, so diagrams render as before. Use
`fmt --check` in CI (`fmt --diff` also prints what would change), or
`mermaid-lint check`, which runs the lint and `fmt --check` in one pass;
`mermaid-lint fix` applies `--fix` and then `fmt`, the one fix for both. Like the
lint run, it ends with a summary line on stderr. See
[Formatting](docs/cli.md#formatting). markdownlint, remark, and textlint can
also report unformatted diagrams through an opt-in, report-only rule
(`mermaid-format`, or the `fmt` option), and the [Prettier plugin](packages/prettier/README.md)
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

mermaid-lint only requires Node.js ≥22.12, and `npx` runs it with no
`package.json`, so it works in any project regardless of language. See [docs/ci-and-precommit.md](docs/ci-and-precommit.md)
for Python/Go/Rust recipes, pre-commit hooks (`pre-commit`, husky + lint-staged),
and CI usage.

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

See [mermaid-lint-action](https://github.com/jasonworden/mermaid-lint-action) ([GitHub Marketplace](https://github.com/marketplace/actions/mermaid-lint)) for full options and inline PR annotation support.
To send findings to GitHub code scanning instead, upload `--format sarif`
output — see [docs/ci-and-precommit.md](docs/ci-and-precommit.md#github-code-scanning-sarif).

## Configuration

mermaid-lint auto-discovers a config file in your project root. Supported names (in priority order):

- `mermaid-lint.config.js` / `.cjs` / `.mjs`
- `.mermaidlintrc` / `.mermaidlintrc.json`
- `.mermaidlintrc.js` / `.cjs` / `.mjs`
- `package.json` → `"mermaidLint"` field

CLI flags always override config values. A starter template is provided at [`mermaid-lint.config.example.js`](mermaid-lint.config.example.js).

```json
{
  "files": ["docs/**/*.md"],
  "ignore": ["dist/**"],
  "strict": true,
  "rules": { "duplicate-ids": "error" },
  "fences": ["backtick", "tilde"]
}
```

mermaid-lint bundles mermaid 13 and validates with it. To get the verdict from the `mermaid` your project installs (13.x from 13.0.0), set `"mermaid": "project"`; see [Matching your mermaid version](docs/mermaid-version.md). mermaid 13 is the only major it lints with: **0.83.0 is the last release that supports mermaid 12**, so a project whose renderer is still on 12 pins mermaid-lint to 0.83.0.

The full reference, including the JavaScript form and the `package.json` form, is in [docs/configuration.md](docs/configuration.md).

## Integrations

### remark

- `npm install --save-dev @mermaid-lint/remark remark-lint`
- `.remarkrc.mjs`: `export default { plugins: ['remark-lint', '@mermaid-lint/remark'] };`
- See [packages/remark/README.md](packages/remark/README.md).

### markdownlint

- `npm install --save-dev @mermaid-lint/markdownlint markdownlint-cli2`
- `.markdownlint-cli2.mjs`: `export default { config: { default: true }, customRules: ['@mermaid-lint/markdownlint'] };`
- See [packages/markdownlint/README.md](packages/markdownlint/README.md).

### textlint

- `npm install --save-dev textlint @textlint/textlint-plugin-markdown @mermaid-lint/textlint`
- `.textlintrc.js`: `module.exports = { plugins: ['@textlint/markdown'], rules: { '@mermaid-lint/textlint': true } };`
- See [packages/textlint/README.md](packages/textlint/README.md).

### ESLint

- `npm install --save-dev eslint @eslint/markdown @mermaid-lint/eslint-plugin`
- `eslint.config.mjs`: `import markdown from '@eslint/markdown'; import mermaidLint from '@mermaid-lint/eslint-plugin'; await mermaidLint.preload(); export default [{ files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' }, ...mermaidLint.configs.recommended];`
- Lints with the bundled mermaid 13, as the CLI does; `preload({ mermaid: 'project' })` uses the project's mermaid 13 instead. See [packages/eslint/README.md](packages/eslint/README.md).

### VS Code extension

- `code --install-extension mermaid-lint.mermaid-lint-vscode`, or install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode) or [Open VSX](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode)
- See [packages/vscode/README.md](packages/vscode/README.md).

### Vitest

- `npm install --save-dev @mermaid-lint/vitest vitest`
- `mermaid.test.ts`: `import { defineMermaidTests } from '@mermaid-lint/vitest'; defineMermaidTests();`
- See [packages/vitest/README.md](packages/vitest/README.md).

### Jest

- `npm install --save-dev @mermaid-lint/jest jest`
- `mermaid.test.mjs`: `import { defineMermaidTests } from '@mermaid-lint/jest'; defineMermaidTests();`, run with `NODE_OPTIONS=--experimental-vm-modules`
- See [packages/jest/README.md](packages/jest/README.md).

### Prettier

- `npm install --save-dev prettier @mermaid-lint/prettier-plugin`
- Prettier config: `{ "plugins": ["@mermaid-lint/prettier-plugin"] }`
- See [packages/prettier/README.md](packages/prettier/README.md).

### MCP server (AI agents)

- `claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp`; any other MCP client takes `npx -y @mermaid-lint/mcp` in its `mcpServers` config
- See [packages/mcp/README.md](packages/mcp/README.md).

### Integration guides

Framework-specific setup notes live in [docs/integrations/README.md](docs/integrations/README.md).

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

- **Discovery:** `git ls-files -- '*.md' '*.mdx' '*.markdown' '*.mdoc' '*.markdoc' '*.mmd' '*.mermaid'` by default; `--all` falls back to recursive filesystem scan. Add extensions with `--ext crv,foo` or `extensions: ['crv']` in config to discover other fenced-Markdown file types (e.g. [Carve](https://github.com/markup-carve/carve) `.crv`). Files you name explicitly are always linted, whatever their extension. `--changed` / `--since <ref>` narrow any of these to the files git reports as changed (see [docs/cli.md](docs/cli.md#changed-files-only)).
- **Extraction:** Parses CommonMark fenced `mermaid` blocks — backtick (` ```mermaid ` ) and tilde (`~~~mermaid`) markers, variable-length fences (4+ chars, so a body can contain ` ``` `), CRLF, indentation, info-strings, and unclosed fences. A `mermaid` fence quoted inside another fence (a four-backtick block showing Markdown, say) is content, not a diagram; but a fence of any language left open above a `mermaid` fence is an error at that fence, because the diagram has become part of it and does not render. Restrict recognized markers with the [`fences`](#configuration) config option. Only `.mmd` files are treated as a single whole-file diagram — every other extension uses fenced-block extraction
- **Validation:** every diagram goes to `mermaid.parse()` of the bundled mermaid 13, which needs no DOM; its answer is the verdict, with the line and column mermaid reports. Nothing else gives a verdict. See [docs/mermaid-version.md](docs/mermaid-version.md).
- **Error messages:** the message is mermaid's own, which names the defect (``Unclosed node label: the `[` has no closing `]`.``). Where `--fix` would correct the line (a missing sequence-message colon, a single-dash flowchart arrow, …), the error also carries the corrected line as a suggestion, and so do a few mistakes `--fix` leaves alone (a mistyped diagram type, a lowercase direction, an unclosed label). See [docs/error-messages.md](docs/error-messages.md).

## Semantic rules

In addition to syntax errors, mermaid-lint runs semantic rules over diagrams
that `mermaid.parse()` accepts but which are legacy, ambiguous, or render
incorrectly. Each rule has a per-rule severity (`off` | `warn` | `error`), and
you can tune any rule via the [`rules` config key](#configuration).

See [docs/semantic-rules.md](docs/semantic-rules.md) for every rule by diagram
type, with default severities. Each rule has its own page on the docs site,
such as [`duplicate-ids`](https://mermaidlint.com/rules/duplicate-ids/),
showing a diagram the rule reports, the output, and the fix.

The rules read names in any script, not only ASCII. A node `可见的世界A`, a
participant `用户`, a state `État` or a class `Занятие` is one id wherever
mermaid takes it as one, so `世界A` and `A` are two nodes, and a name declared
twice is reported whatever it is written in. `--fix` works on them too, and
puts a sequence message's colon in place of a fullwidth one (`甲->>乙：你好`).
See [docs/semantic-rules.md](docs/semantic-rules.md#names-in-any-language).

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

Details (frontmatter placement, `fmt: off`, what `all` covers, file-scope
limits) are in [docs/semantic-rules.md](docs/semantic-rules.md#suppressions).

Disable everything for a run with `--no-semantic`.

## Diagram types

mermaid-lint validates all 35 Mermaid diagram types with mermaid's own
parser: `flowchart`/`graph`, `sequenceDiagram`, `classDiagram`,
`stateDiagram-v2`, `erDiagram`, `pie`, `gantt`, `gitGraph`, `journey`,
`mindmap`, `quadrantChart`, `requirementDiagram`, `C4Context`, `timeline`,
`kanban`, `eventmodeling`, `agentflow`, and the experimental `*-beta` types
(`xychart`, `sankey`, `block`, `packet`, `architecture`, `radar`, `treemap`,
`venn`, `ishikawa`, `wardley`, `treeView`, `swimlane`, `railroad`, `cynefin`,
`usecase`). ZenUML and YAML have rules of their own; the `json` diagram
gets mermaid's verdict but has no rules of its own.

See [docs/diagram-types.md](docs/diagram-types.md) for the table, notes on
each type, and why mermaid is pinned exactly.

## Performance

mermaid 13's parser needs no DOM, so a run costs about 100 ms of startup and
about 0.1 ms per diagram, whatever the diagram type.

See [docs/performance.md](docs/performance.md) for benchmarks, accuracy
checks, and reproduction steps.

## Further reading

Posts on [jasonworden.com](https://jasonworden.com/blog/) about how
mermaid-lint works and why:

- [Introducing mermaid-lint: Stop Shipping Broken Diagrams](https://jasonworden.com/blog/introducing-mermaid-lint/)
- [How to Add Markdown and Mermaid Linting to an Astro Blog](https://jasonworden.com/blog/lint-markdown-and-mermaid-in-astro/)
- [Introducing astro-mermaid-starter: An Astro Template for Sites Full of Diagrams](https://jasonworden.com/blog/introducing-astro-mermaid-starter/):
  the same setup as a ready-to-use Astro template, with a live demo at
  [merfolk-astro-starter.jasonworden.com](https://merfolk-astro-starter.jasonworden.com)
- [Trusting a Fast Parser That Disagrees With the Official One](https://jasonworden.com/blog/trusting-a-fast-parser/):
  how the Rust/WASM fast path mermaid-lint used with mermaid 12 (up to 0.83.0)
  was checked against mermaid.js
- [Publishing npm Packages and VS Code Extensions Without Tokens](https://jasonworden.com/blog/publishing-without-tokens/):
  the trusted-publishing setup this repo releases with
- [Let Your Agent Check Its Own Mermaid Diagrams with MCP](https://jasonworden.com/blog/mermaid-lint-mcp-server/):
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

## Maintainer

mermaid-lint is created and maintained by
[Jason Worden](https://github.com/jasonworden). Contributions are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md).

If mermaid-lint saves you time, you can sponsor the work on [GitHub Sponsors](https://github.com/sponsors/jasonworden) or [Ko-fi](https://ko-fi.com/jasonworden).
