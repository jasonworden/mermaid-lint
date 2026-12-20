# SARIF output

`mermaid-lint --format sarif` (or `format: 'sarif'` in the config) emits the
same findings as a [SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html)
log, the format GitHub code scanning
([`upload-sarif`](ci-and-precommit.md#github-code-scanning-sarif)), GitLab,
Azure DevOps, SonarQube, and other tools ingest. Like
[`--format json`](json-output.md), it writes only to stdout and keeps the same
exit codes as text output.

```bash
npx mermaid-lint --format sarif --all > mermaid-lint.sarif
```

```json
{
  "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
  "version": "2.1.0",
  "runs": [
    {
      "tool": {
        "driver": {
          "name": "mermaid-lint",
          "version": "0.82.0",
          "informationUri": "https://github.com/jasonworden/mermaid-lint",
          "rules": [
            { "id": "mermaid-syntax", "shortDescription": { "text": "..." },
              "helpUri": "https://github.com/jasonworden/mermaid-lint/blob/main/docs/error-messages.md",
              "defaultConfiguration": { "level": "error" } },
            { "id": "duplicate-ids", "shortDescription": { "text": "..." },
              "helpUri": "https://mermaidlint.com/rules/duplicate-ids/",
              "defaultConfiguration": { "level": "error" } }
          ]
        }
      },
      "invocations": [{ "executionSuccessful": true }],
      "columnKind": "utf16CodeUnits",
      "results": [
        { "ruleId": "mermaid-syntax", "ruleIndex": 0, "level": "error",
          "message": { "text": "Expected a message text such as `: Hello`, got a line break; write a message as `<from><arrow><to>: <text>`, e.g. `Alice->>Bob: Hello`." },
          "locations": [{ "physicalLocation": {
            "artifactLocation": { "uri": "docs/api.md" },
            "region": { "startLine": 91, "startColumn": 18 } } }],
          "properties": { "suggestion": "Alice->>Bob: hello", "fixable": true } }
      ]
    }
  ]
}
```

- **One run**, whose `tool.driver.rules[]` lists `mermaid-syntax` followed by
  every semantic rule (including ones that are `off`, which carry
  `"enabled": false`; each `defaultConfiguration` is the default on the
  mermaid major the run validated with: on mermaid 13, the CLI's bundled
  copy, `frontmatter-must-be-first`, the rules mermaid 13 reports in their
  place and the rules that run on mermaid 12 only are disabled; under a
  project's mermaid 12 (`"mermaid": "project"`), the ZenUML rules, which run
  on 13 only, are), each with its one-line description and a `helpUri` (a semantic rule's is
  its own page on mermaidlint.com). After them comes one rule per mermaid 13
  warning code the results name (`mermaid/STYLE_UNKNOWN_NODE`), sorted, whose
  `helpUri` is the page of `mermaid-warnings`, the rule that reports every
  code. A result's `ruleIndex` points into that list.
- **One result per finding**, from the same diagnostics the JSON report is
  built from. That includes the document-level findings JSON reports in
  `files[].warnings[]` (file-scope directive problems and unused file
  directives): they follow the file's diagram results, are located at the
  directive's own line, and map `ruleId` and `level` like any semantic
  finding:
  - **`ruleId`** — the semantic rule id, `mermaid/<CODE>` for a warning
    mermaid 13 returns, or `mermaid-syntax` for a parse failure. (A suppression directive still names a parse failure `mermaid`;
    see [semantic-rules.md](semantic-rules.md#suppressions).)
  - **`level`** — `error` for parse failures and for semantic findings at
    `error` severity; `warning` for the rest, as in the JSON `severity`.
    `--strict` changes the exit code, not the level.
  - **`message.text`** — the same text as the JSON `message`.
  - **`locations[0].physicalLocation`** — `artifactLocation.uri` is the file
    path relative to the working directory, written as a URI reference
    (forward slashes on every platform, percent-encoded), so run mermaid-lint
    from the repository root for code scanning to match files. Stdin input
    (`-`) is reported as `stdin`. `region.startLine` / `startColumn` are
    1-based file coordinates, the same numbers as the JSON `line`/`column`.
    A syntax error whose JSON has `endLine` / `endColumn` carries them in
    the region too.
  - **`relatedLocations`** — present only on a mermaid 13 warning whose JSON
    finding has `related`: one location per entry, in the same artifact, with
    `region.startLine` / `startColumn` and `message.text` as the JSON
    `line`, `column` and `message`.
  - **`properties`** — `suggestion`, `fixable` and `code` for parse failures (and `raw`
    on the legacy mermaid 12 pipeline), with the same meaning as the JSON
    `error` fields in
    [json-output.md](json-output.md#fields).
- A file that cannot be read appears under `invocations[0].toolExecutionNotifications`,
  with `executionSuccessful: false`, rather than as a result.

## check --format sarif

`mermaid-lint check --format sarif` writes the same log, plus the layout check
`check` runs alongside the lint:

- `tool.driver.rules[]` ends with one more rule, **`mermaid-format`** (the
  name the markdownlint, remark and textlint rule for the same finding uses),
  at level `error`, since `check` fails on it.
- Each file [`fmt`](cli.md#formatting) would reformat gets one `mermaid-format`
  result, after the file's lint results, located at column 1 of the first line
  `fmt` would change. Run `mermaid-lint fmt --diff` (or `check --diff`) to see
  the whole change.

The lint run's SARIF never lists `mermaid-format`. `--diff` cannot be combined
with `--format sarif`.

