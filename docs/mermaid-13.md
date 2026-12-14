# mermaid 13 (beta)

mermaid 13 is a rewrite of mermaid's parsers and is in beta upstream.
mermaid-lint still bundles mermaid 12, and validates with it by default. If
your project installs a mermaid 13, you can lint with that instead. This
support is experimental.

## Turning it on

Install a mermaid 13 in the project you lint, and set `"mermaid": "project"`
in your mermaid-lint config:

```sh
npm install --save-dev mermaid@v13-beta
```

```json
{ "mermaid": "project" }
```

Nothing else changes: the same setting picks a 12.x copy if that is what the
project installs. [Matching your mermaid version](mermaid-version.md) covers
where `mermaid` is looked up from, the adapter options (markdownlint, remark,
textlint, Jest, Vitest), and the trust rules of the MCP server and VS Code.

To check which version a run used, look for the note the CLI prints on stderr
(`note: using project mermaid 13.0.0-beta.6; mermaid 13 support is experimental, and its verdicts can differ from mermaid 12's`),
`versions.mermaid` in `--format json`, or `mermaid-lint doctor`.

## Which parser decides

**Only mermaid 13.** With a mermaid 13 project:

- The Rust/WASM fast parser (merman) is not run. Its verdicts were checked
  against mermaid 12 only.
- The bundled mermaid 12 is not loaded, and neither is jsdom.
- Every diagram goes to mermaid 13's `parse`, and its answer is the verdict.

This is not slower than the default pipeline: mermaid 13 parses a diagram in
well under a millisecond and needs no DOM.

The semantic rules are mermaid-lint's own and do not use a parser, so they
run as they do on 12.

## What is different

| | mermaid 12 (default) | mermaid 13 project |
| --- | --- | --- |
| Verdict | merman, then mermaid 12 | mermaid 13 |
| Error message | mermaid-lint's translation | mermaid 13's own |
| `raw` text, suggestion, syntax quick-fix | Yes | No |
| Errors reported per diagram | One | One (the first mermaid reports) |
| Semantic rules, suppression directives | Yes | Yes |
| `--fix`, `fmt`, the Prettier plugin | Yes | Yes |
| mermaid 13's own warnings | n/a | Not reported |

- **Line numbers in messages.** mermaid 13 writes "at line N" in some
  messages, counting within the diagram. Where N is the line the error is on,
  mermaid-lint writes "here" instead, because inside a Markdown fence N is not
  a line of the file. The diagnostic's own line and column are file positions,
  as always.
- **Unknown diagram types.** A block whose type mermaid 13 does not detect is
  reported at the block with mermaid's "No diagram type detected" message.

## Verdicts can differ from mermaid 12

A diagram that passes on 13 can fail in a renderer that still runs 12 (GitHub
and most docs sites, at the time of writing), and the other way round. Lint
with the version your diagrams are rendered with.

A comparison of `13.0.0-beta.5` with 12.4.1 over about 6,300 diagram bodies
found the two agree on 99.8% of verdicts. The differences found:

| Input | mermaid 12 | mermaid 13 |
| --- | --- | --- |
| C4 with an unclosed argument list (`Person(a, "b"`) | accepts | rejects |
| xychart with no plot | accepts | rejects |
| requirementDiagram with trailing whitespace | rejects | accepts |
| A `%%` comment above front matter | rejects | accepts |

The full findings are in
[#229](https://github.com/jasonworden/mermaid-lint/issues/229).

## Limits

- **Betas can break it.** It is tested against `13.0.0-beta.6`, and upstream
  says APIs can change between builds. A build that no longer exports
  `createMermaid` is a config error, not a silent fallback to 12.
- **12.x and 13.x only.** Any other major is a config error.
- **Not in the browser.** The [playground](https://mermaidlint.com/playground/)
  and `@mermaid-lint/core/browser` validate with mermaid 12.
- **Not the default yet.** mermaid-lint will move to 13 once it is the
  `latest` release and the major renderers have moved; the plan is in
  [#229](https://github.com/jasonworden/mermaid-lint/issues/229).
