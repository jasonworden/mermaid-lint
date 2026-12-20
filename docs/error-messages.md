# Error messages

> What a syntax error from `mermaid-lint` says, and which parts of it are
> mermaid's and which are ours.

A diagram that mermaid rejects gets one error, the first mermaid reports. The
message is mermaid's own. mermaid 13 writes for the person who wrote the
diagram: it names the defect and usually how to fix it, so `mermaid-lint`
reports it as it is.

```text
docs/flow.md:12:4: parse error: Unclosed node label: the `[` has no closing `]`. Add `]` to close it.
  did you mean:   A[Start] --> B
```

## What mermaid gives

- **The message.** mermaid's `shortMessage`: the sentence, without the
  position and code frame its full message adds. It is one line, and it
  cites no line number, because the position is carried in `line` and
  `column`.
- **The position.** The line and column mermaid reports, mapped to the file:
  inside a Markdown fence, the line is the file's line.
- **`code`.** mermaid's own code for the defect, such as `UNCLOSED`,
  `UNEXPECTED`, `UNKNOWN_DIRECTION` or `UNSUPPORTED_DIAGRAM`. It is in
  [JSON](json-output.md), [SARIF](sarif-output.md) and the MCP server's
  result, not in the text output. Key on it where the wording may change
  between mermaid releases.
- **`endLine`, `endColumn`.** Where the offending text ends, when mermaid
  names a range.

## What mermaid-lint adds

mermaid-lint writes or extends the message in two places only.

**An unknown diagram type.** mermaid's own message for a header it does not
know echoes the whole diagram and has no position. mermaid-lint reports the
header's first word, and names the closest known type when there is one:

```text
flow.mmd:1:1: parse error: unknown diagram type `flowchrat`; did you mean `flowchart`?
  did you mean: flowchart LR
```

**Where a missing `end` belongs.** mermaid reports an unclosed `subgraph`,
`loop`, `alt` and the like at the line that opens it. Where the indentation
shows which statement the block was meant to stop before, mermaid-lint ends
the message with it:

```text
flow.mmd:2:3: parse error: Unclosed subgraph: this subgraph has no `end`. Add `end` to close it. It probably belongs before `C --> D`.
```

The hint is left off when indentation does not settle where the `end` goes.
It is a hint and never an edit, since a misspelled `end` or loose indentation
would make an inserted one wrong.

## Suggestions

An error may carry a `suggestion`: the corrected version of the line it is
on, printed as `did you mean:`.

- **What `--fix` would write.** Where `--fix` corrects the error's line (a
  single-dash flowchart arrow, a sequence message with no colon), the
  suggestion is that line and the error is marked `fixable`:

  ```text
  seq.mmd:2:26: parse error: Expected a message text such as `: Hello`, got a line break; write a message as `<from><arrow><to>: <text>`, e.g. `Alice->>Bob: Hello`. (fixable with --fix)
    did you mean:   Alice->>Bob: hello there
  ```

- **One reading of what was meant.** A few more mistakes get a suggestion
  read off the line and mermaid's error code, which `--fix` does not write: a
  lowercase flowchart direction, a `Note` with no colon, a space in a node
  id, a label closed with the wrong delimiter or never closed, an unquoted
  `(` in a label, and `end` as a node id. Each is offered only when the line
  reads as that mistake; otherwise the error has mermaid's message alone.

A suggestion quotes the author's own line, corrected, so it is never
line-mapped or reworded.

## Semantic findings are separate

Everything above is about a diagram mermaid rejects. A diagram that parses
can still get findings from [the semantic rules](semantic-rules.md), each
with its own rule id and message, and from mermaid's own warnings, reported
as `mermaid/<CODE>`; see
[Matching your mermaid version](mermaid-version.md#warnings).
