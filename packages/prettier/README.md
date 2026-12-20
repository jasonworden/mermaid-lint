# @mermaid-lint/prettier-plugin

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

A [Prettier](https://prettier.io) 3 plugin that lays out Mermaid diagrams the
way [`mermaid-lint fmt`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting)
does: `mermaid` code fences in Markdown, and standalone `.mmd` and `.mermaid`
files. If your
repo already runs Prettier on save and in CI, this gets you `fmt`'s layout
without a second tool or a second check.

**[Full docs and examples →](https://mermaidlint.com)** · Why the formatter only touches whitespace: [A Mermaid Formatter That Only Touches Whitespace](https://jasonworden.com/blog/formatting-mermaid-diagrams/)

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
change. Requires Node.js 22.12 or newer and Prettier 3 (for Prettier 4, see
[below](#prettier-4)).

## What it does

The plugin declares two languages, each with its own parser, and one printer:
`mermaid` for a ` ```mermaid ` fence, and `mermaid-file` for a `.mmd` file.
Prettier's Markdown printer picks the formatter for a code fence by matching
the fence's info string against the plugin languages, so every ` ```mermaid `
fence is handed to this plugin; Prettier's own Markdown parser and printer are
left as they are.

A fence tagged ` ```mmd ` is left as Prettier leaves it without the plugin, as
`mermaid-lint fmt` leaves it: use it for Mermaid source you show as code and
want kept as written, such as a "before" example. (Up to 0.84.1 the plugin
formatted it.) To keep one ` ```mermaid ` fence as written, put
`<!-- prettier-ignore -->` on the line above it.

A `.mmd` or `.mermaid` file is one whole diagram. To format a file with
another extension, name the parser in your Prettier config:
`{ "overrides": [{ "files": "*.diagram", "options": { "parser": "mermaid" } }] }`.

### Prettier 4

Prettier 4 is an alpha, and the plugin's peer range is Prettier 3 alone until
it is released. Tried by hand on `4.0.0-alpha.13`, the plugin loads and
formats, and its test suite passes but for one case: a fence in a list item
with a line that lacks the item's indentation. Prettier 3 ends the fence at
that line and the plugin leaves the diagram alone; Prettier 4 keeps the fence
whole, so the plugin formats it. CI runs Prettier 3 only.

The printer is a thin transport over `@mermaid-lint/core`'s formatter, the
same one behind `mermaid-lint fmt` and the MCP server's `format_mermaid` tool,
so the layout is `fmt`'s:

- **Only whitespace changes**: indentation by block nesting, trailing
  whitespace, and runs of blank lines. A formatted diagram renders as the
  original did.
- **Only the diagram types `fmt` lays out**: blocks are indented by nesting
  (flowchart, sequence, state, class, block, ER, C4, requirement and more),
  and statements one level under the header in the types with no blocks
  (gantt, journey, pie, gitGraph and more). The types whose indentation is
  structure (mindmap, kanban and others) are left byte for byte. The full
  list is in [Formatting](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting).
- A diagram **`fmt` declines** (blocks that do not balance, a string left
  open, an inline block-beta `block`) is left as it is, and so is one with a
  **`%% mermaid-lint-fmt: off`** line.
- The trailing whitespace mermaid reads, such as after a flowchart
  `subgraph S ` header, is kept. (Prettier on its own trims it from a fence,
  which changes the subgraph's id.)

The result is stable under a second Prettier pass.

## Configuration

The plugin reads the same [mermaid-lint config](https://github.com/jasonworden/mermaid-lint/blob/main/docs/configuration.md)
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
  rewrites a tilde fence with backticks, with or without this plugin.) Why
  not fixed: the only way to see the marker would be to replace Prettier's
  Markdown printer, which the plugin deliberately leaves alone (see
  [Design notes](#design-notes)). `fences: []` is still honored, since that
  needs no marker.
- **A block mixing CRLF and LF.** `fmt` leaves it alone; Prettier makes the
  file's line endings uniform before any plugin runs, and the plugin then
  formats the block. A file that uses CRLF throughout is formatted as `fmt`
  formats it when Prettier keeps CRLF (`"endOfLine": "auto"` or `"crlf"`).
  Why not fixed: by the time the plugin runs, the mix is gone. `fmt` declines
  such a block only because it will not pick an ending for you; Prettier has
  already picked one.
- **A line lacking the fence's indentation** (inside a list item, say). `fmt`
  declines the block. CommonMark, which Prettier follows, ends the list item,
  and the fence with it, at that line; the plugin is handed only the part
  before it, which does not balance, so it leaves it alone, and Prettier
  reflows the rest as CommonMark reads it. Why not fixed: the diagram is left
  alone either way; what changes is Prettier's reading of the Markdown, which
  is what it does without this plugin too.
- **Trailing whitespace on a fence's last line.** `fmt` keeps the tail of
  every line in most types (all but C4, block-beta, pie, gitGraph, packet,
  architecture, radar, info, cynefin, usecase, wardley and zenuml), because
  their parsers can read it: a gantt `todayMarker off ` on the last line loses
  its space, and with it the marker. Prettier's Markdown
  printer ends the fence's body with a line break of its own, which trims
  the last line, so `prettier --check` asks to drop a tail that `fmt --check`
  keeps. Why not fixed: the trim happens after the plugin returns, in a
  printer the plugin deliberately leaves alone. A `.mmd` file is not
  affected.
- **A `mermaid` fence in a blockquote.** Prettier hands the plugin a
  `mermaid` fence inside a `>` blockquote, and nothing tells the plugin where
  the fence sits, so it is formatted. `fmt` does not look for it. Why not
  fixed: the change is still whitespace only, so the diagram renders as
  before, and `fmt` never touches that fence, so the two tools never undo
  each other; at worst `prettier --check` asks for a change `fmt --check`
  does not. `<!-- prettier-ignore -->` above the fence keeps it as written.

Everything else (fence indentation inside lists, `fmt.indent: 2` and `"tab"`,
declined diagrams, the fmt-off directive, other diagram types, `.mmd` files
with or without a final newline) gives the same result as `fmt`.

## Design notes

- **Two languages, so a fence's tag and a file's extension stay apart.**
  Prettier matches a fence's info string against a language's extensions as
  well as its name and aliases, and does not tell the parser which matched.
  With one language owning both `mermaid` and `.mmd`, a ` ```mmd ` fence was
  formatted like a `mermaid` one. So `mermaid` has the name and alias, and
  `mermaid-file` has the extension: a ` ```mmd ` fence reaches the second
  one's parser as a fence, which leaves it alone, and `prettier .` still
  finds `.mmd` and `.mermaid` files by extension. `mermaid` is listed first,
  so a ` ```mermaid ` fence, which also matches the `.mermaid` extension,
  goes to it.
- **Languages, not a Markdown override.** Declaring a `mermaid` language is
  enough for Prettier's Markdown printer to hand over each `mermaid` fence's
  body, with the fence and any list-item or blockquote indentation handled by
  Prettier. Overriding Prettier's Markdown parser or printer would let the
  plugin see more (the fence marker, line endings before normalization), but
  it would also take over every Markdown file in the project and break with
  Prettier's own changes to Markdown. The cost is the short list above.
- **No layout logic of its own.** The printer calls core's `formatBlockBody`
  for a fence's body and `formatText` (in `.mmd` mode) for a whole file, as
  `mermaid-lint fmt` and the MCP `format_mermaid` tool do. A layout change
  lands in core once, and all three move together. Tests hold the plugin's
  output to the built CLI's `fmt`, byte for byte.
- **`fmt.indent`, not Prettier's `tabWidth`/`useTabs`.** Following Prettier's
  options would make `prettier --check` and `fmt --check` disagree in any repo
  whose Prettier indent differs from its mermaid-lint one (Prettier's default
  is 2, `fmt`'s is 4). One setting, in one place, keeps them in step.
- **The config is read in the parser.** Prettier allows an async parser but
  not an async printer, and core's `findConfig` is async. The config is looked
  up from Prettier's `filepath`, nearest file first, on every call, so an
  editor that keeps Prettier loaded sees an edit to a JSON config at once.
- **A bad config fails the file.** Formatting with the defaults instead would
  hand back a layout the project's own `fmt --check` rejects, with no clue why.
- **JavaScript configs are off by default.** Prettier runs on save in editors,
  in whatever project is open. Running that project's JavaScript to learn an
  indent width is a trust decision, so it is the user's, through
  `mermaidLintAllowJsConfig`, as the MCP server's `--allow-js-config` is.
- **Line breaks keep the whitespace `fmt` keeps.** Each line break is a
  Prettier `hardline`, which takes the surrounding indentation and trims the
  line before it, so a blank line in an indented fence stays empty. After a
  line `fmt` kept trailing whitespace on (it does so only where mermaid reads
  it, as on `subgraph S `), the break is a `literalline`, which does not trim.
  Prettier without this plugin trims that whitespace from every fence line,
  which changes the subgraph's id.

## Not a lint fixer

This plugin is for Prettier only. Formatting can change a diagram's line
count, so `fmt`'s layout is never wired into the markdownlint, remark or
textlint fixers, which keep lines where they are. Those integrations can
instead *report* an unformatted diagram; see their READMEs.
