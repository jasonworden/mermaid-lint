# CLI

`mermaid-lint` runs through `npx`, so projects can validate Mermaid diagrams
without adding a dependency:

```bash
npx mermaid-lint
```

By default, the CLI validates git-tracked `.md`, `.mdx`, `.markdown`, and `.mmd`
files. It exits with `0` when all diagrams are valid, `1` when validation fails
(or warnings are promoted by `--strict`), and `2` for usage or IO errors.

## Common Commands

```bash
npx mermaid-lint                        # validate git-tracked supported files
npx mermaid-lint --all                  # scan every supported file on disk
npx mermaid-lint "docs/**/*.md"         # lint a quoted glob pattern
npx mermaid-lint --include "docs/**/*.md" --exclude "docs/archive/**"
npx mermaid-lint --ext crv              # also discover *.crv files
npx mermaid-lint docs/page.crv          # explicitly named files always lint
npx mermaid-lint -                      # read Markdown from stdin
npx mermaid-lint --no-gitignore         # include gitignored files
npx mermaid-lint --changed              # only files with uncommitted changes
npx mermaid-lint --since origin/main    # only files changed on this branch
npx mermaid-lint --quiet                # print failures only
npx mermaid-lint --format json          # machine-readable output
npx mermaid-lint --format sarif         # SARIF 2.1.0 for code scanning
npx mermaid-lint --strict               # treat semantic warnings as errors
npx mermaid-lint --no-semantic          # skip semantic checks
npx mermaid-lint --fix                  # autofix mechanical issues
npx mermaid-lint --fix "docs/**/*.md"   # autofix only matching files
npx mermaid-lint --cache                # skip files unchanged since the last --cache run
npx mermaid-lint explain no-self-loop   # print a rule's default severity, scope, and rationale
```

## Discovery

When no paths are passed, discovery uses `git ls-files` for:

- `.md`
- `.mdx`
- `.markdown`
- `.mmd`

Use `--all` to scan the filesystem instead, `--ext <ext>` to add supported
extensions, or explicit file paths to lint a file regardless of extension.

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

JSON output is documented in [json-output.md](json-output.md).

`--format sarif` (or `format: 'sarif'` in the config) writes a
[SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html)
log to stdout instead, for GitHub code scanning and other SARIF consumers. It
is built from the same findings as the JSON report and exits with the same
codes; see [sarif-output.md](sarif-output.md) for its
shape and [ci-and-precommit.md](ci-and-precommit.md#github-code-scanning-sarif)
for an upload workflow.

## Autofix

`--fix` applies only mechanical, meaning-preserving corrections:

- Normalize flowchart arrows such as `->` to `-->`.
- Insert missing sequence-message colons.
- Close unclosed Markdown code fences when the CLI owns the file rewrite.

Semantic findings are reported but never auto-changed.

## Caching

`--cache` skips files whose contents have not changed since the last `--cache`
run and replays their stored results, so repeated local runs only re-lint what
you edited. Output and exit codes are identical to an uncached run.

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
  changes: the mermaid-lint version, the installed mermaid and merman versions,
  the Node.js version, or the resolved rules and `fences` (from config,
  `--no-semantic`, or `semantic: false`). `--strict`, `--quiet`, and `--format`
  only change how results are shown, so they share one cache.
- Entries for files not linted in a run are kept; entries for files that no
  longer exist are dropped.
- `--fix` runs and stdin (`-`) never read or write the cache.
- A missing, corrupt, or outdated cache file is ignored and rewritten. If the
  cache cannot be written, text output warns on stderr and the run's result is
  unaffected.

## Non-JavaScript Projects

Only Node.js 20 or newer is required. See
[ci-and-precommit.md](ci-and-precommit.md) for Python, Go, Rust, pre-commit,
husky, lint-staged, and CI recipes.
