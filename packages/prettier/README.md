# @mermaid-lint/prettier-plugin

A [Prettier](https://prettier.io) 3 plugin that lays out Mermaid diagrams the
way [`mermaid-lint fmt`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting)
does: `mermaid` code fences in Markdown, and standalone `.mmd` files. If your
repo already runs Prettier on save and in CI, this gets you `fmt`'s layout
without a second tool or a second check.

**[Full docs and examples →](https://github.com/jasonworden/mermaid-lint)**

## Setup

```bash
npm install --save-dev prettier @mermaid-lint/prettier-plugin
```

```json
{
  "plugins": ["@mermaid-lint/prettier-plugin"]
}
```

That is all. `prettier --write .` now formats the diagrams in your Markdown and
your `.mmd` files, and `prettier --check .` fails on one that `fmt` would
change. Requires Node.js 22.12 or newer and Prettier 3.

## What it does

The plugin declares a `mermaid` language (extension `.mmd`, alias `mermaid`)
with its own parser and printer. Prettier's Markdown printer picks the
formatter for a code fence by matching the fence's info string against the
plugin languages, so every ` ```mermaid ` fence is handed to this plugin;
Prettier's own Markdown parser and printer are left as they are.

The printer is a thin transport over `@mermaid-lint/core`'s formatter, the
same one behind `mermaid-lint fmt` and the MCP server's `format_mermaid` tool,
so the layout is `fmt`'s:

- **Only whitespace changes**: indentation by block nesting, trailing
  whitespace, and runs of blank lines. A formatted diagram renders as the
  original did.
- **Only the diagram types `fmt` lays out** (flowchart, sequence, state,
  class, block, ER, C4 and requirement diagrams). Every other type is left
  byte for byte.
- A diagram **`fmt` declines** (blocks that do not balance, a string left
  open, an inline block-beta `block`) is left as it is, and so is one with a
  **`%% mermaid-lint-fmt: off`** line.
- The trailing whitespace mermaid reads, such as after a flowchart
  `subgraph S ` header, is kept. (Prettier on its own trims it from a fence,
  which changes the subgraph's id.)

The result is stable under a second Prettier pass.

## Configuration

The plugin reads the same [mermaid-lint config](https://github.com/jasonworden/mermaid-lint#configuration)
as the CLI: the one nearest the file being formatted, checked the way the CLI
checks it.

- `fmt.indent` sets one indentation level (1 to 8 spaces, or `"tab"`;
  default 4). Prettier's own `tabWidth` and `useTabs` do not apply, so the
  plugin and `fmt --check` agree.
- `fences: []` turns off formatting inside Markdown, as it does for `fmt`.
  `.mmd` files are still formatted.
- An invalid config fails the file with a `mermaid-lint config error: ...`
  message, as `mermaid-lint fmt` exits 2 on one.

**JavaScript configs** (`.mermaidlintrc.js`, `mermaid-lint.config.mjs`, ...)
are not run by default: formatting a file should not run code from the project
it sits in. Such a config fails the file, with a message saying so. If you
trust the project, allow it in your Prettier config:

```json
{
  "plugins": ["@mermaid-lint/prettier-plugin"],
  "mermaidLintAllowJsConfig": true
}
```

## Where it can't match `fmt`

Prettier owns the Markdown around a fence, and it decides some things before a
plugin sees the diagram. In these cases, all of them tested, `fmt --check`
and `prettier --check` can disagree on a file:

- **The config's `fences` naming one marker.** Prettier does not tell a plugin
  which marker a fence used, so with `"fences": ["backtick"]` the plugin still
  formats a `~~~mermaid` fence that `fmt` leaves alone. (Prettier itself
  rewrites a tilde fence with backticks, with or without this plugin.)
- **A block mixing CRLF and LF.** `fmt` leaves it alone; Prettier makes the
  file's line endings uniform before any plugin runs, and the plugin then
  formats the block. A file that uses CRLF throughout is formatted as `fmt`
  formats it when Prettier keeps CRLF (`"endOfLine": "auto"` or `"crlf"`).
- **A line lacking the fence's indentation** (inside a list item, say). `fmt`
  declines the block. CommonMark, which Prettier follows, ends the list item,
  and the fence with it, at that line; the plugin is handed only the part
  before it, which does not balance, so it leaves it alone, and Prettier
  reflows the rest as CommonMark reads it.
- **` ```mmd ` fences and fences in a blockquote.** Prettier matches a fence's
  info string against the language's extensions too, so a ` ```mmd ` fence is
  formatted, and so is a `mermaid` fence inside a `>` blockquote. `fmt` looks
  for neither.

Everything else (fence indentation inside lists, `fmt.indent: 2` and `"tab"`,
declined diagrams, the fmt-off directive, other diagram types, `.mmd` files
with or without a final newline) gives the same result as `fmt`.

## Not a lint fixer

This plugin is for Prettier only. Formatting can change a diagram's line
count, so `fmt`'s layout is never wired into the markdownlint, remark or
textlint fixers, which keep lines where they are. Those integrations can
instead *report* an unformatted diagram; see their READMEs.
