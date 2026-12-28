---
name: mermaid-lint
description: Check, fix and format the Mermaid diagrams you write, with mermaid.js itself as the judge of syntax. Use whenever you write or edit a Mermaid diagram, in a Markdown file, a .mmd or .mermaid file, or a reply, before you show or save it, and when a diagram fails to render. Works through the mermaid-lint MCP server or the command line.
---

# Check the Mermaid diagrams you write

Mermaid is easy to get wrong in ways that only show when the diagram fails to
render. mermaid-lint parses it with mermaid.js itself and names the line and
column of each mistake. It also warns about diagrams that parse but likely
draw wrong, such as a node joined to itself.

To add mermaid-lint to a repository's CI, use the
[add-mermaid-lint](https://github.com/jasonworden/mermaid-lint/tree/main/skills/add-mermaid-lint)
skill instead.

## The loop

For every diagram you write or edit:

1. **Tidy it.** Pass the text to `tidy_mermaid`, or run
   `npx mermaid-lint fix <file>`. This makes the mechanical fixes and
   the layout.
2. **Fix what is left by hand.** Each finding has a line, a column and a
   message, and sometimes a `suggestion`. A suggestion that is not marked
   `fixable` is one reading of what was meant, so check it before you use it.
3. **Check the result** with `validate_mermaid`, or
   `npx mermaid-lint check <file>`. Repeat until it is clean: `ok` and
   `formatted` both true, or exit code 0. Read the warnings too: they do not
   fail the check unless the project is strict, but each is a likely mistake.
4. **Make sure something was checked.** With no diagram found, the check
   passes too. `diagramCount` (MCP) or `summary.diagrams` (JSON output) must
   not be 0. If it is, look at the fences and the file's extension.

Change syntax, not content: quote a label or rename an id, but keep the text a
reader sees. Do not switch a rule off to get a clean result unless the user
asks.

## With the MCP server

Use these tools if you have them. They return text and never write a file, so
save the result yourself.

| Tool | What it does | Inputs | Main results |
|---|---|---|---|
| `validate_mermaid` | Checks the text and changes nothing | `diagram`, `path?`, `strict?` | `ok`, `errors`, `warnings`, `diagramCount`, `formatted` |
| `tidy_mermaid` | Fixes and formats in one call | `diagram`, `path?`, `indent?`, `strict?` | `text`, `changed`, `skipped`, `validation` |
| `fix_mermaid` | Only the mechanical fixes | `diagram`, `path?`, `strict?` | `fixed`, `changed`, `validation` |
| `format_mermaid` | Only the layout: indentation and blank lines | `diagram`, `path?`, `indent?` | `formatted`, `changed`, `skipped` |
| `explain_rule` | What a rule catches, with a wrong and a right example; every rule when given none | `ruleId?` | `rules` |

- **`diagram`** is a bare diagram or a whole Markdown document. Reported lines
  are lines of the text you passed.
- **`path`** is the file the text is from or will be saved to. Pass it when
  there is one: it picks the project's config, and `.mmd` or `.mermaid` means
  one whole diagram, not Markdown. The file is never read.
- **`indent`** is best left out, so the project's own setting applies.
- **`formatted`** is true or false from `validate_mermaid`, and the new text
  from `format_mermaid`.

If you do not have the tools, use the command line below. To offer the user the
server, this adds it to Claude Code; the
[setup page](https://mermaidlint.com/docs/integrations/mcp/#setup) covers other
clients:

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp
```

## With the command line

It needs Node.js 22.12 or later, and nothing installed first.

| Task | Command |
|---|---|
| Check syntax, rules and layout | `npx mermaid-lint check docs/page.md` |
| The same, as JSON | `npx mermaid-lint check --format json docs/page.md` |
| Fix and format, written to the file | `npx mermaid-lint fix docs/page.md` |
| Only the mechanical fixes | `npx mermaid-lint --fix docs/page.md` |
| Only the layout | `npx mermaid-lint fmt docs/page.md` |
| Explain a rule | `npx mermaid-lint explain no-self-loop` |

- **Name the files.** With no path, a command covers every git-tracked
  Markdown and Mermaid file, and `fix` and `fmt` would rewrite them.
- **Text that is not in a file** goes in on stdin, with `-` as the path. `fix -`
  and `fmt -` write the result to stdout.
- **Exit codes:** 0 is clean, 1 means there are findings, 2 means the command
  could not run (a bad flag, a missing file, a config error).
- **In the JSON**, each file has `diagrams`. A syntax error is that diagram's
  `error`, rule findings are its `warnings`, and `line` counts from the top of
  the file. The [JSON reference](https://mermaidlint.com/docs/cli/json-output/)
  has the rest.

If the repository already has `mermaid-lint` or `@mermaid-lint/cli` installed
(they are the same tool), run that version through its package manager instead,
as its scripts do.

## Limits

- **A clean result is not a look at the picture.** The diagram parses and no
  rule found a problem. It can still be crowded, or say the wrong thing.
- **Only one-line mistakes are fixed for you**: a `->` arrow in a flowchart, a
  missing colon in a sequence message, an unclosed fence, and what a few rules
  report. The rest is yours to fix.
- **Some layouts are left alone.** In types such as `mindmap` and `kanban` the
  indentation is part of the meaning. `skipped` lists a diagram that could not
  be laid out safely.
- **The MCP server does not run JavaScript configs.** In a project whose config
  is JavaScript, a call fails with a `config error`. The user can start the
  server with `--allow-js-config` if they trust the project; do not add it for
  them. The command line does run them.
- **Each MCP call takes at most 1,000,000 characters.** Pass one file at a time.

## More

- Every rule, and how to suppress one: <https://mermaidlint.com/rules/>
- Configuration: <https://mermaidlint.com/docs/configuration/>
- The docs as plain text: <https://mermaidlint.com/llms.txt>
