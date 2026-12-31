# JSON output schema

`mermaid-lint --format json` (or `format: 'json'` in the config) emits a
machine-readable report on stdout. Use it to wire mermaid-lint into CI scripts,
dashboards, or other tooling.

```bash
npx mermaid-lint --format json --all
```

## Schema

```json
{
  "version": "0.90.0",
  "versions": { "core": "0.90.0", "mermaid": "13.0.0" },
  "files": [
    {
      "path": "docs/api.md",
      "diagrams": [
        { "line": 42, "column": 1, "type": "flowchart", "ok": true,
          "warnings": [{ "ruleId": "duplicate-ids", "message": "node \"A\" declared with label \"Start\" (line 44) and \"Begin\" (line 49)", "line": 49, "column": 1, "severity": "error" }] },
        { "line": 89, "column": 1, "type": "sequenceDiagram", "ok": false,
          "error": { "message": "Expected a message text such as `: Hello`, got a line break; write a message as `<from><arrow><to>: <text>`, e.g. `Alice->>Bob: Hello`.",
                     "line": 91, "column": 18, "code": "UNEXPECTED",
                     "suggestion": "Alice->>Bob: hello", "fixable": true },
          "warnings": [] }
      ],
      "warnings": []
    }
  ],
  "summary": {
    "files": 5, "diagrams": 12, "ok": 10, "errors": 2, "warnings": 1,
    "types": { "flowchart": 6, "sequenceDiagram": 3, "classDiagram": 3 }
  }
}
```

