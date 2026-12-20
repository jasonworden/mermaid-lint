# Mermaid Lint for VS Code

Live [Mermaid](https://mermaid.js.org/) diagram validation, right in the editor.
Invalid diagrams get red squiggles as you type — in Markdown fenced
` ```mermaid ` blocks **and** in standalone `.mmd` files.

Powered by [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core),
the same engine behind the `mermaid-lint` CLI, so the editor matches CI.

[![Open VSX](https://img.shields.io/open-vsx/v/mermaid-lint/mermaid-lint-vscode?label=Open%20VSX&logo=eclipseide)](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode)

## Install

- **VS Code** — [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode),
  or search _Mermaid Lint_ in the Extensions panel.
- **Cursor / VSCodium / Windsurf / Gitpod** (Open VSX) — [Open VSX listing](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode),
  or search _Mermaid Lint_ in the extensions panel.
- **CLI** — `code --install-extension mermaid-lint.mermaid-lint-vscode`

Requires VS Code 1.101 or newer (or an editor built on it): the extension runs
on the Node.js its host bundles, and needs Node.js 22.12+.

## Screenshots

Invalid block in a Markdown file — red squiggle + Problems-panel entry:

![Invalid mermaid block in a Markdown file](https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/vscode/media/demo-markdown.png)

Standalone `.mmd` file (coverage the markdownlint rule can't provide):

![Invalid standalone .mmd file](https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/vscode/media/demo-mmd.png)

## Features

- **Inline diagnostics** on invalid Mermaid in `.md` / `.markdown` fenced blocks
  and in `.mmd` files — hover for the error message.
- **Problems panel** entries that jump to the offending line. A mermaid 13
  warning that points elsewhere too (where a repeated name was first
  declared, say) lists that place as related information, one click away.
- **Debounced on-type validation** — see errors as you edit, not just on save.
- **Quick-fix code actions** — apply mermaid-lint's mechanical autocorrections
  (`--fix`) without leaving the editor.
- **Formatting** — Format Document (and format on save) lays out `.mmd`
  files the way [`mermaid-lint fmt`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting)
  does: whitespace only, never the text of a statement. Markdown is opt-in;
  see [Formatting](#formatting).
- **Config-aware** — respects your project's mermaid-lint config file
  (`.mermaidlintrc`, `mermaid-lint.config.js`, the `mermaidLint` key in
  `package.json`, …). `strict`, `semantic`, per-rule `rules`, `fences`,
  `fmt.indent`, `mermaid` and `render` settings all carry over from the CLI.
- **Your project's mermaid** — with `"mermaid": "project"` in the config, a
  diagram is judged by the `mermaid` your project installs, not the bundled
  copy. See [Using your project's mermaid](#using-your-projects-mermaid).

## Formatting

The extension formats Mermaid with the same engine as `mermaid-lint fmt`:
it indents statements under the header and blocks by nesting, trims trailing
whitespace where mermaid does not read it, and collapses blank lines, in every
type whose indentation means nothing to mermaid (in sankey it only collapses
blank lines). It changes whitespace only, and leaves types whose indentation
is structure (mindmap, kanban, treeView, ishikawa, treemap, venn) and the
other types it does not lay out as they are. Format Selection works too, and formats
every diagram the selection touches.

Indentation comes from `fmt.indent` in your mermaid-lint config file (1–8
spaces, or `"tab"`; default 4), not from the editor's tab size, so the editor
and `mermaid-lint fmt --check` in CI always agree.

### `.mmd` files

Format Document works on any `.mmd` file. If another extension also formats
Mermaid, VS Code asks which to use; to pick this one, and to format on save,
add to your `settings.json`:

```json
{
  "[mermaid]": {
    "editor.defaultFormatter": "mermaid-lint.mermaid-lint-vscode",
    "editor.formatOnSave": true
  }
}
```

### Markdown

In Markdown the extension only ever changes Mermaid blocks, but VS Code runs
one formatter per document, so it does **not** register as a Markdown formatter
by default. If it did, anyone who already formats Markdown with Prettier or
another extension, and never chose a default, would have Format Document and
format on save stop to ask which formatter to use.

You have two ways to format diagrams in Markdown:

- **Mermaid Lint: Format Mermaid diagrams in this file**
  (`mermaidLint.formatDiagrams`) from the Command Palette. It formats the
  diagrams and nothing else, whatever formatter Markdown uses.
- If you have no other Markdown formatter, turn on
  `mermaidLint.format.markdown` and make this extension Markdown's formatter:

  ```json
  {
    "mermaidLint.format.markdown": true,
    "[markdown]": {
      "editor.defaultFormatter": "mermaid-lint.mermaid-lint-vscode"
    }
  }
  ```

## Settings

| Setting | Default | Description |
|---|---|---|
| `mermaidLint.enable` | `true` | Enable/disable validation. |
| `mermaidLint.delay` | `300` | Debounce delay (ms) before validating after a change. |
| `mermaidLint.format.markdown` | `false` | Offer the extension as a Markdown formatter (it only changes Mermaid blocks). `.mmd` files are always formattable. |

Whether semantic warnings are reported (`semantic`), whether they are treated as
errors (`strict`), per-rule severity (`rules`, including off-by-default rules you
enable), recognized fence markers (`fences`), and the formatter's indentation
(`fmt.indent`) are all read from your project's
mermaid-lint config file rather than a VS Code setting, so behavior matches
`mermaid-lint` on the command line.

An invalid value for any of these settings shows one
`mermaid-lint config error: …` diagnostic on line 1 of each `.mmd` file and
each Markdown file with a Mermaid block, in place of its other findings, as the
CLI stops with a config error. Markdown files with no diagram are left alone.

### Using your project's mermaid

By default a diagram the fast parser rejects is judged by the `mermaid` the
extension bundles. If your docs are rendered with a different 12.x, set
`"mermaid": "project"` in the mermaid-lint config file (not a VS Code setting)
so the verdict comes from the `mermaid` your project installs:

```json
{ "mermaid": "project" }
```

It is resolved from the config file's directory, walking up through
`node_modules`. Another major, or no resolvable `mermaid`, is a config error on
the file rather than a silent fall back to the bundled copy. For a version other
than the bundled one, every diagram goes to `mermaid.parse()`, which is slower.
See [Matching your mermaid version](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md)
for the full rules.

### Workspace trust

Loading your project's `mermaid`, like running a JavaScript config, runs code
from the project, so the extension does it only when it is safe to:

- **`"mermaid": "project"`** is honored only in a
  [trusted workspace](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust),
  and only when the config file and the `mermaid` it resolves to are both
  inside the file's workspace folder. Otherwise the bundled copy is used, and
  a warning says why.
- **JavaScript configs** (`mermaid-lint.config.js`, `.mermaidlintrc.cjs`, …)
  are loaded only in a trusted workspace, and only from inside the workspace
  folder: never from a parent directory, and never for a file outside every
  workspace folder. Otherwise the defaults are used, and a warning names the
  config that was skipped. JSON and YAML configs, and `package.json`'s
  `mermaidLint` key, always load.

Granting trust re-lints open files, so the setting takes effect at once.

## Commands

- **Mermaid Lint: Re-lint open documents** (`mermaidLint.lintAllOpen`)
- **Mermaid Lint: Format Mermaid diagrams in this file** (`mermaidLint.formatDiagrams`)

## Running from source

This extension lives in the [mermaid-lint](https://github.com/jasonworden/mermaid-lint)
monorepo. Build it once:

```bash
pnpm install
pnpm -r build
```

**Try it in VS Code (F5):** open the repo at its root in VS Code and press `F5`
(Run and Debug → "Run mermaid-lint-vscode (Extension Host)"). A second window
opens with the extension loaded and the [`demo/`](demo) folder — open `demo.md`
or `bad.mmd` to see live squiggles, hover messages, Problems-panel entries, and
the `Cmd .` quick-fix. See [`demo/README.md`](demo/README.md) for a walkthrough.

**Try it from a terminal** (no launch config needed):

```bash
code --extensionDevelopmentPath="$PWD/packages/vscode" --disable-extensions \
  "$PWD/packages/vscode/demo"
```

### Testing

```bash
pnpm test                                    # unit tests (pure logic, via root vitest)
pnpm --filter mermaid-lint-vscode test:e2e   # real VS Code host (@vscode/test-electron)
```

The e2e suite launches a real VS Code, loads the built extension, and asserts
diagnostics on the fixtures. It downloads a VS Code build into `.vscode-test/`
(gitignored). On Linux/CI it must run under a virtual display (`xvfb-run`); CI
does this in the `e2e` job. See [`AGENTS.md`](AGENTS.md) for build/architecture
invariants before changing the core integration.

## Status

Published to the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mermaid-lint.mermaid-lint-vscode)
and [Open VSX](https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode)
under the install id `mermaid-lint.mermaid-lint-vscode`.

## Packaging & publishing

Merging an extension version bump to `main` publishes it:
[`publish-vscode.yml`](../../.github/workflows/publish-vscode.yml) builds the
`.vsix` and publishes it to the Marketplace and Open VSX through each
registry's trusted publishing, with no stored token. See
[`PUBLISHING.md`](PUBLISHING.md) for the full release runbook, including the
manual fallbacks if the workflow can't publish.

The `.vsix` is assembled by [`scripts/package-vsix.sh`](scripts/package-vsix.sh),
which stages a clean directory and installs `@mermaid-lint/core` from npm so
`vsce` can package a flat `node_modules` tree.

### Versioning

`mermaid-lint-vscode` is versioned independently from the lockstep
`@mermaid-lint/*` npm packages. The extension therefore does **not** rename
itself to match every npm release number, and it may skip or lag npm package
versions entirely.

What matters is the packaged core dependency: a `.vsix` should be built against
the published `@mermaid-lint/core` version it is meant to ship. In practice,
that means an extension release such as `0.13.0` can legitimately package
`@mermaid-lint/core@0.35.0` if that is the editor-facing behavior you want to
deliver. See [`PUBLISHING.md`](PUBLISHING.md) for the release flow.

## Relationship to `@mermaid-lint/markdownlint`

If you already use the [markdownlint](https://github.com/DavidAnson/markdownlint)
VS Code extension, [`@mermaid-lint/markdownlint`](https://www.npmjs.com/package/@mermaid-lint/markdownlint)
gives you Mermaid squiggles in `.md` files through that toolchain. This dedicated
extension additionally covers `.mmd` files and offers quick-fixes, and needs no
markdownlint configuration.
