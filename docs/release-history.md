# Release history

This is a selective map of the releases that most changed what mermaid-lint is
or how people use it. It is intentionally not a full changelog.

```mermaid
timeline TD
    title mermaid-lint
    v0.1 : CLI + core extraction
    v0.2 : Globs, .mdx/.mmd, JSON output
    v0.5 : Rust WASM fast path + JS fallback parity harness
    v0.6 : GitHub Action
    v0.7 : stdin, --include/--exclude, --no-gitignore
    v0.9 : remark / unified plugin
    v0.10 : markdownlint custom rule
    v0.11 : VS Code extension
    v0.12 : custom file extensions (--ext)
    v0.13 : shared markdown adapter + textlint rule
    v0.14 : CommonMark fence support + hosted API docs
    v0.17 : broader semantic rule set + per-rule severity
    v0.23 : adapter parity rollup: per-rule config + host autofix coverage across the Markdown integrations
    v0.35 : expanded semantic coverage (journey, timeline, C4Context, experimental diagrams) + docs consistency guards
    v0.41 : Node.js floor raised to 22 (Node 20 dropped)
    v0.54 : mermaid 12 (use case + agentflow diagrams) + Node.js floor raised to 22.12
    v0.57 : SARIF output, --changed / --since, --cache, published pre-commit hooks
    v0.60 : MCP server for AI coding agents, with a validate_mermaid tool that honors project config
    v0.62 : breaking change to --format json, which now uses core's diagnostic field names (ruleId, column, warning)
    v0.68 : mermaid-lint check (lint + fmt --check in one run) and mermaid-lint fix (--fix, then fmt)
    v0.69 : check and fix gain stdin, --diff, check --format json/sarif and --cache; MCP tidy_mermaid (fix, then format, in one call)
    v0.70 : fmt trims whitespace in diagram types with no nesting (gantt, pie, gitGraph, ...); MCP rule resources and a tidy_diagram prompt
    v0.71 : "mermaid": "project" validates with the project's own installed mermaid, in the CLI, MCP server, adapters and VS Code extension
    v0.77 : "mermaid": "project" accepts a project's mermaid 13 beta (experimental), validated by mermaid 13 alone
    v0.79 : mermaid 13 is the bundled, default parser; mermaid 12 becomes a legacy pipeline behind "mermaid": "project"
    v0.84 : mermaid 12 support removed (0.83 is the last release that lints with it); mermaid 13 is the only parser, and twelve rules it makes moot are gone
    v0.87 : the CLI is also on npm as mermaid-lint, the same tool as @mermaid-lint/cli
```

The `v0.9` milestone refers to the `remark` plugin surface in the
[unified](https://unifiedjs.com/) ecosystem
([repo](https://github.com/unifiedjs/unified)).

## What belongs here

Add an entry when a release materially changes mermaid-lint's user-facing
capabilities, integrations, validation model, or maintenance surface.

Good candidates:

- a new integration surface such as the GitHub Action, VS Code extension, MCP
  server, or a new lint/test runner adapter
- a validation-model change such as the Rust fast path, semantic rules, or a
  new family of supported diagram checks
- a docs or distribution milestone that changes how the project is consumed or
  maintained

## Maintenance

Not every release needs an entry. This page is for notable releases, not for
every minor, patch, or follow-up housekeeping version.

A `vx.y.z` entry can act as a rollup of everything notable since the last
version that already has an entry here; it does not need to represent only
changes shipped in exactly that one version.

When a release is notable enough to change how people describe mermaid-lint in
docs, demos, or release notes, add or update a short entry here in the same
patch.
