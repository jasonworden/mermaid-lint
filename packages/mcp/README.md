# @mermaid-lint/mcp

An MCP (Model Context Protocol) server that lets AI coding agents validate
Mermaid diagrams as they generate them. It exposes one tool,
`validate_mermaid`, backed by the same authoritative mermaid.js parser and
semantic rules the rest of mermaid-lint uses — so no custom-parser false
positives.

**[Full docs and examples →](https://github.com/jasonworden/mermaid-lint)**

## Install

```bash
npm install --save-dev @mermaid-lint/mcp
# or use without installing:
npx @mermaid-lint/mcp
```

## Configure your MCP client

The server speaks MCP over stdio. For Claude Desktop, Cursor, or another MCP
client, add:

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

Use `mermaid-lint-mcp` instead of `npx -y @mermaid-lint/mcp` when the package
is installed locally.

## Tool: `validate_mermaid`

Input:

| Field | Type | Description |
|---|---|---|
| `diagram` | string | Raw Mermaid diagram source. Pass the body only — no ```` ```mermaid ```` fence. |

Output:

```json
{
  "ok": true,
  "errors": [],
  "warnings": []
}
```

- `ok` is `false` when there is at least one error. Semantic warnings do not
  affect it.
- `errors` holds syntax errors (`ruleId: "mermaid"`) and `error`-severity
  semantic findings.
- `warnings` holds `warn`-severity semantic findings (e.g. `duplicate-ids`).
- Each entry has `{ ruleId, message, line, column }`, with 1-indexed positions
  in the diagram string that was passed in.

The result is returned both as structured content and as JSON text, so clients
without structured-tool support still see it.

Invalid input example:

```json
{
  "ok": false,
  "errors": [
    {
      "ruleId": "mermaid",
      "message": "expected a flowchart direction or a node",
      "line": 2,
      "column": 1
    }
  ],
  "warnings": []
}
```

## Library use

`createMcpServer()` and `validateMermaid()` are exported if you want to embed
the tool in an existing MCP server or call the validator directly:

```ts
import { validateMermaid } from '@mermaid-lint/mcp';

const result = await validateMermaid('flowchart TD\n  A --> B');
console.log(result.ok);
```
