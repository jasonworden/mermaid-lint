# Spike: a mermaid 13 backend

The first step of [#229](https://github.com/jasonworden/mermaid-lint/issues/229):
a validation backend on mermaid 13, compared with mermaid 12 on verdicts and
positions. Nothing here ships. `validateWithMermaid13` is not exported from
`@mermaid-lint/core`, `validateBlock` calls it only under a spike-only
environment switch, and mermaid 13 is a dev-only dependency.

Measured on `mermaid@13.0.0-beta.5` against the pinned `mermaid@12.4.1`,
Node 26.

## Result

**The two agree on 6,252 of 6,265 verdicts (99.8%).** All 13 disagreements come
from three constructs, listed below. Where both reject a diagram they name the
same line 90% of the time, and most of the rest are cases where 13's position
is the better one.

| | Bodies | Both accept | Both reject | 12 accepts, 13 rejects | 12 rejects, 13 accepts |
|---|---|---|---|---|---|
| Probe corpus | 5,710 | 1,627 | 4,070 | 3 | 10 |
| Upstream syntax docs | 555 | 539 | 16 | 0 | 0 |

The probe corpus is the parity probe's: the parity fixtures, every Mermaid
block in tracked Markdown, and mutations of both. The docs are the 555
distinct examples in `packages/mermaid/src/docs/syntax` at the `mermaid@12.4.1`
tag, unmutated. The 16 docs examples both reject are all ZenUML.

## Verdict disagreements

### 12 accepts, 13 rejects

1. **C4: an unclosed argument list** (2 bodies). 12 accepts
   `Person(customer, "Banking Customer", "A customer"` with no closing `)`. 13 rejects it with
   `UNCLOSED_ARGUMENTS`.
2. **xychart: no plot** (1 body). 12 accepts an `xychart-beta` that has axes
   and no `line` or `bar`. 13 rejects it with `XYCHART_NO_PLOT`. This is our
   `xychart-no-series` warning, promoted to an error.

### 12 rejects, 13 accepts

3. **requirementDiagram: trailing whitespace** (10 bodies). 12 rejects a space
   or tab at the end of the header, of a `requirement … {` line, of a field
   line, or of a closing `}`. 13 accepts all of them.

In all three, 13 is the more reasonable parser. The risk named in #229 still
holds in direction 3: a diagram a 13-backed linter passes would fail on a
renderer that runs 12.

## Positions

Of the 4,070 bodies both reject, 13 gives a position for 4,016. The other 54
are `UNSUPPORTED_DIAGRAM`, which has none. 12 (through `validate.ts`, with its
fallback chain and bisection) has a line for every one of them.

| | Count |
|---|---|
| Same line | 3,623 of 4,016 (90.2%) |
| Same column, of those | 2,433 of 3,623 (67.2%) |
| 13 one line earlier | 143 |
| 13 one line later | 113 |
| 13 two or more lines earlier | 106 |
| 13 two or more lines later | 31 |

The line differences fall into four patterns:

- **Unclosed bracket or string: 13 points at the opener.** For `B{Decision`
  with no `}`, 12 reports the next line, where its parser met a token it could
  not use. 13 reports the `{` and adds the place it gave up as a `related`
  location.
- **Unclosed block: 13 points at the opener.** For a `flow`, `block` or
  `subgraph` with no `end`, 12 reports the last line and 13 the line that
  opened the block. This is most of the "two or more lines earlier" row.
- **End of text: 13 points past the last line.** When the parser runs out of
  input, 13 reports line N+1, column 1 for a body of N lines that ends in a
  newline. 12 reports the last line with content. An adapter has to clamp
  this, because line N+1 of the body is the closing fence in Markdown.
- **A stray line: the two differ, and neither is always right.** For a lone
  `-->` on line 3 of a flowchart, 12 reports line 2 and 13 reports line 4.

Columns differ more often, and by more: of the 1,190 same-line bodies with a
different column, 442 differ by more than three. 13 reports where the
offending token starts. 12's column is often one `validate.ts` refined from
the message. Which is better was not judged body by body.

13 reported more than one error for 1,476 of the 4,070 rejected bodies. 12
stops at the first.

## Warnings on accepted diagrams

13 attaches warnings to a diagram it accepts. Over the 2,166 bodies both
accept, 26 got one:

| Code | Count | What it is |
|---|---|---|
| `LOOK_REMOVED` | 10 | The `look` config key no longer exists |
| `SANKEY_VALUE_TRAILING_TEXT` | 6 | Text after a sankey value |
| `CALLBACK_IGNORED` | 4 | A `click … call` callback |
| `CONFIG_REMOVED_KEY` | 3 | A removed config key |
| `GIT_DUPLICATE_ID` | 1 | Same as our `gitgraph-duplicate-commit-id` |
| `REQUIREMENT_UNKNOWN_NODE` | 1 | Same as our `requirement-undefined-reference` |
| `STATE_NOT_DRAWN` | 1 | A state the renderer will not draw |

Two of the seven duplicate a semantic rule of ours, and `XYCHART_NO_PLOT`
(above) makes a third rule an error. The corpus was not built to exercise
semantic rules, so this is a floor on the overlap, not a measurement of it.

**Through `mermaid.parse`, a warning has a code and a message and no
position.** The position exists, though: each diagram package has a
`/language` entry point whose parser returns warnings with a range and
`related` locations, and `@mermaid-js/language-service` (same beta) returns
them from `doc.diagnostics()`. A backend that wants positioned warnings should
be built on one of those, not on `parse`. This spike used `parse`.

On 15 hand-written diagrams that each break one or two of our rules, our rules
reported 19 findings and the language service reported 3 warnings: the two
duplicates above (`GIT_DUPLICATE_ID`, `PIE_DUPLICATE_SLICE`) and one we have no
rule for (`STYLE_UNKNOWN_NODE`, a `style` line naming a node that does not
exist). It reported nothing for duplicate edges, self-loops, duplicate
participants, classes, methods, transitions or attributes, or an undefined
gantt dependency. That is a small sample, and it says 13's warnings are a
complement to our rules and not a substitute.

## Upstream's language server, against the VS Code extension

Upstream ships editor tooling outside the `mermaid` package, at the same beta:

- `@mermaid-js/language-service`: diagnostics, hover, completion, rename,
  folding and semantic tokens, plus `mermaidFences(markdown)`.
- `@mermaid-js/language-server`: the service over LSP (stdio) for `.mmd` and
  `.mermaid` files, with Markdown as a client opt-in.
- CodeMirror and Monaco adapters.

`scripts/mermaid13-lsp-probe.mjs` starts the server and drives it with real LSP
messages over 18 small documents, beside what `mermaid-lint-vscode` shows for
the same text. In that script the extension's side is core's `lintMarkdown`
with default rules, which is its whole diagnostics path. The findings were then
checked in a real VS Code with both loaded; see
[In a real VS Code](#in-a-real-vs-code).

**Neither replaces the other.** Upstream's server is the better editor for
writing a diagram. The extension is the better linter of one.

| | `mermaid-lint-vscode` | Upstream server |
|---|---|---|
| Syntax errors in `.mmd` | Yes | Yes |
| Syntax errors in Markdown fences | Yes, by default | Yes, when the client opts in |
| Backtick, tilde and list-item fences | Yes | Yes |
| Fence in a block quote | No | No |
| Position under front matter and `%%` comments | Correct | Correct |
| CRLF files | Correct | Correct |
| Underline | Error column to end of line | The offending token |
| Related locations | No | Yes |
| Unclosed fence | Reported | Silent |
| Empty fence | "empty mermaid block" | `UNSUPPORTED_DIAGRAM`, on the closing fence |
| Misspelled diagram type | "did you mean `flowchart`?" | "No diagram type detected…" |
| Semantic rules | 103 | A few warnings |
| Suppression directives, project config | Yes | No |
| Quick-fix | Yes | No code actions |
| Hover, completion, rename, go to definition, outline, folding, semantic tokens | No | Yes |

What the cases showed:

- **Syntax verdicts matched on every case.** Line numbers matched too. The
  column differed by one on the unclosed bracket: upstream points at the `[`,
  the extension at the character after it.
- **Upstream's range is better.** It underlines the one offending token and
  attaches the place the parser gave up as related information. The extension
  underlines to the end of the line.
- **Upstream's Markdown mode has a wrong line number in its message.** The
  range is correct in file coordinates, but the text still says "the `[` at
  line 2" for a defect on line 5 of the file. The message cites the line
  within the fence.
- **Upstream says nothing about a fence that never closes**, which is the
  Markdown mistake that hides every diagram after it.
- **Semantic coverage is where they part.** Duplicate edges, a self-loop and a
  duplicate participant got warnings from the extension and nothing from
  upstream. The duplicate gitGraph commit id got one from both. A `style` line
  for a node that does not exist got one from upstream only.
- **Messages differ in kind.** For `A -> B` the extension says `->` is not a
  flowchart arrow and offers the fix. Upstream says it expected a line break,
  `;` or the end of the text.

Speed is not a reason to choose. One edit to a 20-fence Markdown file took
4.8 ms through `lintMarkdown` and 0.8 ms from `didChange` to
`publishDiagnostics`, both far under the extension's 300 ms debounce. The
server took about 200 ms from spawn to initialized.

What this means for [#184](https://github.com/jasonworden/mermaid-lint/issues/184)
and the extension:

- Users of Neovim, Helix, Zed and the rest can get syntax diagnostics from
  upstream's server once 13 ships. Building our own server only for that is no
  longer worth it.
- What they would still lack is what the extension adds: semantic rules,
  suppression, project config, quick-fixes and the unclosed-fence check.
- The two can run side by side, at the cost of every syntax error being
  reported twice, in different words.
- Building our rules onto upstream's service avoids that, and it works. See
  the next section.

### Our rules on upstream's server

**It works, in about 75 lines, through a hook that was not made for it.**
`createLanguageService({ facets })` and `startServer(connection, { facets })`
take rows that replace a first-party row of the same type. The option exists
so a host can bundle a facet eagerly. `scripts/lib/mermaid13-rules-facets.mjs`
uses it to hand back upstream's own facet for every diagram type, with `parse`
wrapped to append what `checkSemantics` finds.

`scripts/lib/mermaid13-rules-server.mjs` is upstream's server started that
way. Through real LSP messages, on Markdown documents, one server then
reported:

- upstream's syntax errors, unchanged;
- our `no-duplicate-edges`, `no-self-loop` and
  `sequence-duplicate-participant` warnings, at the right file lines;
- upstream's own `STYLE_UNKNOWN_NODE` warning beside them;
- nothing for a line under a `mermaid-lint-disable-next-line` directive.

Rename and hover still worked, since the wrapper passes the rest of the facet
through.

What this does not give, and what it costs:

- **No document-level checks.** A facet sees one fence. The unclosed-fence
  error and `<!-- mermaid-lint-disable-file -->` live outside any fence, so
  neither can be done this way.
- **No quick-fixes.** Upstream's server has no code actions. Whether a host
  can add a handler to the same connection was not checked.
- **Project config is not wired.** The wrapper runs default rules. A facet's
  `parse` must be synchronous, so config would have to be loaded at startup.
- **Line numbers in our messages are wrong in Markdown**, in the same way
  upstream's are: "first on line 2" for a line that is 5 in the file. The
  range is right. Carrying the first occurrence as a related location, as
  upstream does, would remove the need to cite a line at all.
- **Overlapping rules report twice.** The duplicate gitGraph commit id came
  back from both. Each overlap needs our rule turned off.
- **It rests on an undocumented use of a beta API.** Replacing every
  first-party row is allowed today and is not what the option is described
  as being for.

So option 2 of #184 is real: one server can carry upstream's editor features
and our rules. It is the cheapest way to give other editors our rules, and it
would not replace `mermaid-lint-vscode` as it stands, which also has the
document-level checks, quick-fixes and config.

### In a real VS Code

Everything above was then run in VS Code 1.150.0 (stable), launched by
`@vscode/test-electron`, on macOS. `packages/vscode/e2e/spike13` loads the
built `mermaid-lint-vscode` beside a test-only extension that starts a mermaid
13 language server through `vscode-languageclient`, opens nine documents in
an editor, and reads back what VS Code itself holds. Three runs, all checks
passing:

| Run | What was loaded |
|---|---|
| `none` | `mermaid-lint-vscode` alone |
| `upstream` | plus upstream's server as shipped |
| `rules` | plus upstream's server with our rules added |

- **The two run side by side without interfering.** Each kept reporting what
  it reported alone. The extension's quick-fix ("Fix auto-fixable Mermaid
  issues") was offered in all three runs.
- **Every syntax error then shows twice**, once from each, in different words
  and with different underlines. A duplicate gitGraph commit id also shows
  twice.
- **Hover and rename inside a Markdown fence come only from the server.** The
  `none` run got no hover and no rename at the same positions, so VS Code's
  built-in Markdown support is not what answered.
- **Upstream's server is silent on an unclosed fence** in the editor too, and
  the extension reports it.
- **Our rules arrive through upstream's server** in the `rules` run: the
  duplicate-edge warning came from the server, and the same edge under a
  `mermaid-lint-disable-next-line` directive did not. With the extension also loaded
  it then appears twice, so that route is for editors without the extension.
- The Node-side comparison held: same lines, same verdicts, same ranges.

Not covered: other editors (Neovim, Helix, Zed, JetBrains), Windows and Linux,
and the VS Code floor in `engines.vscode`.

## Speed

13 is faster than what ships today on every input measured. "What ships" is
`validateBlock`: merman first, then mermaid 12 when merman rejects a body or
its verdict is not trusted. The 13 backend is one parser with no fallback.

Warm, semantic rules off on both sides, median of 5 passes (Apple M5 Pro,
Node 26.5):

| Input | Bodies | Existing pipeline | mermaid 13 | Speed-up |
|---|---|---|---|---|
| Real valid diagrams (unmutated) | 583 | 460 ms (0.79 ms each) | 20 ms (0.03 ms each) | 23× |
| All valid, mutations included | 2,166 | 3,656 ms (1.69 ms each) | 44 ms (0.02 ms each) | 83× |
| Broken | 4,086 | 6,332 ms (1.55 ms each) | 77 ms (0.02 ms each) | 82× |

Cold start, a fresh process importing a backend and validating one flowchart,
median of 7:

| | Time |
|---|---|
| Existing pipeline, fast path only (merman) | 35 ms |
| Existing pipeline, first fallback (mermaid 12 and jsdom) | 225 ms |
| mermaid 13 | 35 ms |

Why the gap is that large:

- **The fast path is taken less often than its name suggests.** merman
  accepted all 583 real valid diagrams, but 137 of them still went to mermaid
  12, because their type is on the untrusted list or a shape check fired
  (`classDiagram` 42, `block` 30, `mindmap` 18, `agentflow` 13,
  `eventmodeling` 12). With mutations included, 1,237 of 2,166 valid bodies
  fell back.
- **Every broken diagram pays for mermaid 12**, at about 1.4 ms each including
  the position work in `validate.ts`.
- **Parser against parser, 13 also wins**: 0.02 to 0.03 ms per valid body,
  against about 0.09 ms for merman and 2.1 to 2.5 ms for mermaid 12.

How far this carries to a real repository:

- This corpus overstates the fallback rate. Upstream's docs cover every
  diagram type about evenly, and a repository of flowcharts and sequence
  diagrams takes the fast path almost every time. There the gain is roughly
  0.09 ms to 0.03 ms per diagram, which nobody will notice.
- The gains a user would notice are the 225 ms mermaid 12 load, paid once per
  process by the first diagram that falls back, and files with many class,
  block or mindmap diagrams.
- CLI wall time end to end was not measured. Process start and file discovery
  are in it and are the same for both.

## What the backend did not need

`packages/core/src/validate13.ts` is about 190 lines against 967 for
`validate.ts`. It has no jsdom or DOMPurify bootstrap, no `preprocess.ts` line
mapping, no position fallback chain and no merman. A test confirms 13 reports
the true line under front matter and a `%%` comment.

## Behind the real pipeline

`MERMAID_LINT_SPIKE_BACKEND=13` makes `validateBlock` skip merman and mermaid
12 and ask mermaid 13 instead, through a 20-line adapter that passes 13's
message, line and column straight through. It is a switch for this spike, not
a supported setting. The existing suite was then run unchanged
(`pnpm test:mermaid13`).

**2,114 of 2,136 tests pass. 22 fail, and one of them is a verdict.**

Most of the suite never reaches a parser, so the fairer base is the tests that
do: 317 in-process tests reach the swapped code, plus the CLI tests, which run
the built binary. 19 of the 317 fail, and 3 CLI tests.

| Cause | Tests | What it is |
|---|---|---|
| Line citations in parser prose | 14 | Tests of `mapParserMessageLines` on jison, Langium, treeView, usecase and eventmodeling messages. 13 never emits those forms. |
| Translated message, suggestion and `fixable` | 6 | Tests expect `explain/`'s wording ("sequence message is missing a colon"), its corrected line, and the fixable marker. The adapter passes 13's message and has neither. One of the six, the SARIF snapshot, also records a column one to the left. |
| Verdict: requirement trailing whitespace | 1 | Known from the corpus. 12 rejects, 13 accepts. |
| Verdict: `%%` comment above front matter | 1 | **New.** 12 rejects the diagram. 13 accepts it with no warning. Our `frontmatter-must-be-first` rule still fires, as a warning instead of riding on the parse error. |

What that says about the cost of the opt-in step in #229:

- **Line numbers, suppression, `--fix` and every semantic rule carried over
  untouched.** No test failed on any of them. One column moved: the SARIF
  snapshot has an unclosed edge label at column 8 on 13 and column 9 on 12,
  because 13 points at the opening `|`.
- **The 14 citation tests go away with the code they test.** They cover
  machinery 13 makes unnecessary.
- **13 brings a citation problem of its own.** Its messages name body lines:
  "the `[` at line 2" on a diagnostic at file line 7. This is the defect seen
  in upstream's Markdown mode. A real adapter has to map those numbers or drop
  them, so `mapParserMessageLines` is replaced by something smaller, not
  deleted outright.
- **Suggestions and the fixable marker are the real work.** `explain/` derives
  both from mermaid 12's raw message. On 13 they have to be derived from its
  diagnostic codes and ranges instead. For `A -> B` the pipeline on 12 says
  "`->` is not a flowchart arrow", offers `A --> B` and marks it fixable. On 13
  it says "Expected a line break or `;` or the end of the text, got `-`" and
  offers nothing. `--fix` itself still works; it does not depend on the
  parser's message.
- **The front-matter case is a second direction-3 risk**, like requirement
  whitespace: a diagram a 13-backed linter passes that fails on a renderer
  running 12. It did not show up in the corpus, which has no such body.

## What an adapter still has to do

- Clamp an end-of-text position to the last line of the body. The spike
  adapter does this.
- Map or drop the body-line numbers inside 13's messages.
- Rebuild suggestions and the fixable marker from 13's codes and ranges.
- Write its own message for an unknown header. 13's
  `No diagram type detected…` message echoes the whole body and ends with
  advice about registering plugins.
- Take the message from `diagnostics[0].message`. `MermaidError.message` is
  multi-line: it carries a code frame, the expected list and a count of
  further errors.
- Decide what to do with the second and later diagnostics.

## Limits of this spike

- The corpus was built to find where merman and 12 disagree, so its mutations
  lean towards stray characters and truncation. It has 2,166 valid bodies, and
  the upstream docs were not mutated. A disagreement on valid input that
  neither set contains would not show up.
- Upstream says APIs can change between betas. The figures are for beta.5 only.
- `mermaid@13.0.0-beta.5` does not depend on `@mermaid-js/diagram-zenuml`, so
  ZenUML was not tested beyond the `UNSUPPORTED_DIAGRAM` code (#212).
- Rendering was not compared. Two parsers that accept the same text can still
  draw it differently.

## Reproducing

```sh
pnpm install && pnpm -r build
git clone --depth 1 --filter=blob:none --sparse --branch mermaid@12.4.1 \
  https://github.com/mermaid-js/mermaid /tmp/mermaid
git -C /tmp/mermaid sparse-checkout set packages/mermaid/src/docs/syntax
pnpm probe:mermaid13 --docs /tmp/mermaid/packages/mermaid/src/docs/syntax \
  --json /tmp/mermaid13.json
```

`--json` writes every body with both verdicts, both positions and both
messages. `--examples <n>` sets how many disagreements are printed per diagram
type (3 by default).

The timings come from a second script over the same corpus:

```sh
pnpm bench:mermaid13 --docs /tmp/mermaid/packages/mermaid/src/docs/syntax
```

The language-server comparison is a third script and needs no docs checkout:

```sh
pnpm probe:mermaid13-lsp
```

The real-VS Code runs (they download VS Code on first use):

```sh
pnpm --filter mermaid-lint-vscode spike13:e2e          # upstream's server
pnpm --filter mermaid-lint-vscode spike13:e2e rules    # with our rules added
pnpm --filter mermaid-lint-vscode spike13:e2e none     # the extension alone
```

The existing suite on mermaid 13 (22 failures expected, listed above):

```sh
pnpm test:mermaid13
```
