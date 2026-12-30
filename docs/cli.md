# CLI

Install it in your project, then run it from there:

```bash
npm install --save-dev mermaid-lint
npx mermaid-lint
```

Your lockfile then pins the version, so CI and every machine run the same one.
With pnpm, install with `pnpm add -D` and run `pnpm exec mermaid-lint`; with
Yarn, `yarn add -D` and `yarn mermaid-lint`; with Bun, `bun add -d` and
`bunx mermaid-lint`.

To try it, or in a repository with no `package.json`, `npx mermaid-lint` works
with nothing installed: npx downloads the latest release and runs it.

[`mermaid-lint`](https://www.npmjs.com/package/mermaid-lint) and
[`@mermaid-lint/cli`](https://www.npmjs.com/package/@mermaid-lint/cli) are the
same tool at the same version. If your project has `@mermaid-lint/cli`, there
is no need to switch.

By default, the CLI validates git-tracked `.md`, `.mdx`, `.markdown`, `.mdoc`,
`.markdoc`, `.mmd` and `.mermaid` files. A `.mmd` or `.mermaid` file is one whole diagram; the
others are Markdown. It exits with `0` when all diagrams are valid, `1` when validation fails
(or warnings are promoted by `--strict`), and `2` for usage or IO errors.

## Common Commands

```bash
npx mermaid-lint                        # validate git-tracked supported files
npx mermaid-lint --all                  # scan every supported file on disk
npx mermaid-lint "docs/**/*.md"         # lint a quoted glob pattern
npx mermaid-lint --include "docs/**/*.md" --exclude "docs/archive/**"
npx mermaid-lint --ext crv              # also discover *.crv files
npx mermaid-lint docs/page.crv          # explicitly named files always lint
npx mermaid-lint -                      # read Markdown, or a bare diagram, from stdin
cat diagram.mmd | npx mermaid-lint -    # lint a bare diagram (see Stdin below)
npx mermaid-lint --no-gitignore         # include gitignored files
npx mermaid-lint --changed              # only files with uncommitted changes
npx mermaid-lint --since origin/main    # only files changed on this branch
npx mermaid-lint --quiet                # failures and the summary only: no warnings
npx mermaid-lint --format json          # machine-readable output
npx mermaid-lint --format sarif         # SARIF 2.1.0 for code scanning
npx mermaid-lint --strict               # treat semantic warnings as errors
npx mermaid-lint --no-semantic          # skip semantic checks
npx mermaid-lint --render               # also render each diagram (mermaid 13): render-only errors and warnings
npx mermaid-lint --fix                  # autofix mechanical issues
npx mermaid-lint --fix "docs/**/*.md"   # autofix only matching files
npx mermaid-lint --cache                # skip files unchanged since the last --cache run
npx mermaid-lint --watch "docs/**/*.md" # re-lint each file when you save it (see Watch Mode below)
npx mermaid-lint explain no-self-loop   # print a rule's default severity, scope, rationale and examples
npx mermaid-lint doctor                 # report on the repo's diagrams (see Doctor below)
npx mermaid-lint fmt                    # lay out diagrams: indentation, blank lines (see Formatting below)
npx mermaid-lint fmt --check            # in CI: exit 1 if any diagram needs formatting
npx mermaid-lint check                  # in CI: lint, then fmt --check, in one run (see Check below)
npx mermaid-lint fix                    # --fix, then fmt, written in place: the fix for what check reports
```

## Stdin

`-` reads the document from stdin and reports it as `<stdin>`. It is linted
as a bare diagram, like a `.mmd` file, when it has no Mermaid fence and its
first statement (after any frontmatter, `%%` comments and blank lines) is a
diagram-type keyword such as `flowchart` or `sequenceDiagram`, spelled exactly
(the spellings mermaid 13 takes without `-beta`, such as `sankey` or `packet`,
count too). Anything else is read as Markdown, so piping a document with no
diagrams still passes. `--fix` follows the same rule and writes the result to
stdout.

A keyword that is also an ordinary word (`pie`, `packet`, `venn`) can open
a sentence or a heading, so for those the rest of the line decides: it must be
empty, or only what mermaid 13 reads on that header, such as a direction
(`flowchart LR`), a title (`pie title Pets`), `showData` or an xychart
orientation. A `%%` comment and anything after a `;` (`graph TD; A-->B`) are
left out first. Any other text after the keyword, a single word included
(`packet loss`, `venn diagrams - a primer`), makes the text Markdown.

A misspelled keyword (`flowchar TD`) is therefore read as Markdown and holds no
diagram; the text output says so with a `note:` line on stderr (not under
`--quiet`), so a bare diagram cannot pass unchecked without a trace.

## Discovery

When no paths are passed, discovery uses `git ls-files` for:

- `.md`
- `.mdx`
- `.markdown`
- `.mdoc` and `.markdoc` (see [Markdoc](#markdoc))
- `.mmd`
- `.mermaid`

Use `--all` to scan the filesystem instead, `--ext <ext>` to add supported
extensions, or explicit file paths to lint a file regardless of extension.

### Markdoc

[Markdoc](https://markdoc.dev) files (`.mdoc`, `.markdoc`) are read as
Markdown. Mermaid fences are linted inside tags such as
`{% callout %}`, and with an annotation after the language
(```` ```mermaid {% caption="Flow" %} ````), which `fmt` keeps.

Markdoc syntax inside a diagram is not supported. mermaid-lint does not
evaluate it, so a variable (`A[{% $name %}]`) or a tag (`{% if $x %}`) in the
fence is reported as a parse error, though Markdoc accepts it.

## Changed Files Only

In a large docs repository, `--changed` and `--since <ref>` lint only what you
touched:

- `--since <ref>` keeps files that differ between the working tree and the
  merge base of `<ref>` and `HEAD` — the same set as `git diff --name-only
  <ref>...`, plus anything staged or unstaged on top — and untracked files that
  `.gitignore` does not exclude. Commits that landed on `<ref>` after your
  branch forked do not count.
- `--changed` is `--since HEAD`: just the uncommitted work — staged, unstaged
  and untracked files. Useful in pre-commit hooks and editor tasks.

The two flags are mutually exclusive; passing both is a usage error (exit `2`).

The changed set **narrows** the normal selection rather than replacing it, so
`--include`/`--exclude`, `--ext`, `.gitignore`, `--all` and config `files` /
`ignore` / `extensions` all still apply. That includes explicit paths and
globs: `mermaid-lint --changed "docs/**/*.md"` lints the changed files under
`docs/`, and a file you name that has not changed is skipped. In this mode
default discovery also includes untracked files, so a new document is linted
before you `git add` it.

- Deleted files are skipped.
- If nothing is left to lint, the CLI prints `no changed files to lint` and
  exits `0`. With `--format json` it prints an empty, valid result (`"files":
  []`) and nothing on stderr.
- Outside a git repository, for a ref git cannot resolve, or when the ref shares
  no history with `HEAD` (a shallow clone), the CLI prints an error and exits
  `2`. It never falls back to linting everything.
- The flags cannot be combined with stdin (`-`).
- They work from any subdirectory: git reports repository-relative paths, which
  are matched against the files discovery finds, and output paths stay relative
  to where you ran the command.

`--changed` / `--since` are CLI flags only; there is no config-file equivalent.

## Output

Text output points at the source file, line, column, severity, parser message,
and detected diagram type:

```text
docs/architecture.md:42:5: error: sequence message is missing a colon (sequenceDiagram)
```

When two or more distinct rules fired, a `most common:` line follows the
summary, ranking the top three by count and ending in `, …` if more fired:

```text
checked 12 diagrams in 5 files — 2 failures, 3 warnings
  most common: duplicate-ids ×2, no-self-loop ×2, prefer-flowchart ×1
```

The rollup goes to stderr and is also shown under `--quiet`. It is omitted when
only one rule fired.

While it runs, the CLI names each file it reads on stderr (`scanning
docs/architecture.md`; `checking ...` under `check`). Those lines are for
someone watching the run, so they are printed only when stderr is a terminal:
a CI log, a pipe or a redirected file gets the findings and the summary, not a
line per file. `--quiet` hides them on a terminal too (and hides warnings,
unless `--strict` is on).

On an interactive terminal, a dim hint points at the full report:

```text
  run mermaid-lint doctor for a full report
```

The hint goes to stderr and is shown only when stderr is a terminal and at
least one diagram was checked. It is suppressed by `--quiet`, `--fix`, `--format
json`, `--format sarif`, and a set `CI` environment variable. JSON and SARIF
output keep stderr silent, so neither shows the rollup either.

JSON output is documented in [json-output.md](json-output.md).

`--format sarif` (or `format: 'sarif'` in the config) writes a
[SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html)
log to stdout instead, for GitHub code scanning and other SARIF consumers. It
is built from the same findings as the JSON report and exits with the same
codes; see [sarif-output.md](sarif-output.md) for its
shape and [ci-and-precommit.md](ci-and-precommit.md#github-code-scanning-sarif)
for an upload workflow.

## Doctor

`mermaid-lint doctor` is a read-only report on the repo's Mermaid diagrams:

- files scanned, files with diagrams, and unreadable files
- diagram counts by type, and the largest diagram (path, line, type, line count)
- errors and warnings by rule
- suppression directives, and how many are stale (suppressing nothing)
- a few fun facts

```bash
npx mermaid-lint doctor                  # git-tracked files, like the lint run
npx mermaid-lint doctor --all            # every supported file on disk
npx mermaid-lint doctor "docs/**/*.md"   # a glob or explicit paths
npx mermaid-lint doctor --format json
```

Discovery, `--include`/`--exclude`/`--ext`, `--no-gitignore`, `--no-semantic`,
and the config file work as in the lint run. The one exception is the config
file's `format`, which doctor ignores: it defaults to `text` and only
`--format` changes it (`sarif` is a lint-run format, not a doctor one). `--fix`,
`--strict`, `--quiet`, stdin (`-`), `--changed`, `--since`, `--cache`, and
`--cache-location` are not supported and are rejected as usage errors: doctor
reports on every discovered file and lints each one afresh, so it never reads
or writes the `--cache` file.

Doctor exits `0` whenever it produces a report, even when the diagrams have
errors: it describes the repo, it does not gate it. Use the lint run for that.
It exits `2` on a usage or config error, or when no files are found.

### Formats

`--format text` (the default):

```text
🩺 5 diagrams in 4 files (18 files scanned)

types
  flowchart  ████████████████ 3
  graph      █████            1
  timeline   █████            1

largest       docs/release-history.md:6 — timeline, 18 lines
warnings      1   prefer-flowchart ×1
suppressions  2 (0 stale)

fun facts
  • 3 diagram types in use
  • one lonely graph in docs/integrations/slidev.md
  • README.md holds the most diagrams (2)
  • most-suppressed rule: duplicate-ids (2 directives)
```

`--format json` is the `DoctorReport` documented in
[json-output.md](json-output.md#doctor---format-json).

`--format mermaid` prints a pie chart of diagram types with no fence, ready to
paste into a ` ```mermaid ` block:

```text
pie showData
    title Diagram types
    "flowchart" : 3
    "graph" : 1
    "timeline" : 1
```

`--format badge` prints a [shields.io endpoint](https://shields.io/badges/endpoint-badge)
JSON (`schemaVersion` 1): green when clean, yellow with warnings, red with
errors.

```json
{"schemaVersion":1,"label":"mermaid","message":"5 diagrams · 1 warning","color":"yellow"}
```

`--format markdown` prints a report with the pie chart above plus tables of
types, the top ten rules, the largest diagram, and suppressions. Every
repo-derived value (paths, type names, rule ids, including those inside fun
facts) is written as a code span, so no link, image, `@mention`, HTML or
entity in a file name or diagram header comes alive: the output is safe to
post as a PR comment or job summary.

### Recipes

A job summary in GitHub Actions:

```yaml
- run: npx mermaid-lint doctor --format markdown >> "$GITHUB_STEP_SUMMARY"
```

A live badge: write the badge JSON to a location that is published, then point
shields.io at its raw URL.

```yaml
- run: npx mermaid-lint doctor --format badge > badge.json
# publish badge.json (a gh-pages branch, a gist, a bucket...)
```

```markdown
![mermaid](https://img.shields.io/endpoint?url=<raw-url-of-badge.json>)
```

### Stale suppressions

The `stale` count covers suppression directives that suppress nothing,
including file-scope directives. It needs the `suppression-unused` rule: when
that rule is `off`, or with `--no-semantic`, stale is unknown rather than zero.
Unknown shows as `null` in JSON, is omitted from the text report, and shows as
`—` in Markdown.

## Check

`mermaid-lint check` is the command for CI and pre-commit. It lints every
diagram, then checks its layout as `fmt --check` does, over one set of files
in one pass: each file is read once, linted, then laid out, one at a time.
Both checks always run, even when lint fails, so one run reports everything.
It writes nothing.

```bash
npx mermaid-lint check
npx mermaid-lint check --since origin/main   # only files changed on this branch
npx mermaid-lint check --strict              # warnings fail too
npx mermaid-lint check --diff                # show the layout fmt would apply
pbpaste | npx mermaid-lint check -           # check stdin
```

For each file it prints the lint findings first, exactly as `mermaid-lint`
prints them, then `<file>: would reformat` when `fmt` would change it. A
diagram `fmt` leaves unformatted (a `%% mermaid-lint-fmt: off` line, unbalanced
blocks) is noted on stderr, as `fmt` notes it, and is not a failure. One
summary line ends the run on stderr. With `--diff`, a file that would be
reformatted is shown as the unified diff `fmt --diff` would print for it, in
place of its `would reformat` line, so a CI log shows what to change without a
local run. The summary line ends the run on stderr either way:

```text
checked 14 diagrams in 9 files — 1 failure, 2 files would be reformatted
run mermaid-lint fix to fix what can be fixed and reformat
```

`-` reads stdin as a lint run does (a bare diagram, or Markdown) and reports
it as `<stdin>`; it cannot be combined with paths.

It takes lint's file selection (paths, globs, `--include`, `--exclude`,
`--ext`, `--all`, `--no-gitignore`, `--changed`, `--since`) and `--strict`,
`--quiet` and `--no-semantic`, and reads the config both commands read: `rules`,
`semantic` and `strict` for the lint, `fmt.indent` for the layout, and `files`,
`ignore`, `extensions` and `fences` for both. With `--changed` or `--since` and
nothing changed, it exits `0` with `no changed files to check`.

| Exit | Meaning |
|---|---|
| `0` | every diagram valid and every file formatted |
| `1` | a lint failure (a parse error, an error-severity rule, or a warning under `--strict`), or a file that would be reformatted |
| `2` | a usage error, stdin combined with paths, a file that cannot be read, no files found, or (`--changed` / `--since`) not a git repo, an unknown ref, or no merge base |

`--format json` and `--format sarif` write the lint run's
[JSON report](json-output.md#check---format-json) or
[SARIF log](sarif-output.md#check---format-sarif), with the layout check
added: a `formatted` field per file in JSON, and a `mermaid-format` result per
file that would be reformatted in SARIF. stderr stays silent, as in the lint
run, and `--diff` cannot be combined with either. The config file's `format`
does not apply to `check`; pass `--format`. It has no `--fix`,
no `--indent` (the layout check reads `fmt.indent` from the config, as `fmt
--check` does).

`--cache` (and `--cache-location`) caches the lint as the lint run's
`--cache` does, in the same file, so a `check --cache` and a `mermaid-lint
--cache` run reuse each other's results. Only the lint is cached: the layout
check is plain string work, so it runs on every file every time and can never
replay a stale verdict, such as one from before an `fmt.indent` change. Stdin
is never cached.

## Autofix

`--fix` applies only mechanical, meaning-preserving corrections:

- Normalize flowchart arrows such as `->` to `-->`.
- Insert missing sequence-message colons.
- Put a space after the `:` of a state note mermaid would cut
  (`note left of A:text`, [`state-truncated-text`](semantic-rules.md)).
- Write a `;` in a state diagram's text as `#59;`, where mermaid would cut the
  text and draw the rest as states (`A --> B: x; y`,
  [`state-semicolon`](semantic-rules.md)). A `;` that ends a statement, or has
  a statement after it, is reported and left alone.
- Rewrite a gantt `excludes` word mermaid ignores that can mean one day only
  (`weekend`, `sat`, `sundays`; [`gantt-ignored-exclude`](semantic-rules.md)).
- Rewrite the case of a word mermaid reads in one case only (`%%{INIT:`,
  `xychart Horizontal`, C4 `$BgColor=`, venn `Fill:`;
  [`keyword-case-ignored`](semantic-rules.md)).
- Put the `@` into a sequence `link` that has none, or a blank before it,
  where the address is plain ([`sequence-link-label-cut`](semantic-rules.md)).
- Move a pipe label in a block diagram inside its edge (`A -->|x| B` becomes
  `A -- "x" --> B`), except on a two-headed edge, which would lose an arrowhead
  ([`block-stray-node`](semantic-rules.md)).
- Close unclosed Markdown code fences when the CLI owns the file rewrite.

The arrows, colons and fences are syntax fixes and always apply. The other
six correct a semantic rule's finding, so each follows that rule: it applies
only where the rule would report the line, never where the rule is `off` in
your config (or `--no-semantic` / `semantic: false` turns every rule off), and
never on a line a suppression directive covers for that rule. Other semantic
findings are reported but never auto-changed.

### `mermaid-lint fix`

`mermaid-lint fix` is the one command for what [`check`](#check) reports: it
applies `--fix`'s corrections, then [`fmt`](#formatting)'s layout, and writes
the result.

```bash
npx mermaid-lint fix
npx mermaid-lint fix --since origin/main
npx mermaid-lint fix --diff                  # dry run: show what it would write
pbpaste | npx mermaid-lint fix - | pbcopy    # fix stdin, write the result to stdout
```

Fixes come first and the layout last. `--fix` never changes a line count, which
the markdownlint, remark and textlint fixers depend on, while `fmt` is free to;
laying out the fixed text means no line has to be mapped through a layout
change. The same reason keeps `fix` out of those hosts' fixers: it is
CLI-only.

It then lints the text it wrote and prints what is left (errors only a person
can fix, and warnings) at their lines and columns in the formatted file, as
`mermaid-lint` would print them on a second run. It prints `fixed: <file>` for
each file it rewrote, and a summary on stderr. Running it again changes
nothing.

`--check` makes it a dry run: it writes nothing, lists the files it would
change, and exits `1` if there are any. `--diff` (which implies `--check`)
prints one unified diff per file instead, covering the fixes and the layout
together. Either way, what would be left is reported at its lines in the text
`fix` would write.

`-` fixes stdin as a lint run reads it (a bare diagram, or Markdown) and writes
the whole result to stdout, changed or not; it cannot be combined with paths.
Whenever stdout carries a document or a diff (`-`, `--diff`), what is left to
report goes to stderr instead, so stdout can be piped as it is.

It takes lint's file selection, `--strict`, `--quiet`, `--no-semantic`, and
`fmt`'s `--indent` (which overrides the config's `fmt.indent`). It exits `0`
when nothing is left to report, `1` when findings remain that fail the lint
run (or warnings, under `--strict`) or, with `--check` or `--diff`, a file
would change, and `2` for a usage error, stdin combined with paths, a file that
cannot be read or written, or no files found. It has no `--format`; `--fix`
and `fmt` each still work on their own.

## Formatting

`mermaid-lint fmt` lays out diagrams so that a repo's diagrams look alike
([why it changes only whitespace](https://jasonworden.com/blog/formatting-mermaid-diagrams/)):

- indents each block by how deeply it is nested, in these diagram types:
  - `flowchart` / `graph`: `subgraph … end`
  - `sequenceDiagram`: `alt`/`loop`/`opt`/`par`/`critical`/`break`/`rect`/
    `box … end`, with `else`/`and`/`option` level with their block's opening
    line
  - `stateDiagram` / `stateDiagram-v2`: `state X { … }`
  - `classDiagram` / `classDiagram-v2`: `class X { … }` and `namespace N { … }`
  - `block-beta` / `block`: `block … end` and `block:id … end`. A diagram with
    `block` or `end` anywhere but at the start of a line that opens a block, or
    alone on the line that closes one, is left alone (`inline-block`)
  - `erDiagram`: entity attribute bodies `ENTITY { … }`
  - `C4Context` / `C4Container` / `C4Component` / `C4Dynamic` /
    `C4Deployment`: boundaries such as `System_Boundary(…) { … }` and
    deployment nodes such as `Deployment_Node(…) { … }`
  - `requirementDiagram`: `requirement x { … }` (and its variants such as
    `functionalRequirement`) and `element y { … }`
  - `swimlane-beta` / `swimlane` and `flowchart-elk`: as `flowchart`
  - `agentflow-beta` / `agentflow`: `flow … end` and `global … end`
  - `usecase-beta` / `usecase`: `systemBoundary … end`
  - `wardley-beta` / `wardley`: `pipeline X { … }`
  - `zenuml`: `{ … }` blocks, with `} else {`, `} catch {` and the like level
    with their block's opening line
- indents every statement one level under the header in the types with no
  blocks, and their sections one level more:
  - `gantt`, `journey` and `timeline`: the lines after a `section` one level
    deeper (a timeline event continued on its own line, `: Google`, one more)
  - `cynefin-beta` / `cynefin`: a domain's items (`"Probe"`) one level under
    the domain (`complex`); transitions stay at the first level
  - `pie`, `gitGraph`, `quadrantChart`, `xychart-beta` / `xychart`,
    `packet-beta` / `packet`, `architecture-beta` / `architecture`,
    `radar-beta` / `radar` and `info`
- leaves the indentation of `sankey-beta` / `sankey` as it is: a row's first
  field starts the line
- trims trailing whitespace only in the types whose lexers skip it and end a
  statement at the line break: C4 (but not on a `title` line, whose text keeps
  it), `block-beta`, `pie`, `gitGraph`, `packet`, `architecture`, `radar`,
  `info`, `cynefin`, `usecase`, `wardley` (but not on a line with a link
  label, `A -> B; label`) and `zenuml` (but not on a `//` comment), and never
  on a line holding a `%%` comment or directive. Every other type keeps the
  tail of every line, because its lexer can read it: a blank before the line
  break lets a statement run on into the next line (state `A --> `,
  sequence `A->> `, class or ER `A --> B : `, a flowchart
  `classDef c fill:#f00, `), and in some it is text (a flowchart
  `subgraph S ` gets a generated id rather than `S`; a gantt task `A : `
  parses only with its trailing space, and `todayMarker off ` draws the
  marker)
- collapses runs of blank lines into one, except in `xychart`, whose parser
  counts them, and drops blank lines at the start and end of a diagram

```bash
npx mermaid-lint fmt                    # rewrite the files that need it
npx mermaid-lint fmt --check            # write nothing; list them and exit 1
npx mermaid-lint fmt --diff             # as --check, but print a unified diff of each
npx mermaid-lint fmt --indent 2         # 1-8 spaces, or tab (default: 4, or config fmt.indent)
npx mermaid-lint fmt --quiet            # no note for diagrams left unformatted (the summary stays)
npx mermaid-lint fmt "docs/**/*.md"     # a glob or explicit paths
cat README.md | npx mermaid-lint fmt -  # Markdown on stdin, result on stdout
```

**Only whitespace changes**, so a formatted diagram renders as the original
did. `fmt` never rewrites the text of a statement: label spacing, arrows and
quoting stay as you wrote them (`--fix` handles mechanical syntax fixes).
It also leaves these byte for byte:

- every diagram type not listed above. Indentation is structure in mindmap,
  kanban, treeView-beta, ishikawa-beta, treemap-beta and venn-beta;
  eventmodeling closes a data block only at the start of a line; json and
  yaml are data; and a railroad grammar's continued productions are aligned
  by hand.
- frontmatter, and text that spans lines: a quoted label continued on the next
  line (in `"…"` or, where the type reads them, `'…'`), `accDescr { … }`, a
  multi-line `%%{ … }%%` directive, a state `note … end note`, a `{ … }`,
  `[ … ]` or `( … )` run continued on the next line (agentflow and usecase
  metadata, a radar curve, an xychart array), a zenuml `/* … */` comment, and
  an edge label continued on the next line (`A -- first` or `A -->|first`)
- the line after a statement whose argument mermaid reads from the next line:
  a bare `title`, `section` or gantt setting, a timeline event with no text
  (`2004 :`), a gantt `click … call f(` whose arguments go on, an agentflow
  `flow`, `connector` or `click` with no argument, and a line ending in a
  `%%{ … }%%` directive
- in pie, gitGraph, packet, architecture, radar, info, cynefin and wardley, a
  line starting with `---`: their lexer skips a `---` … `---` block anywhere,
  and counts its closer only at the start of a line
- a `%%{ … }%%` directive line in the types that keep every tail, a line
  starting with a single `%`, and a flowchart or agentflow `accTitle:` or
  `accDescr:` line holding `direction` and a word, which mermaid reads as
  written only at the start of a line
- whitespace other than spaces and tabs (a no-break space may be part of a
  label)
- a diagram whose blocks do not balance (an `end` or `}` with nothing open, or
  a block never closed): it is left alone rather than half-formatted
- an unclosed fence, a fenced block whose lines lack the fence's indentation,
  and a block that mixes CRLF and LF line endings, or holds another character
  mermaid reads as a line break (a lone CR, U+2028, U+2029, NEL, VT or FF).
  Otherwise each block keeps its line endings.
- a diagram with a `%% mermaid-lint-fmt: off` line anywhere in it (see
  [Turning formatting off](#turning-formatting-off-for-one-diagram))

When `fmt` declines a whole diagram of a type it formats, for one of the last
two reasons or because a stray `"` leaves a string open, it says so on stderr,
with the line of the block's opening fence (1 for a `.mmd` file, and `<stdin>`
as the name for stdin), so a diagram does not stay unformatted with no clue
why:

```text
note: docs/a.md:12: left unformatted: its blocks do not balance (an `end` or `}` with nothing open, or a block never closed)
```

The reasons are unbalanced blocks, an odd number of `"` leaving a string open,
a line lacking the fence's indentation, mixed line endings, an
unclosed fence, and a `%% mermaid-lint-fmt: off` line. A note is not a failure: it changes no exit code, with or
without `--check`. `--quiet` silences the notes. Other diagram types are left
alone by design and get no note.

### Turning formatting off for one diagram

To keep `fmt` away from a hand-tuned diagram without excluding its whole file,
put a `%%` comment reading `mermaid-lint-fmt: off` on a line of its own
anywhere in the diagram, beside any
[lint suppression directives](semantic-rules.md#suppressions). Text after `off`
is yours, for a reason:

````markdown
```mermaid
flowchart LR
  %% mermaid-lint-fmt: off -- columns aligned by hand
  A  -->  B
```
````

`fmt` then leaves that diagram byte for byte, with or without `--check`, and
notes it like any other diagram left unformatted (`left unformatted: formatting
is turned off by a ...`), so `--quiet` hides the note. It covers the whole
diagram; there is no directive for part of one. The `format_mermaid` MCP tool,
VS Code's Format Document, the
[Prettier plugin](../packages/prettier/README.md), and the markdownlint,
remark and textlint unformatted-diagram rules all honor it too. A diagram of
a type `fmt` does not lay out is left alone anyway, so its directive gets no
note.

A run ends with a summary line on stderr, as the lint run does. Writing:

```text
formatted: docs/a.md
formatted: docs/b.mmd
formatted 3 of 14 diagrams in 2 files, 1 diagram left unformatted
```

With `--check`, the files that would change go to stdout, one per line, and
the summary to stderr. With `--diff` (alone, or with `--check`, which it
implies) stdout has a unified diff of each of those files instead, under the
path the lint run would print (`<stdin>` for stdin), built from the same
formatter output, so `patch -p0 < fmt.diff` applies it. Its exit codes are
`--check`'s, and the notes and summary still go to stderr:

```diff
--- docs/flow.mmd
+++ docs/flow.mmd
@@ -1,4 +1,4 @@
 flowchart TD
-subgraph S
-A-->B
-end
+    subgraph S
+        A-->B
+    end
```

The summary for `--check`:

```text
14 diagrams in 6 files — all formatted
2 files would be reformatted, 1 diagram left unformatted; run mermaid-lint fmt
```

A run that finds no diagrams says `found no Mermaid diagrams in 3 files`, and
one where nothing changed (written or checked) says `… — all formatted`, or
`… — 13 formatted, 1 diagram left unformatted`. `--quiet` hides the notes,
not the summary, as the lint run's `--quiet` keeps its summary. On a color
terminal the `formatted:` and `note:` labels and the summary are colored; set
`NO_COLOR` (or `FORCE_COLOR`) as for the lint run. The `--check` file list and
the stdin document on stdout are never colored; a `--diff` is, as git colors
one, only when stdout is a color terminal. With `--changed` or `--since`
and nothing changed, `fmt` prints `no changed files to format` and exits `0`.

Text outside Mermaid blocks is never touched. Discovery, `--include`/
`--exclude`/`--ext`, `--all`, `--no-gitignore`, `--changed`/`--since`, and the
config file's `files`, `ignore`, `extensions`, and `fences` work as in the lint
run. The indentation width comes from `--indent`, then the config file's
`fmt: { indent }`, then the default of 4. Set it in the config file, not only in
a CI script, so `fmt --check` in CI and every other formatter run in the repo
(an editor task, the MCP server) agree. Stdin (`-`) is read as in the lint run
(a bare diagram, or Markdown; see [Stdin](#stdin)), and cannot be combined with
paths. `--fix`, `--strict`, `--no-semantic`, `--render`, `--format`, `--cache`,
and `--cache-location` are lint-run flags and are rejected as usage errors.

markdownlint, remark, and textlint can report the diagrams `fmt` would change
as part of their own run, through an opt-in rule: `mermaid-format` in
[@mermaid-lint/markdownlint](../packages/markdownlint/README.md#reporting-unformatted-diagrams-mermaid-format),
and the `fmt` option of
[@mermaid-lint/remark](../packages/remark/README.md#reporting-unformatted-diagrams-fmt)
and [@mermaid-lint/textlint](../packages/textlint/README.md#reporting-unformatted-diagrams-fmt).
They only report: formatting can change a diagram's line count, so it is never
wired into those tools' fixers. They do not read the config file, so give them
the same indent as `fmt.indent`.

`fmt` exits `0` when it has nothing to do or has written every file (with
`--check` or `--diff`: when nothing would change), `1` when `--check` or
`--diff` finds files that
would change or a file cannot be read or written, and `2` on a usage or config
error, or when no files are found.

The formatter is also in the core API as `formatText` and `formatBlockBody`;
`formatTextWithReport` returns the text, the number of Mermaid blocks found
(`diagrams`) and changed (`formatted`), and the blocks left unformatted, each
with its `line` and a `reason` code (`unbalanced-blocks`, `open-string`,
`fence-indent`, `mixed-line-endings`, `other-line-break`, `too-long`,
`unclosed-fence`, `inline-block`, `disabled`), and
`FORMAT_SKIP_REASONS` holds the text the CLI prints for each.
Unlike `fixBlockBody` it can change a diagram's line count, so it is not wired
into the markdownlint, remark, or textlint fixers.

## Caching

`--cache` skips files whose contents have not changed since the last `--cache`
run and replays their stored results, so repeated local runs only re-lint what
you edited. Output and exit codes are identical to an uncached run: the cache
keeps document-level findings (file-scope directive problems and unused file
directives) and the counts behind the `most common:` rollup and type
distribution, not just each diagram's findings.

```bash
npx mermaid-lint --cache
npx mermaid-lint --cache --cache-location .cache/mermaidlint
```

- The cache lives in `.mermaidlintcache` in the current directory, or wherever
  `--cache-location <path>` points (the directory must exist). Add it to your
  `.gitignore`:

  ```gitignore
  .mermaidlintcache
  ```

- Each file is keyed on its path, relative to the cache file, and a SHA-256
  hash of its contents.
- The whole cache is discarded when anything else that decides results
  changes: the mermaid-lint version, the mermaid in use,
  the Node.js version, the resolved rules and `fences` (from config,
  `--no-semantic`, or `semantic: false`), or the render check (`--render` or
  `render: true`). `--strict`, `--quiet`, and `--format`
  only change how results are shown, so they share one cache.
- Entries for files not linted in a run are kept; entries for files that no
  longer exist are dropped.
- `--fix` runs and stdin (`-`) never read or write the cache.
- A missing, corrupt, or outdated cache file is ignored and rewritten. If the
  cache cannot be written, text output warns on stderr and the run's result is
  unaffected.

## Watch Mode

`--watch` lints once, then keeps running and re-lints a file each time it is
saved, for a quick loop while you write diagrams. Ctrl+C exits (with `0`).

```bash
npx mermaid-lint --watch
npx mermaid-lint --watch "docs/**/*.md" --strict
```

- Only the file that changed is linted again; every other file's last result
  is reused. After each change the whole set's findings are printed again, so
  the output always shows the current state: an error you fixed is gone from
  the next report. On a terminal the screen is cleared before each report.
- Each report ends with a timestamped summary on stderr, naming the file that
  changed (`[10:28:11] checked 2 diagrams in 2 files after a change to a.md —
  1 failure`).
- The files to watch come from the same discovery as a normal run (paths,
  globs, `--all`, `--changed`, `--since`, config `files` and `ignore`), done
  once at start; so is reading the config. A file created later, or a config
  change, needs a restart. A watched file that is deleted drops out of the
  report and comes back if it is recreated.
- A file is watched through its directory, so editors that save by writing a
  new copy and renaming it over the original are followed.
- Output is always text: `--format json` and `--format sarif` are refused, and
  a config `format` is ignored. `--fix`, `--cache`, and stdin (`-`) are refused
  too. `--quiet`, `--strict`, and `--no-semantic` work as in a normal run.

## Non-JavaScript Projects

Only Node.js 20 or newer is required. See
[ci-and-precommit.md](ci-and-precommit.md) for Python, Go, Rust, pre-commit,
husky, lint-staged, and CI recipes.
