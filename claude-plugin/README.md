# mermaid-lint plugin for Claude

A Claude plugin that adds the [mermaid-lint MCP server](../packages/mcp/README.md) (`@mermaid-lint/mcp`), so Claude can check a Mermaid diagram as it writes it instead of handing you one that fails to render.

It runs the server with `npx -y @mermaid-lint/mcp`, so it needs Node.js 22.12 or newer and nothing installed first. The tools it adds:

- `validate_mermaid` checks a diagram, or every `mermaid` fence in a Markdown file, with mermaid.js itself, plus mermaid-lint's semantic checks.
- `fix_mermaid` applies the mechanical fixes `mermaid-lint --fix` makes.
- `format_mermaid` lays a diagram out as `mermaid-lint fmt` does.
- `tidy_mermaid` does both, as `mermaid-lint fix` does.
- `explain_rule` says what a reported rule is for.

None of them write files; they return text for Claude to apply. The server reads your project's `.mermaidlintrc` the same way the CLI does, and never runs a JavaScript config unless you start it with `--allow-js-config`.

## Install

In Claude Code:

```bash
claude plugin marketplace add jasonworden/mermaid-lint
claude plugin install mermaid-lint@mermaid-lint
```

To add only the server, without the plugin:

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp
```

The tools, their inputs and their output are documented in the [MCP server README](../packages/mcp/README.md) and at [docs.mermaidlint.com](https://docs.mermaidlint.com).
