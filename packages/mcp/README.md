# @mermaid-lint/mcp

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

[![mermaid-lint MCP server on Glama](https://glama.ai/mcp/servers/jasonworden/mermaid-lint/badges/score.svg)](https://glama.ai/mcp/servers/jasonworden/mermaid-lint)

[Model Context Protocol](https://modelcontextprotocol.io) server for [mermaid-lint](https://github.com/jasonworden/mermaid-lint). Gives AI coding agents (Claude Code, Cursor, VS Code, …) a `validate_mermaid` tool, so they can check a Mermaid diagram as they write it instead of handing you one that fails to render, and a [`fix_mermaid`](#the-fix_mermaid-tool) tool that applies the fixes `mermaid-lint --fix` makes, a [`format_mermaid`](#the-format_mermaid-tool) tool that lays a diagram out as `mermaid-lint fmt` does, a [`tidy_mermaid`](#the-tidy_mermaid-tool) tool that does both in one call as `mermaid-lint fix` does, and an [`explain_rule`](#the-explain_rule-tool) tool that says what a reported rule is for. For clients that show them, it also serves each rule's documentation as a [resource](#rule-resources) and a [`tidy_diagram`](#the-tidy_diagram-prompt) prompt.

It runs the same engine as the `mermaid-lint` CLI, with mermaid.js itself as the authority on syntax, so the tool and the CLI give the same verdict for the same diagram.

**[Full docs and examples →](https://mermaidlint.com)** · Why it's built this way: [Let Your Agent Check Its Own Mermaid Diagrams](https://jasonworden.com/blog/mermaid-lint-mcp-server/)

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

The server is also listed in the [official MCP registry](https://registry.modelcontextprotocol.io) as `io.github.jasonworden/mermaid-lint`, for clients that install from it.

## The `validate_mermaid` tool

| Input | Type | Description |
| --- | --- | --- |
| `diagram` | `string` | Mermaid source: a bare diagram, or Markdown containing fenced `mermaid` blocks. |
| `path` | `string` | Optional. The file the text is from, or will be written to. See [`path`](#path). |
| `strict` | `boolean` | Optional. Treat warnings as failures. Defaults to the project config's `strict`, else `false`. |

It returns `{ ok, errors, warnings, diagramCount, diagrams, engine, formatted }` (plus `formatHint` when the text is not formatted, and `config` when a project config was applied), both as structured content and as JSON text:

```json
{
  "ok": false,
  "errors": [
    {
      "line": 2,
      "column": 20,
      "message": "Expected a message text such as `: Hello`, got a line break; write a message as `<from><arrow><to>: <text>`, e.g. `Alice->>Bob: Hello`.",
      "suggestion": "  Alice->>Bob: hello",
      "fixable": true,
      "code": "UNEXPECTED",
      "ruleId": "mermaid",
      "severity": "error"
    }
  ],
  "warnings": [],
  "diagramCount": 1,
  "diagrams": [{ "type": "sequenceDiagram", "line": 1 }],
  "engine": { "core": "0.83.0", "mermaid": "13.0.0", "merman": "0.12.4" },
  "formatted": true
}
```

- **`ok`** — `true` when there are no errors, and under `strict` no warnings either.
- **`errors`** — syntax errors (`ruleId: "mermaid"`), plus [semantic rules](https://github.com/jasonworden/mermaid-lint/blob/main/docs/semantic-rules.md) whose severity is `error`, such as `duplicate-ids`.
- **`warnings`** — semantic findings: the diagram parses but likely renders wrong, such as a self-loop.
- **`diagramCount`** — how many diagrams were checked. See [What was checked](#what-was-checked).
- **`diagrams`** — one `{ type, line }` per diagram checked, in order: its detected type (`flowchart`, `sequenceDiagram`, …) and the 1-indexed line of the text it starts on.
- **`engine`** — the versions of `@mermaid-lint/core`, mermaid.js, and merman (the WASM fast path of the legacy mermaid 12 pipeline) that produced the verdict. A verdict depends on all three, so two results only agree if these match. Include them when you report a wrong verdict.
- **`formatted`** — whether the text is already laid out as [`format_mermaid`](#the-format_mermaid-tool) would lay it out, which is when `mermaid-lint fmt --check` passes on it. It is computed with the same `formatText` call `format_mermaid` makes, with the same `fences`, `.mmd`-or-Markdown mode and `fmt.indent`. A block the formatter leaves alone (a `%% mermaid-lint-fmt: off` line, unbalanced blocks) counts as formatted, as it does for `fmt --check`. It is reported, never applied, and it does not change `ok`.
- **`formatHint`** — present only when `formatted` is `false`: a short reminder to pass the text through [`tidy_mermaid`](#the-tidy_mermaid-tool) (fixes and layout, the finished text) or `format_mermaid` (layout only) before saving. It is there so a clean verdict still tells an agent that formatting is left to do.
- **`config`** — the path of the mermaid-lint config that was applied. Absent when the built-in defaults were used, so an agent can tell why a verdict differs from them.

Each entry carries a 1-indexed `line` and `column` in the text that was passed in, a `ruleId`, a `severity`, and a `message`. A syntax error's `message` is mermaid 13's own, and when [`fix_mermaid`](#the-fix_mermaid-tool) would correct the line, the corrected line is there as `suggestion`, with `fixable`; a few other mistakes get a `suggestion` without it. `code` is mermaid's own code for the defect, and `endLine` / `endColumn` mark where the offending text ends, when mermaid names a range. A mermaid 13 warning (`mermaid/<CODE>`) that points elsewhere too, such as where a repeated name was first declared, lists each place in `related`, as `{ line, column, message }`. (On the legacy mermaid 12 pipeline the message is mermaid-lint's translation, and mermaid 12's own text is in `raw`.)

An invalid diagram is a successful call with `ok: false`, not a tool error.

`validate_mermaid` only validates. It never changes the diagram it is given: `suggestion` and `fixable` describe a fix, and `formatted` describes a layout change, but neither is applied. Applying fixes is the separate [`fix_mermaid`](#the-fix_mermaid-tool) tool, formatting the separate [`format_mermaid`](#the-format_mermaid-tool) tool, and both together [`tidy_mermaid`](#the-tidy_mermaid-tool), so this tool's verdict always describes exactly the text you passed in.

### `path`

Pass `path` when the diagram belongs in a file: the file it was read from, or the one it is about to be written to. It tells the tool two things.

- **Which config applies.** The search for the project config starts from that file's directory instead of the server's working directory. In a monorepo where packages carry their own configs, the verdict is the one `mermaid-lint` gives when run in that file's package.
- **How to read the text.** A `.mmd` path means the text is one whole diagram. Any other path means Markdown, where only fenced `mermaid` blocks are checked, as in a file the CLI scans. Without `path`, the text is read as Markdown if it contains a fenced `mermaid` block and as one bare diagram otherwise.

`path` is a hint about where the text lives, and nothing more. The file is not read and need not exist, and the tool validates only the text in `diagram`. A relative `path` is resolved against the directory the server was started in. It may point outside that directory. A JSON config found there applies, but a [JavaScript config](#javascript-configs) is never run for a path outside the server's directory, even under `--allow-js-config`.

### What was checked

`diagramCount` and `diagrams` say what the verdict covers. A bare diagram is one entry starting on line 1. Markdown has one entry per `mermaid` block, with the line of its opening fence:

```json
{
  "ok": true,
  "errors": [],
  "warnings": [],
  "diagramCount": 2,
  "diagrams": [
    { "type": "flowchart", "line": 3 },
    { "type": "sequenceDiagram", "line": 12 }
  ]
}
```

**`diagramCount: 0` means nothing was validated.** The result is still `ok: true`, matching the CLI, which exits 0 for a file with no diagrams. It happens when the text is read as Markdown and no block is recognized in it: the project's `fences` config excludes the fence style used (`fences: ["backtick"]` and a `~~~mermaid` block), or a bare diagram was sent with a Markdown `path`. An agent should treat it as "not checked", not as "valid".

## The `fix_mermaid` tool

Applies mermaid-lint's autofixer and returns the corrected text. It makes exactly the fixes `mermaid-lint --fix` makes, and no others:

- flowchart `->` arrows become `-->`;
- a sequence message missing its colon gets one (`Alice->>Bob hello` becomes `Alice->>Bob: hello`);
- a `mermaid` fence left open is closed at the end of the document;
- the fixes of five semantic rules (`state-truncated-text`, `gantt-ignored-exclude`, `keyword-case-ignored`, `sequence-link-label-cut`, `quadrant-color-without-hash`), each only where its rule would report: not where the config sets the rule `off` or the rule does not run on the project's mermaid major (`quadrant-color-without-hash` runs on mermaid 12 only), and not on a line a suppression directive covers for it.

`%%` comments and frontmatter are left alone. The first three are the errors `validate_mermaid` marks `fixable: true`; a rule-backed fix is reported with its rule's warning.

| Input | Type | Description |
| --- | --- | --- |
| `diagram` | `string` | Mermaid source: a bare diagram, or Markdown containing fenced `mermaid` blocks. |
| `path` | `string` | Optional. The file the text is from, or will be written to, exactly as for [`validate_mermaid`](#path): it picks the project config and whether the text is one `.mmd` diagram or Markdown. |
| `strict` | `boolean` | Optional. Treat warnings as failures in `validation`. It changes no fix. |

It returns `{ fixed, changed, changes, validation }` (plus `config` when a project config was applied):

```json
{
  "fixed": "sequenceDiagram\n  Alice->>Bob: hello\n",
  "changed": true,
  "changes": [
    { "line": 2, "before": "  Alice->>Bob hello", "after": "  Alice->>Bob: hello" }
  ],
  "validation": {
    "ok": true,
    "errors": [],
    "warnings": [],
    "diagramCount": 1,
    "diagrams": [{ "type": "sequenceDiagram", "line": 1 }]
  }
}
```

- **`fixed`** — the whole corrected text, ready to save. The input itself when there was nothing to fix.
- **`changed`** — whether `fixed` differs from the input.
- **`changes`** — each line rewritten or added, with its 1-indexed `line` in `fixed`, the input line it replaced as `before`, and the new line as `after`. An added line, such as a closing fence, has no `before`.
- **`validation`** — what `validate_mermaid` returns for `fixed`, so one call answers "is it valid now?". Errors the autofixer cannot fix are still reported here, with lines of `fixed`.

It honors the [project config](#project-config) the way `validate_mermaid` does, found by the same search. Its `fences` decides which blocks are fixed, as it does for `mermaid-lint --fix`, so a block the CLI would leave alone is left alone here too. The rest of the config applies to `validation`.

Fixes leave the layout as it was, so call [`format_mermaid`](#the-format_mermaid-tool) on `fixed` afterwards: validate, fix, then format. To get the finished text in one call, use [`tidy_mermaid`](#the-tidy_mermaid-tool) instead.

`fix_mermaid` writes nothing. Like `validate_mermaid`, it never opens the file at `path`; saving `fixed` is up to the agent, so the tool is marked read-only.

## The `format_mermaid` tool

Lays out Mermaid source as [`mermaid-lint fmt`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting) does and returns the formatted text: statements indented under the header and blocks by nesting (flowchart and swimlane subgraphs, sequence `alt`/`loop`/`par`/… blocks, state composites, class bodies and namespaces, `block-beta` blocks, ER entity bodies, C4 boundaries, requirement and element bodies, gantt, journey and timeline sections, cynefin domains, wardley pipelines, usecase boundaries, agentflow flows, zenuml blocks), trailing whitespace trimmed in C4, block-beta, pie, gitGraph, packet, architecture, radar, info, cynefin, usecase, wardley and zenuml (every other type's lexer can read it, so it is kept), and runs of blank lines collapsed (except in xychart, which counts them). pie, gitGraph, quadrantChart, xychart, packet, architecture, radar and info get one level under the header; sankey only has its blank lines collapsed. Only whitespace changes, so the diagram renders as before. Types whose indentation is structure (mindmap, kanban, treeView, ishikawa, treemap, venn), eventmodeling, railroad, json, yaml, frontmatter, and text that spans lines are left alone.

Use it on diagrams you save in a project that runs `mermaid-lint fmt --check` in CI, so they pass it. `validate_mermaid`'s [`formatted`](#the-validate_mermaid-tool) says when it would change anything.

| Input | Type | Description |
| --- | --- | --- |
| `diagram` | `string` | Mermaid source: a bare diagram, or Markdown containing fenced `mermaid` blocks. |
| `path` | `string` | Optional. The file the text is from, or will be written to, exactly as for [`validate_mermaid`](#path): it picks the project config and whether the text is one `.mmd` diagram or Markdown. |
| `indent` | `number` or `"tab"` | Optional. One indentation level: 1 to 8 spaces, or `"tab"`. Defaults to the project config's `fmt.indent`, else 4. Leave it out to match the project. |

It returns `{ formatted, changed, changes, skipped }` (plus `config` when a project config was applied):

```json
{
  "formatted": "flowchart TD\n    subgraph S\n        A --> B\n    end\n",
  "changed": true,
  "changes": [
    {
      "startLine": 2,
      "endLine": 4,
      "formattedStartLine": 2,
      "lines": ["    subgraph S", "        A --> B", "    end"]
    }
  ],
  "skipped": []
}
```

- **`formatted`** — the whole text, ready to save as it is.
- **`changes`** — where it changed, so you can see what moved in a large Markdown file without diffing it yourself. There is at most one entry per diagram, running from its first changed line to its last. **`startLine` and `endLine` are lines of the input, not of `formatted`**: formatting collapses blank lines, so the two can disagree, unlike `fix_mermaid`'s `changes`, which keeps every line where it was. `lines` are the lines that replace that range, fewer than the range when blank lines were dropped and none when it was only removed; `formattedStartLine` is where they begin in `formatted`. Replacing each range with its `lines`, last first, turns the input into `formatted`. Empty when nothing changed. A line from a CRLF file keeps its `\r`.

`skipped` lists each diagram left as it was because it could not be laid out safely, the same ones `mermaid-lint fmt` notes on stderr as `left unformatted`. Each has the `line` of its opening fence (1 for a bare diagram or `.mmd` file), a `reason` code, and a `message` with the reason in words:

| `reason` | Why the diagram was left alone |
| --- | --- |
| `unbalanced-blocks` | An `end` or `}` with nothing open, or a block never closed. |
| `open-string` | An odd number of `"` leaves a string open. |
| `fence-indent` | A line of the fenced block lacks the fence's indentation. |
| `mixed-line-endings` | The block mixes CRLF and LF line endings. |
| `other-line-break` | The block holds a lone CR, VT, FF, NEL, U+2028 or U+2029 outside a quoted string, which some mermaid lexers read as a line break. |
| `too-long` | Indenting the block would take it past 50,000 characters, mermaid's default `maxTextSize`, which it is under now. mermaid only lets the page or app that renders a diagram raise the limit. |
| `unclosed-fence` | The block's fence is never closed. |
| `inline-block` | A block-beta `block` or `end` shares a line with other statements, so it cannot be indented. |
| `disabled` | The diagram has a `%% mermaid-lint-fmt: off` line, so it is left as written on purpose. |

```json
{
  "formatted": "flowchart TD\nA --> B\nend\n",
  "changed": false,
  "changes": [],
  "skipped": [
    {
      "line": 1,
      "reason": "unbalanced-blocks",
      "message": "its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)"
    }
  ]
}
```

A diagram type the formatter does not lay out is left alone by design and is not listed. Fix what `reason` names and format again.

It honors the [project config](#project-config) as the other tools do, found by the same search: `fences` decides which blocks are formatted and `fmt.indent` the width, as they do for `mermaid-lint fmt`, so `formatted` is what the CLI would write. It returns no verdict, since formatting cannot make a valid diagram invalid; validate as usual. Like the other tools it writes nothing and never opens the file at `path`.

## The `tidy_mermaid` tool

Does what [`mermaid-lint fix`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md) writes, in one call: first the mechanical fixes [`fix_mermaid`](#the-fix_mermaid-tool) makes, then the layout [`format_mermaid`](#the-format_mermaid-tool) makes. Use it when you want the text ready to save: the result passes the project's `mermaid-lint check` except for errors only a person can fix, which `validation` still reports. It saves the round trips of validate, fix, check, then format, and an agent that stops after `fix_mermaid` no longer saves text that fails `fmt --check`.

It calls core's `fixAndFormat`, the very function `mermaid-lint fix` calls, with the same `fences`, `.mmd`-or-Markdown mode and indentation, so the two cannot drift apart. Fixing comes first because fixes keep every line where it was, while formatting may drop blank lines.

| Input | Type | Description |
| --- | --- | --- |
| `diagram` | `string` | Mermaid source: a bare diagram, or Markdown containing fenced `mermaid` blocks. |
| `path` | `string` | Optional. The file the text is from, or will be written to, exactly as for [`validate_mermaid`](#path): it picks the project config and whether the text is one `.mmd` diagram or Markdown. |
| `indent` | `number` or `"tab"` | Optional. One indentation level: 1 to 8 spaces, or `"tab"`. Defaults to the project config's `fmt.indent`, else 4, as for `format_mermaid`. |
| `strict` | `boolean` | Optional. Treat warnings as failures in `validation`. It changes no fix and no layout. |

It returns `{ text, changed, changes, skipped, validation }` (plus `config` when a project config was applied):

```json
{
  "text": "flowchart TD\n    subgraph S\n        A --> B\n    end\n",
  "changed": true,
  "changes": [
    {
      "startLine": 2,
      "endLine": 4,
      "formattedStartLine": 2,
      "lines": ["    subgraph S", "        A --> B", "    end"]
    }
  ],
  "skipped": [],
  "validation": {
    "ok": true,
    "errors": [],
    "warnings": [],
    "diagramCount": 1,
    "diagrams": [{ "type": "flowchart", "line": 1 }]
  }
}
```

- **`text`** — the whole fixed and formatted text, ready to save. The input itself when there was nothing to do.
- **`changed`** — whether `text` differs from the input.
- **`changes`** — where it changed, in the shape `format_mermaid` uses: `startLine` and `endLine` are lines of the input, and replacing each range with its `lines`, last first, turns the input into `text`. The fixes are included, the closing fence added to an unclosed one too. A fixed line away from a diagram's layout change is a range of its own, so a diagram can have more than one.
- **`skipped`** — the diagrams left unformatted, as `format_mermaid` lists them and `mermaid-lint fix` notes them. Their fixes are still made.
- **`validation`** — what `validate_mermaid` returns for `text`, with lines of `text`. Fix what it still reports by hand.

It honors the [project config](#project-config) as the other tools do: `fences` decides which blocks are fixed and formatted and `fmt.indent` the width, as for `mermaid-lint fix`; the rest applies to `validation`. Like the other tools it writes nothing and never opens the file at `path`.

## The `explain_rule` tool

A diagnostic names its rule (`no-self-loop`, `duplicate-ids`, …). `explain_rule` says what that rule is for, with the same data as `mermaid-lint explain <rule-id>`.

| Input | Type | Description |
| --- | --- | --- |
| `ruleId` | `string` | Optional. A rule id, as a diagnostic's `ruleId` names it. Omit it to list every rule. |

It returns `{ rules }`, one entry for the rule asked for, or one for every [semantic rule](https://github.com/jasonworden/mermaid-lint/blob/main/docs/semantic-rules.md) when no `ruleId` is given:

```json
{
  "rules": [
    {
      "ruleId": "no-self-loop",
      "defaultSeverity": "warn",
      "docsScope": "flowchart / graph / swimlane-beta / agentflow",
      "description": "A node with an edge to itself (`A --> A`); almost always unintentional",
      "examples": {
        "incorrect": "flowchart LR\n    queue[Order queue] --> worker[Worker]\n    worker --> worker",
        "correct": "flowchart LR\n    queue[Order queue] --> worker[Worker]\n    worker --> done[Order packed]"
      },
      "docsUrl": "https://mermaidlint.com/rules/no-self-loop/"
    }
  ]
}
```

- **`defaultSeverity`**: `off`, `warn` or `error`, the severity when no config changes it. It is the rule's default, not the project's setting: the severity `validate_mermaid` reports is the one that applies.
- **`docsScope`**: the diagram types the rule checks.
- **`description`**: what the rule catches, and why, in one line.
- **`examples`**: a diagram the rule reports (`incorrect`) and the same diagram fixed (`correct`), each a whole diagram. Present when a `ruleId` was given; the list of every rule leaves it out.
- **`docsUrl`**: the rule's page on mermaidlint.com, where both examples are rendered.
- **`majors`**: the mermaid majors the rule runs on, present only for a rule that does not run on every one (`[12]` for the three that mermaid 13 makes moot).
- **`offByDefaultOn`**: the mermaid majors the rule is `off` by default on, though it runs there when the config turns it on, present only for such a rule (`[13]` for `frontmatter-must-be-first`, which only an older mermaid fails on, and for the seven rules whose defects mermaid 13 reports itself, as `mermaid/<CODE>`). `defaultSeverity` is its default on the other majors.

An unknown `ruleId` fails the call with a tool error that lists the valid ids, as the CLI exits 2. `mermaid`, the `ruleId` of a syntax error, is not a rule and fails the same way.

`ruleId` is optional so that one call can show an agent every rule, for instance before it writes a config, without knowing an id first. The list stays short because it leaves each rule's `examples` out; ask for one rule to get them.

## Rule resources

The same rule data as `explain_rule`, as [MCP resources](https://modelcontextprotocol.io/specification/latest/server/resources) a client can list, show and attach, each `text/markdown`:

| URI | What it holds |
| --- | --- |
| `mermaid-lint://rules` | Every rule, in order, with its default severity (and any mermaid major it is `off` by default on) and diagram types, linking to its own resource. |
| `mermaid-lint://rules/<ruleId>` | One rule: its default severity (and any mermaid major it is `off` by default on), the diagram types it checks, what it catches and why, and an incorrect and a correct example. One is listed for each rule, from the template `mermaid-lint://rules/{+ruleId}`, which also completes rule ids. The template reads a mermaid 13 warning code too, such as `mermaid-lint://rules/mermaid/STYLE_UNKNOWN_NODE` (the `+` lets the id hold its `/`); codes are not listed, since mermaid adds them. |

````markdown
# no-self-loop

- Default severity: `warn`
- Diagram types: flowchart / graph / swimlane-beta / agentflow
- Docs: https://mermaidlint.com/rules/no-self-loop/

A node with an edge to itself (`A --> A`); almost always unintentional.

## Incorrect

```mermaid
flowchart LR
    queue[Order queue] --> worker[Worker]
    worker --> worker
```

## Correct

```mermaid
flowchart LR
    queue[Order queue] --> worker[Worker]
    worker --> done[Order packed]
```

A project's config can change the severity, or turn the rule off, under `rules`; validate_mermaid reports the severity that applies. The same data as `mermaid-lint explain no-self-loop` and the explain_rule tool.
````

Like `explain_rule`, they describe a rule's defaults, not the project config. Reading an unknown id fails with an error that lists the valid ids. The text is rendered from core's `explainRule`; there is no rule data of the server's own.

## The `tidy_diagram` prompt

A [prompt](https://modelcontextprotocol.io/specification/latest/server/prompts) a client can offer the user (as a slash command, say) that asks the model to make a diagram or file valid and formatted with this server's tools. It takes two optional arguments:

| Argument | Description |
| --- | --- |
| `diagram` | Mermaid source: a bare diagram, or Markdown with fenced blocks. It is appended to the message in a fence longer than any of its own. |
| `path` | The file the diagram is in or will be saved to. Given alone, the model is asked to read the file itself. |

The message tells the model to call [`tidy_mermaid`](#the-tidy_mermaid-tool) for the fixed and formatted text, fix what its `validation` still reports by hand (pointing it at `explain_rule` and the rule resources), and call `validate_mermaid` on the result, stopping only when it reports `ok` and `formatted` both true, then save or show the text. The prompt calls no tool itself and has no logic of its own.

## Input size

Each tool's `diagram` takes at most 1,000,000 characters (`MAX_DIAGRAM_LENGTH`, exported by the package), about 1 MB of plain text. A longer one fails the call with a tool error before anything is parsed. The server runs mermaid.js in its own process on whatever text a client sends, so the cap keeps one oversized call from tying it up. It is far above any real diagram or Markdown file: pass one file at a time. The `tidy_diagram` prompt's `diagram` argument has no cap, because it is only placed in the prompt's text.

## Server instructions

At initialization the server sends the client a short instruction: call `validate_mermaid` on every Mermaid diagram you write or edit, before showing or saving it, pass `path` when the diagram belongs in a file, and call again after fixing what it reports. It spells out the order: `validate_mermaid`, then `fix_mermaid` for errors marked `fixable`, then `format_mermaid`, which `validate_mermaid`'s `formatted` says is needed when it is `false`, and it names `tidy_mermaid` as the one call that makes both of the last two steps and returns the text ready to save. `fix_mermaid`'s own description also says to call `format_mermaid` on its result, or `tidy_mermaid` instead. Clients differ in whether they pass server instructions to the model, so the tool's own description carries the same guidance.

## Project config

The tool honors the project's [mermaid-lint config](https://github.com/jasonworden/mermaid-lint/blob/main/docs/configuration.md), so it gives the verdict `mermaid-lint` gives in that project:

- **Where it looks:** from the directory of the call's [`path`](#path) upward, or from the server's working directory when the call gives none. It is the same search the CLI does from its own working directory. Agents start the server in the project root, so without a `path` this is the root's config. With no config, the built-in defaults apply.
- **What it honors:** `rules`, `semantic`, `fences`, `strict` (as the default when a call does not pass `strict`), and `fmt.indent` (for `format_mermaid` and `tidy_mermaid`). File-selection keys (`files`, `ignore`, `extensions`) and `format` do not apply to a single diagram.
- **Edits:** the config is looked up on every call, so a change to a JSON or rc config applies to the next call.
- **A broken config** (unparseable, or an invalid `rules`, `fences`, `format` or `fmt` value) fails the call with a `config error: …` tool error, where the CLI exits 2, rather than falling back to defaults.

### JavaScript configs

JSON configs (`.mermaidlintrc`, `.mermaidlintrc.json`, the `mermaidLint` key in `package.json`) are honored out of the box. A JavaScript config (`mermaid-lint.config.js`, `.mermaidlintrc.js`, …) is **not run by default**. Loading one means executing it, and an MCP server starts in whatever project your agent is opened in, including a repository you just cloned.

In a project whose config is JavaScript, a call fails with a `config error` naming the file, rather than quietly using the defaults and disagreeing with the CLI. To run JavaScript configs, start the server with `--allow-js-config`:

```bash
claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp --allow-js-config
```

```json
{ "command": "npx", "args": ["-y", "@mermaid-lint/mcp", "--allow-js-config"] }
```

The flag lives in your own MCP client config, so a repository cannot turn it on for itself. It covers the project the server was started in: a call whose `path` resolves (symlinks included) outside that directory fails with a `config error` if the config found there is JavaScript, because the agent picks `path` and you did not. With it set, the config is executed inside the server process exactly as the CLI executes it; Node caches the module, so restart the server to pick up an edit to one.

### A project's own `mermaid`

A config can set `"mermaid": "project"` to validate with the `mermaid` installed in that project's `node_modules`, instead of the version the package bundles. Loading it runs that package's code, so the server treats it like a JavaScript config:

- **It needs `--allow-js-config`.** Without the flag, a call fails with a `config error` naming the config file and the flag to add, or the setting to remove.
- **It covers only the project the server was started in.** A call whose `path` resolves outside the server's directory fails with a `config error`, even with the flag, because the agent picks `path` and you did not.
- **Each call uses its own project's `mermaid`.** The config is found per call, so two projects under one server each get their own verdict, and `validate_mermaid`'s `engine.mermaid` reports the version that ran. `fix_mermaid` and `tidy_mermaid` return a `validation` verdict, so they validate with it too, and need the flag as `validate_mermaid` does. A project `mermaid` that is missing, broken, or not a supported major version fails the call with a `config error: …`.
- **`format_mermaid` is exempt.** Formatting never calls mermaid, so it ignores the setting: it works without the flag, for a `path` outside the server's directory, and with a missing or unsupported project `mermaid`, as `mermaid-lint fmt` does.

## Why it calls core instead of running the CLI

The server imports `@mermaid-lint/core` and calls the functions the CLI calls (`lintDocument`, `fixText`, `formatText`, `fixAndFormat`, `explainRule`, `findConfig`, `validateConfig`) in its own process. It does not run the `mermaid-lint` command. This is a deliberate choice, made for four reasons:

- **Speed.** Loading mermaid.js is the slow part of checking a diagram. The server loads it once and keeps it for the whole session, while a CLI process would load it again on every call, and agents call these tools often.
- **The same verdict without the extra hop.** The CLI and the server already run the same core code, so running the CLI would add a process and a JSON parse but no extra agreement. Tests hold the two together instead: they compare the tools' results with the built CLI's `--format json` and `--fix` output.
- **No dependency on CLI output.** A wrapper would break whenever the CLI's JSON fields, exit codes or stdin handling change. Calling core is checked by the TypeScript compiler.
- **The server decides what config code runs.** It passes `javascript: false` to `findConfig` unless started with `--allow-js-config`, and it never runs a JavaScript config for a `path` outside its directory. A wrapper would have to express each of those rules as CLI flags and trust the CLI to keep honoring them.

It is a separate package, not a `mermaid-lint mcp` subcommand, so the MCP SDK is not installed with every copy of the CLI (in pre-commit hooks and CI, say).

A CLI feature the server lacks gets its own tool calling the same core function, as `fix_mermaid` does for `--fix`, `format_mermaid` for `fmt` and `tidy_mermaid` for `fix`, rather than a call out to the CLI.

## Programmatic use

```ts
import {
  MAX_DIAGRAM_LENGTH,
  createServer,
  explainRules,
  ruleDocument,
  rulesIndexDocument,
  tidyPromptText,
  fixMermaid,
  formatMermaid,
  formatStatus,
  tidyMermaid,
  validateMermaid,
} from '@mermaid-lint/mcp';

const result = await validateMermaid({ diagram: 'flowchart LR\n  A --> B' });
// The tool adds `engine`, `formatted` and `config`; here, get the versions
// from core's `getEngineVersions()` and the formatting status from
// `formatStatus({ diagram })` if you need them.

// The corrected text, what changed, and the verdict on the result:
const { fixed, changes, validation } = await fixMermaid({ diagram: 'flowchart LR\n  A -> B' });

// Laid out as `mermaid-lint fmt` would (synchronous; `indent` is optional):
const { formatted, changed } = formatMermaid({ diagram, indent: 2 });

// Fixed, then laid out, as `mermaid-lint fix` writes it, with the verdict:
const { text, skipped } = await tidyMermaid({ diagram, path: 'docs/flow.mmd' });

// `path` only picks how the text is read here (`.mmd` or Markdown). The
// config search it steers belongs to the server.
await validateMermaid({ diagram, path: 'docs/architecture.md' });

// What a rule is for, or every rule when given no id (throws on an unknown id):
explainRules('no-self-loop');
explainRules();

// The Markdown the rule resources serve, and the tidy_diagram prompt's text:
ruleDocument('no-self-loop');
rulesIndexDocument();
tidyPromptText({ path: 'docs/flow.mmd' });

// With a config of your own (the second argument; nothing is read from disk):
await validateMermaid({ diagram }, { rules: { 'no-self-loop': 'error' } });

// Or serve the tool over a transport of your own. `cwd` is where the search
// for the project's config starts when a call gives no `path`, and what a
// relative `path` is resolved against; it defaults to the process cwd.
await createServer({ cwd: '/path/to/project' }).connect(transport);

// JavaScript configs are refused unless you opt in:
createServer({ allowJsConfig: true });
```
