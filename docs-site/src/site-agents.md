# mermaidlint.com for agents

mermaid-lint checks, fixes and formats Mermaid diagrams in Markdown, `.mmd` and
`.mermaid` files. This file says how to use its docs, and what to use to lint a
diagram.

## Lint a diagram

- **Read [skill.md](https://mermaidlint.com/skill.md) first.** It has the MCP
  tools, the matching commands, and their limits.
- **MCP server:** `npx -y @mermaid-lint/mcp`, over stdio. It runs on the user's
  machine. [Setup](https://mermaidlint.com/docs/integrations/mcp.md).
- **Command line:** `npx @mermaid-lint/cli check <file>`.

## Read the docs

- **To answer one question, search.** The docs MCP server at
  `https://mcp.mermaidlint.com/mcp` has `search_docs`, which finds pages by
  keyword, and `get_page`, which returns one as Markdown. It only reads the
  docs; it does not lint.
- **Without it, start at [llms.txt](https://mermaidlint.com/llms.txt)**, which
  lists every page, and fetch only the pages you need.
- **Ask for Markdown.** A docs, rule or API page has a Markdown version at its
  URL with `.md` in place of the last slash:
  `https://mermaidlint.com/docs/cli/` is also
  `https://mermaidlint.com/docs/cli.md`.
- **Load a whole set only when you need all of it.**
  [Docs](https://mermaidlint.com/_llms-txt/docs.txt),
  [rules](https://mermaidlint.com/_llms-txt/rules.txt) and
  [core API](https://mermaidlint.com/_llms-txt/core-api-reference.txt) are one
  file each. [llms-full.txt](https://mermaidlint.com/llms-full.txt) is all of
  them, and too long for most context windows.

## What to know as you read

- **Every diagram is its `mermaid` source**, so you can reuse it. Some are wrong
  on purpose: a rule's page shows an incorrect example, then a correct one.
- **A rule's page is at `/rules/<rule-id>.md`**, under the id a finding names.
  `mermaid` is a syntax error and has no page. A `mermaid/<CODE>` id is one of
  mermaid's own warnings, covered by
  [mermaid-warnings](https://mermaidlint.com/rules/mermaid-warnings.md).
- **The docs describe the latest release.** If the user's version is older,
  trust `npx @mermaid-lint/cli --help` in their project over a page here.

## Where to start

- [Getting started](https://mermaidlint.com/docs/getting-started.md)
- [CLI](https://mermaidlint.com/docs/cli.md)
- [Configuration](https://mermaidlint.com/docs/configuration.md)
- [Rules](https://mermaidlint.com/rules.md)
- [CI and pre-commit](https://mermaidlint.com/docs/cli/ci-and-precommit.md)

The source, and where to report a problem:
<https://github.com/jasonworden/mermaid-lint>
