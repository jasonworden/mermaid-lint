# @mermaid-lint/cli

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

Validate Mermaid diagrams embedded in Markdown files. Uses the official `mermaid.parse()` API — catches real syntax errors, not just missing diagram-type keywords.

**[Full docs and examples →](https://mermaidlint.com)**

## Install

```bash
npm install --save-dev mermaid-lint
npx mermaid-lint
```

[`mermaid-lint`](https://www.npmjs.com/package/mermaid-lint) is this package
under a shorter name: it runs this CLI at the same version, and the two are
released together. Installing `@mermaid-lint/cli` gives you the same command.

## Usage

```bash
mermaid-lint                        # validate git-tracked *.md / *.mdx / *.markdown / *.mdoc / *.markdoc / *.mmd / *.mermaid
mermaid-lint --all                  # scan every supported file on disk
mermaid-lint "docs/**/*.md"         # glob pattern (quoted to prevent shell expansion)
mermaid-lint --ext crv              # also discover *.crv files (Carve, etc.)
mermaid-lint docs/page.crv          # explicitly-named files lint regardless of extension
mermaid-lint --changed              # only files with uncommitted changes
mermaid-lint --since origin/main    # only files changed on this branch (merge base → working tree)
mermaid-lint --quiet                # failures and the summary only: no warnings
mermaid-lint --format json          # machine-readable JSON output
mermaid-lint --format sarif         # SARIF 2.1.0 for GitHub code scanning
mermaid-lint --strict               # treat semantic warnings as errors (exit 1)
mermaid-lint --no-semantic          # skip semantic checks (syntax errors only)
mermaid-lint --render               # also render each diagram (mermaid 13): render-only errors and warnings
mermaid-lint --fix                  # autofix mechanical issues in place
mermaid-lint --cache                # skip files unchanged since the last --cache run
mermaid-lint --watch                # re-lint each file when you save it (Ctrl+C to exit)
mermaid-lint explain no-self-loop   # print a rule's default severity, scope, and rationale
mermaid-lint doctor                 # report on the repo's diagrams: types, findings, suppressions
mermaid-lint fmt                    # lay out diagrams: indentation, blank lines
mermaid-lint fmt --check            # exit 1 if any diagram needs formatting
mermaid-lint fmt --diff             # as --check, and print what would change as a diff
mermaid-lint check                  # lint, then fmt --check, in one run: the one for CI and pre-commit
mermaid-lint fix                    # --fix, then fmt, written in place: the fix for what check reports
```

**Exit codes:** `0` = all valid · `1` = validation failures (or warnings with `--strict`) · `2` = usage/IO error

A run in CI or a pipe prints findings and a one-line summary. The per-file
`scanning <file>` lines are shown only when stderr is a terminal, so a script
such as `"lint:mermaid": "mermaid-lint"` needs no `--quiet` to keep a log
short; `--quiet` also hides warnings.

`--cache` stores results in `.mermaidlintcache` (override with `--cache-location <path>`) — add it to your `.gitignore`. See [docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#caching) for what invalidates it.

`--render` (or `"render": true` in the config) also renders each diagram
mermaid accepts, as a renderer would: a defect only a render finds (a gantt
task with no start) becomes an error, and mermaid's warnings with no position
are reported at the diagram's first line. It is off by default, costs about
0.1 ms a diagram. See
[Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#render-check).

`mermaid-lint doctor` is a read-only report on your diagrams (counts by type,
largest diagram, findings by rule, suppressions). It has `text`, `json`,
`mermaid`, `badge`, and `markdown` formats, exits `0` whenever it produces a
report, and always reports on every discovered file (no `--changed`, `--since`,
or `--cache`). See [docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#doctor).

`mermaid-lint fmt` indents flowchart, sequence, and state diagram blocks by
nesting, trims trailing whitespace, and collapses blank lines. Only whitespace
changes, so diagrams render as before; frontmatter, multi-line text, and other
diagram types are left alone. `--check` writes nothing and exits `1` if any
file would change (`--diff` also prints the change as a unified diff); `--indent <n|tab>` sets the width, overriding the config
file's `fmt: { indent }` (default 4). Like the lint run, it ends with a
summary line on stderr (`formatted 3 of 14 diagrams in 2 files`). See
[docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting).

`mermaid-lint check` lints every diagram, then checks its layout as `fmt
--check` does, in one pass over one set of files, and always runs both. It
exits `0` when everything is valid and formatted, `1` on a lint failure or a
file that would be reformatted, and `2` for usage and IO errors or no files
found. It takes lint's file selection and `--strict`, `--quiet` and
`--no-semantic`, plus `--diff` (show the layout `fmt` would apply) and `-`
(check stdin) and `--cache` (shared with the lint run's), writes nothing, and with `--format json` or `--format sarif`
writes the lint run's report with the layout check added. Put it in CI and
pre-commit (the `mermaid-lint-check` hook) so formatting is not left out. See
[docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#check).

`mermaid-lint fix` clears what `check` fails on: it applies `--fix`'s
mechanical corrections, then `fmt`'s layout, writes the result, and reports
what is left (errors only a person can fix) at its lines in the written file.
A second run changes nothing. `--check` and `--diff` make it a dry run, and
`-` fixes stdin and writes the result to stdout. See
[docs/cli.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#mermaid-lint-fix).

## Configuration

Drop a `mermaid-lint.config.js` in your project root:

```js
export default {
  files: ['docs/**/*.md', '**/*.mmd'],
  ignore: ['dist/**'],
  extensions: ['crv'], // extra extensions for discovery, beyond .md/.mdx/.markdown/.mdoc/.markdoc/.mmd/.mermaid
  strict: false,
  semantic: true,
  format: 'text',
};
```

The full reference is in the [configuration reference](https://github.com/jasonworden/mermaid-lint/blob/main/docs/configuration.md).

## Types for the JSON report

The package exports the type of the `--format json` report, and nothing to
import at run time:

```ts
import type { JsonOutput } from '@mermaid-lint/cli';
```

See [docs/json-output.md](https://github.com/jasonworden/mermaid-lint/blob/main/docs/json-output.md#typescript-types).

## Pre-commit hook

```bash
npm install --save-dev mermaid-lint husky lint-staged
npx husky init
```

`package.json`:
```json
{
  "lint-staged": {
    "*.{md,mmd,mdx}": "mermaid-lint"
  }
}
```

`.husky/pre-commit`:
```sh
npx lint-staged
```
