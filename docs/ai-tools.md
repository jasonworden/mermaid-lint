# Use with AI tools

mermaid-lint works with AI coding agents in four ways: an agent can set it
up in a repository, lint the diagrams it writes, search these docs, and read
them as plain text. Two [agent skills](https://agentskills.io) cover the first
two.

## Have an agent add mermaid-lint to a repository

[`skills/add-mermaid-lint`](https://github.com/jasonworden/mermaid-lint/tree/main/skills/add-mermaid-lint) is an agent skill for one repository. It
tells the agent to fix the diagrams that fail today, to choose between a dev
dependency and the [action](ci-and-precommit.md#github-actions), and to put
the check in the CI job that fits, with a read-only token. Copy the folder
into your agent's skills directory (for Claude Code, `.claude/skills/`), then
ask the agent to add mermaid-lint to the repo.

## Lint diagrams from an AI tool

| Resource | What it does | Where |
|---|---|---|
| **MCP server** | Gives an agent tools to validate, fix and format a diagram as it writes it, and to explain a rule. It runs locally over stdio, with the same engine as the CLI. | [`@mermaid-lint/mcp`](../packages/mcp/README.md) |
| **CLI** | `mermaid-lint check` exits non-zero on a broken or unformatted diagram, so an agent that runs commands can check its own work. `--format json` gives it output to parse. | [CLI](cli.md), [JSON output](json-output.md) |

The quickest setup, in Claude Code:

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp
```

The [MCP server page](../packages/mcp/README.md#setup) has the setup for
Cursor, VS Code and other clients.

To tell an agent when to check a diagram and how, give it the
[`skills/mermaid-lint`](https://github.com/jasonworden/mermaid-lint/tree/main/skills/mermaid-lint) skill. It
covers the MCP tools and the matching commands, so it works with either. Copy
the folder into your agent's skills directory, or download its one file. For
Claude Code, in the project:

```bash
curl -fsSL --create-dirs -o .claude/skills/mermaid-lint/SKILL.md https://mermaidlint.com/skill.md
```

## Search these docs from an AI tool

`https://mcp.mermaidlint.com/mcp` is a remote MCP server for these docs. An
agent asks it "how do I configure mermaid-lint for vitest" and gets the pages
that answer, without loading the whole site. It is public and read-only, with
nothing to install and no sign-in.

| Tool | What it does |
|---|---|
| `search_docs` | Finds pages by keyword: a tool, a rule, a flag or a config key. Returns up to 8, each with the section that matched and an extract. |
| `get_page` | Returns one page as Markdown, by the path a search gave or its URL. |

In Claude Code:

```bash
claude mcp add --transport http mermaid-lint-docs https://mcp.mermaidlint.com/mcp
```

In Cursor, add it to `.cursor/mcp.json` in the project, or to
`~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "mermaid-lint-docs": {
      "url": "https://mcp.mermaidlint.com/mcp"
    }
  }
}
```

In VS Code, add it to `.vscode/mcp.json`:

```json
{
  "servers": {
    "mermaid-lint-docs": {
      "type": "http",
      "url": "https://mcp.mermaidlint.com/mcp"
    }
  }
}
```

It only reads the docs. To check a diagram, use
[`@mermaid-lint/mcp`](../packages/mcp/README.md), which runs on your machine;
the two work side by side. Each client address gets about 60 requests a
minute.

## Read these docs from an AI tool

The site publishes its pages as plain text, following the
[llms.txt](https://llmstxt.org/) convention. Every diagram in them is its
`mermaid` source, so a model can read and reuse it.

| File | What it holds |
|---|---|
| [`/llms.txt`](https://mermaidlint.com/llms.txt) | The index: what mermaid-lint is, where to start, links to the files below, and every page's Markdown version. |
| [`/AGENTS.md`](https://mermaidlint.com/AGENTS.md) | How an agent should use this site: what to read for which question, and what to lint with. |
| [`/skill.md`](https://mermaidlint.com/skill.md) | The skill above: how to check, fix and format a diagram. |
| [`/llms-full.txt`](https://mermaidlint.com/llms-full.txt) | Every page: these docs, every rule and the core API reference. |
| [`/llms-small.txt`](https://mermaidlint.com/llms-small.txt) | These docs and the rules, without notes, tips or the API reference, for a small context window. |
| [`/_llms-txt/docs.txt`](https://mermaidlint.com/_llms-txt/docs.txt) | These docs only: setup, the CLI, integrations and concepts. |
| [`/_llms-txt/rules.txt`](https://mermaidlint.com/_llms-txt/rules.txt) | Every semantic rule, with an incorrect and a correct example. |
| [`/_llms-txt/core-api-reference.txt`](https://mermaidlint.com/_llms-txt/core-api-reference.txt) | The `@mermaid-lint/core` API, generated from its types. |

Each docs, rule and API page also has a Markdown version of its own, at its
URL with `.md` in place of the last slash: this page's is
`https://mermaidlint.com/docs/ai-tools.md`. **Copy for LLM** under a page's
title copies that text, and **View as Markdown** opens it.

Give an agent `/llms.txt` and let it pick, or paste the one page or file the
task needs. Each response from the site also carries a `Link` header that names
`/llms.txt`, `/AGENTS.md` and `/skill.md`, so a tool that fetches any page can
find them.

A question box on this site is planned.
[Issue #408](https://github.com/jasonworden/mermaid-lint/issues/408) tracks
it.