A finding is spelled the way core's `Diagnostic` spells it — `ruleId`, `line`,
`column`, `message`, and a `severity` of `"error"` or `"warning"` — which is
also what the remark, markdownlint and textlint adapters and the
`@mermaid-lint/mcp` tool report. Before 0.62.0 this report used its own names;
see [Changed in 0.62.0](#changed-in-0620).

## Fields

- **`version`** — the mermaid-lint version that produced the report.
- **`versions`** — what is behind the verdicts: `core` and `mermaid`. `mermaid` is the copy the run used, so with `"mermaid": "project"` in the
  config it is the project's own version rather than the bundled one.
  `mermaid-lint check --format json` reports it too.
- **`files[]`** — one entry per scanned file, including files with no diagrams and files that could not be read.
  - **`path`** — the file path.
  - **`diagrams[]`** — one entry per Mermaid block in the file.
    - **`line` / `column`** — 1-indexed position of the fence opener in the file.
      A file that could not be read is reported as one diagram at `0` / `0`.
    - **`type`** — detected diagram type (e.g. `flowchart`, `sequenceDiagram`).
      A diagram whose frontmatter a `%%` comment or blank line precedes has
      the type below it: mermaid draws the diagram.
    - **`ok`** — `true` if the diagram parses.
    - **`error`** — present when `ok` is `false`: `{ message, line, column }` with the
      precise location of the syntax error, plus optional fields:
      - **`message`** — human-readable. For a parser failure it is mermaid's
        own message, which names the defect. The position is carried
        structurally in `line`/`column`.
      - **`suggestion`** — the corrected version of the offending source line,
        when there is one: what `--fix` would write there, or the correction
        for one of a few common mistakes. This is quoted source, not prose, so
        it is never line-mapped: rewriting a number inside it could corrupt a
        number the author actually typed.
      - **`fixable`** — `true` when `--fix` would write `suggestion` verbatim.
        A suggestion without it is one reading of what was meant (see
        [Error messages](error-messages.md#suggestions)).
      - **`code`** — mermaid 13's own code for the defect, such as
        `UNCLOSED`, `UNEXPECTED`, `UNKNOWN_DIRECTION` or
        `UNSUPPORTED_DIAGRAM`. The codes are mermaid's, an open set; key on
        one where `message` may be reworded. Absent for a structural defect.
      - **`endLine`**, **`endColumn`** — where the offending text ends, when
        mermaid 13 names a range: the file line, and the column just past the
        last character. Both or neither.
    - **`warnings[]`** — semantic findings:
      `{ ruleId, message, line, column, severity }`. `severity` is `"error"` or
      `"warning"`: a rule configured as `"warn"` reports `"warning"` here. (The
      config file's own values, `"off" | "warn" | "error"`, are unchanged.) See
      [semantic-rules.md](semantic-rules.md) for the rule list and how to tune
      severity. `ruleId` is a rule id, or for a warning mermaid 13 returns,
      `mermaid/` and mermaid's code (`mermaid/STYLE_UNKNOWN_NODE`), one
      finding per defect; see [Warnings](mermaid-version.md#warnings).
      - **`related`** — present only on a mermaid 13 warning that has
        context: the other places mermaid lists with it, such as where a
        repeated name was first declared, each
        `{ line, column, message }` in the file. A related location is a
        note, not a finding: `summary` does not count it.

        ```json
        { "ruleId": "mermaid/VENN_DUPLICATE", "message": "Also repeated: `set A`.", "line": 6, "column": 3, "severity": "warning",
          "related": [{ "line": 2, "column": 3, "message": "First declared here: `set A`." }] }
        ```

  - **`warnings[]`** — document-level findings no single diagram owns:
    file-scope directive problems and unused file directives. Same item shape
    as `diagrams[].warnings[]`; `line` is the line of the HTML comment. Always
    present (an empty array when there are none). `--format sarif` reports
    these as results too, and `--cache` replays them like any other finding.
- **`summary`** — totals across all files, plus a `types` histogram.

Every `line` in this report — the diagram's, an `error`'s, a warning's, a
related location's, and any line number quoted inside a `message` — is a line
in the **file**, not an offset
within the diagram body. So they are directly comparable: a warning at `line`
49 sits 7 lines below a diagram whose fence opens at 42. (Core's `checkSemantics`
API is the exception: it returns body-relative lines, which the CLI maps before
they reach this report.) `error.suggestion` is the one field
that is deliberately exempt: it quotes the author's source line verbatim, and
running the same mapping over it would risk rewriting a number the author
actually typed.

## TypeScript types

`@mermaid-lint/cli` publishes this report's type, so a script that reads the
report need not copy it:

```ts
import type { JsonOutput } from '@mermaid-lint/cli';

const report = JSON.parse(stdout) as JsonOutput;
```

In JavaScript, use JSDoc:

```js
/** @type {import('@mermaid-lint/cli').JsonOutput} */
const report = JSON.parse(stdout);
```

`FileResult` (an entry of `files[]`) and `DiagramResult` (an entry of
`diagrams[]`) are exported too. The package exports types only: there is
nothing to import at run time. `mermaid-lint` depends on `@mermaid-lint/cli`,
but add `@mermaid-lint/cli` to your own dev dependencies to import from it.

The type describes the report of the version you install; an older CLI may
write an older shape. It covers `check --format json` as well, whose two extra
fields are optional, and not the [`doctor` report](#doctor---format-json).

## Changed in 0.84.0

0.84.0 removed the mermaid 12 pipeline, and two fields that only it filled.
This is a breaking change for anything that reads them.

| Before 0.84.0 | 0.84.0 and later | Where |
|---|---|---|
| `raw` (mermaid 12's untranslated message) | gone; `message` is mermaid's own text | `diagrams[].error` |
| `merman` | gone | `versions` |

To migrate, read `error.message` where you read `error.raw`, and key on
`error.code` where you matched the wording. SARIF results and the MCP
server's results lost `raw` the same way, and the MCP `engine` lost `merman`.
The `--cache` file's schema changed too, so a cache written by an earlier
release is discarded once and rebuilt. Everything else 0.84.0 changed is
listed under
[What changed in 0.84.0](mermaid-version.md#what-changed-in-0840).

## Changed in 0.62.0

0.62.0 renamed three things in this report so it uses the same names as every
other mermaid-lint integration. This is a breaking change for anything that
parses it.

| Before 0.62.0 | 0.62.0 and later | Where |
|---|---|---|
| `rule` | `ruleId` | `diagrams[].warnings[]`, `files[].warnings[]` |
| `col` | `column` | `diagrams[]`, `diagrams[].error` |
| `"severity": "warn"` | `"severity": "warning"` | `diagrams[].warnings[]`, `files[].warnings[]` |

Each warning also gained a `column`. Nothing else moved: a syntax error is
still the diagram's separate `error` object, and `summary` is unchanged. To
migrate, read `ruleId` and `column` where you read `rule` and `col`, and compare
`severity` against `"warning"`. A script that has to handle both sides of the
upgrade can branch on the report's top-level `version`. The `doctor` report and
SARIF output did not change, and neither did the config file's rule severities
(`"off"`, `"warn"`, `"error"`).

## SARIF output

For GitHub code scanning and other SARIF consumers, `--format sarif` reports
the same findings as SARIF 2.1.0 instead. Its shape is documented in
[sarif-output.md](sarif-output.md).

## check --format json

`mermaid-lint check --format json` writes this same report, with two fields
added for the layout check `check` runs alongside the lint:

- **`files[].formatted`** — `true` when [`fmt`](cli.md#formatting) would leave
  the file as it is, `false` when it would reformat it. Absent for a file that
  cannot be read.
- **`summary.reformat`** — how many files `fmt` would reformat.

The exit code is `check`'s: `1` on a lint failure or a file that would be
reformatted. As in the lint run, stderr stays silent, and with `--changed` or
`--since` and nothing changed the report is empty but still parseable. `--diff`
cannot be combined with it. The lint run's report never carries these two
fields.

## Example: fail CI on errors (any language)

```bash
npx mermaid-lint --format json --all | python -c "
import sys, json
out = json.load(sys.stdin)
if out['summary']['errors']:
    for f in out['files']:
        for d in f['diagrams']:
            if not d['ok']:
                print(f\"{f['path']}:{d['line']}: {d['error']['message']}\")
    sys.exit(1)
"
```

## doctor --format json

`mermaid-lint doctor --format json` emits a separate, repo-level report (see
[cli.md](cli.md#doctor)). It is not the lint schema above.

```json
{
  "version": "0.90.0",
  "files": { "scanned": 18, "withDiagrams": 4, "unreadable": 0 },
  "diagrams": 5,
  "types": { "flowchart": 3, "graph": 1, "timeline": 1 },
  "largest": { "path": "docs/release-history.md", "line": 6, "type": "timeline", "lines": 18 },
  "errors": { "total": 0, "byRule": {} },
  "warnings": { "total": 1, "byRule": { "prefer-flowchart": 1 } },
  "suppressions": { "total": 2, "stale": 0 },
  "facts": [
    "3 diagram types in use",
    "one lonely graph in docs/integrations/slidev.md"
  ]
}
```

- **`version`** — the mermaid-lint version that produced the report.
- **`mermaid`** — the `mermaid` behind the verdicts: `version`, `source`
  (`bundled` or `project`), `from` (a project copy's directory) and `tested`
  (the release mermaid-lint was tested with). With no `mermaid` setting in
  the config, `installed` is `{ version, supported }` for a `mermaid` the
  project installs that is not the bundled version, and is absent otherwise
  (see [Matching your mermaid version](mermaid-version.md#the-version-policy)).
- **`files`** — `scanned`, `withDiagrams`, and `unreadable` file counts.
  `scanned` counts only the files that were read; a file that could not be
  read is in `unreadable` instead. The lint run counts differently: its
  `summary.files` (and the text summary's "in N files") includes unreadable
  files, each reported as a failure.
- **`diagrams`** — total diagrams found.
- **`types`** — diagram count per type, most common first. Object key order is
  only a convenience: JavaScript puts integer-like keys (a header such as
  `123`) first whatever their count, and JSON parsers need not keep key order
  at all. Sort the entries yourself when order matters; the same goes for
  `byRule` below.
- **`largest`** — `{ path, line, type, lines }` for the longest diagram, or
  `null` when there are none.
- **`errors`** / **`warnings`** — `{ total, byRule }`, with `byRule` ordered by
  count then rule id. Syntax failures count as errors.
- **`suppressions`** — `total` suppression directives, and `stale`, how many
  suppress nothing (file-scope directives included). `stale` is `null` when
  `suppression-unused` is off or with `--no-semantic`: unknown, not zero.
- **`facts`** — up to four human-readable observations.

The command exits `0` whenever it produces a report, whatever the report says.
