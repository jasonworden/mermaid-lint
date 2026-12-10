# @mermaid-lint/mcp

[Model Context Protocol](https://modelcontextprotocol.io) server for [mermaid-lint](https://github.com/jasonworden/mermaid-lint). Gives AI coding agents (Claude Code, Cursor, VS Code, …) a `validate_mermaid` tool, so they can check a Mermaid diagram as they write it instead of handing you one that fails to render.

It runs the same engine as the `mermaid-lint` CLI, with mermaid.js itself as the authority on syntax, so the tool and the CLI give the same verdict for the same diagram.

**[Full docs and examples →](https://github.com/jasonworden/mermaid-lint)**

## Setup

The server speaks MCP over stdio. Point your client at it with `npx`; nothing to install first.

Claude Code:

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp
```

Cursor, VS Code, Claude Desktop, and other clients that read an `mcpServers` block:

```json
{
  "mcpServers": {
    "mermaid-lint": {
      "command": "npx",
      "args": ["-y", "@mermaid-lint/mcp"]
    }
  }
}
```

Requires Node.js 22.12 or newer.

## The `validate_mermaid` tool

| Input | Type | Description |
| --- | --- | --- |
| `diagram` | `string` | Mermaid source: a bare diagram, or Markdown containing fenced `mermaid` blocks. |
| `strict` | `boolean` | Optional. Treat warnings as failures. Defaults to `false`. |

It returns `{ ok, errors, warnings }`, both as structured content and as JSON text:

```json
{
  "ok": false,
  "errors": [
    {
      "line": 2,
      "column": 11,
      "message": "sequence message is missing a colon",
      "raw": "Parse error on line 2:\n...  Alice->>Bob hello\n----------------------^\nExpecting 'TXT', got 'NEWLINE'",
      "suggestion": "  Alice->>Bob: hello",
      "fixable": true,
      "ruleId": "mermaid",
      "severity": "error"
    }
  ],
  "warnings": []
}
```

- **`ok`** — `true` when there are no errors, and under `strict` no warnings either.
- **`errors`** — syntax errors (`ruleId: "mermaid"`), plus [semantic rules](https://github.com/jasonworden/mermaid-lint/blob/main/docs/semantic-rules.md) whose severity is `error`, such as `duplicate-ids`.
- **`warnings`** — semantic findings: the diagram parses but likely renders wrong, such as a self-loop.

Each entry carries a 1-indexed `line` and `column` in the text that was passed in, a `ruleId`, a `severity`, and a `message`. A syntax error also carries `raw` (mermaid.js's own message) and, when one fix is certain, the corrected line as `suggestion`.

An invalid diagram is a successful call with `ok: false`, not a tool error.

The tool only reads the text it is given. It applies the default rule severities and does not load a project's mermaid-lint config, so a project that re-levels rules can see a different warning set from its CLI run.

## Programmatic use

```ts
import { createServer, validateMermaid } from '@mermaid-lint/mcp';

const result = await validateMermaid({ diagram: 'flowchart LR\n  A --> B' });

// Or serve the tool over a transport of your own:
await createServer().connect(transport);
```
