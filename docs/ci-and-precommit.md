# CI & pre-commit

mermaid-lint only requires [Node.js ≥22.12](node-support.md) — it works in any
project regardless of language. This page collects recipes for running it in CI
and as a pre-commit hook.

## One command: `mermaid-lint check`

`mermaid-lint check` lints every diagram, then checks its layout as
[`fmt --check`](cli.md#formatting) does, over one set of files in one run. It
is the command to put in CI and pre-commit: wiring up `mermaid-lint` alone is
easy to do and leaves formatting unchecked.

```bash
npm install --save-dev mermaid-lint   # once: your lockfile pins the version
npx mermaid-lint check
```

It exits `0` when every diagram is valid and formatted, `1` when lint fails or
a file would be reformatted, and `2` for a usage error, an unreadable file, or
no files found. Both checks always run, so one run reports everything. It
writes nothing; when it fails, `mermaid-lint fix` applies the mechanical
fixes and the layout in one run, and reports what is left to fix by hand. It takes lint's file
selection (`--since`, `--changed`, paths, globs), `--strict`, `--quiet` and
`--no-semantic`. Add `--diff` to print the layout change `fmt` would make,
rather than just `would reformat`, so the CI log shows what to change.
In a CI log it prints findings and a one-line summary, with no line per
file, so it needs no `--quiet` (which would hide warnings too).
`--format json` and `--format sarif` report the layout check too (see
[GitHub code scanning](#github-code-scanning-sarif) below). See
[cli.md](cli.md#check).

## Have an agent set it up

[skills/add-mermaid-lint](https://github.com/jasonworden/mermaid-lint/tree/main/skills/add-mermaid-lint) is an agent
skill that adds mermaid-lint to one repository: it fixes the diagrams that
fail today, picks between a dev dependency and the
[action](#github-actions), and puts the check in the CI job that fits. Copy
the folder into your agent's skills directory (for Claude Code,
`.claude/skills/`), then ask the agent to add mermaid-lint to the repo.

## Non-JavaScript projects (Python / Go / Rust / …)

With no `package.json` to install it in, run mermaid-lint through `npx`, which
downloads it:

```bash
# Validate all Markdown in a docs/ folder
npx mermaid-lint "docs/**/*.md"

# Scan everything recursively (no git required)
npx mermaid-lint --all

# Machine-readable output for CI scripts (see docs/json-output.md)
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

That runs the latest release each time. In CI, name a version to keep runs
the same (`npx mermaid-lint@<version> check`), or use the
[action](#github-actions).

The JSON schema is documented in [docs/json-output.md](json-output.md).

## Pre-commit hook (any language)

Using [`pre-commit`](https://pre-commit.com) 4.7.0 or later, point at this
repository and pin a release tag:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/jasonworden/mermaid-lint
    rev: v0.87.0
    hooks:
      - id: mermaid-lint-check
```

`pre-commit autoupdate` moves `rev:` to the latest release. Each tag's hook
runs the `@mermaid-lint/cli` version released with it.

| Hook id | Runs | Fails on |
|---|---|---|
| `mermaid-lint-check` | `mermaid-lint check` | everything `mermaid-lint` fails on, plus diagrams that [`fmt`](cli.md#formatting) would change; writes nothing. The one hook most repos need |
| `mermaid-lint` | `mermaid-lint` | parse errors and error-severity rules |
| `mermaid-lint-strict` | `mermaid-lint --strict` | the above, plus warnings |
| `mermaid-lint-fmt` | `mermaid-lint fmt --check` | diagrams that [`fmt`](cli.md#formatting) would change; lists the files and writes nothing |
| `mermaid-lint-fmt-write` | `mermaid-lint fmt` | rewrites the files that need it; pre-commit then fails the commit because files changed, so you review and stage them |

Every hook checks `.md`, `.mdx`, `.markdown`, `.mdoc`, `.markdoc`, `.mmd` and
`.mermaid` files.
Extra CLI flags go in `args:` (for example `args: [--no-semantic]`, or `args: [--indent, '2']`
on a `fmt` hook, though the config file's `fmt.indent` is the better place for
the width, so every formatter run agrees). Add `args: [--diff]` to the
`mermaid-lint-fmt` hook to print what `fmt` would change, as a unified diff,
rather than only the file names, so a failed commit shows the fix without a
local `fmt` run.

`mermaid-lint-check` needs a `rev:` of `v0.68.0` or later, and the `fmt` hooks
`v0.64.0` or later. To enforce only one of lint and format, or to rewrite
files rather than fail, use the separate hooks instead of `mermaid-lint-check`.
Use one `fmt` hook, not both:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/jasonworden/mermaid-lint
    rev: v0.87.0
    hooks:
      - id: mermaid-lint
      - id: mermaid-lint-fmt # or mermaid-lint-fmt-write, to rewrite instead
```

pre-commit releases before 4.7.0 can't install the hook: they run a plain
`npm install` in the root of this repository, which is a pnpm workspace. On an
older pre-commit, use a local hook instead, and pin the version yourself:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: local
    hooks:
      - id: mermaid-lint
        name: Validate Mermaid diagrams
        language: node
        entry: mermaid-lint
        additional_dependencies: ['@mermaid-lint/cli@0.87.0']
        files: \.(md|mdx|markdown|mdoc|markdoc|mmd|mermaid)$
```

## Pre-commit hook (Node.js / JavaScript projects)

Use [husky](https://typicode.github.io/husky/) +
[lint-staged](https://github.com/lint-staged/lint-staged) to run mermaid-lint on
only the staged Markdown files before every commit.

```bash
npm install --save-dev mermaid-lint husky lint-staged
npx husky init
```

Add to `package.json`:

```json
{
  "lint-staged": {
    "*.{md,mdx,mmd,mermaid}": "mermaid-lint"
  }
}
```

Set `.husky/pre-commit` to:

```sh
npx lint-staged
```

lint-staged passes staged file paths as positional arguments — mermaid-lint
validates each file directly.

## Lint only changed files in PR CI

On a pull request, `--since` limits the run to the files the branch changed —
compared against the merge base, so commits that landed on `main` meanwhile are
not included:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0 # --since needs the history back to the merge base
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npm ci
- run: npx mermaid-lint --since origin/main
```

`fetch-depth: 0` matters: the default shallow checkout has no merge base with
`origin/main`, and mermaid-lint exits `2` with an error rather than silently
linting everything. If no supported file changed, the run passes with `no
changed files to lint`.

For a pre-commit hook or editor task, `npx mermaid-lint --changed` lints just the
uncommitted (staged, unstaged and untracked) files. See [cli.md](cli.md#changed-files-only)
for the full rules.

## GitHub Actions

The simplest job runs `check`, which fails on lint errors and unformatted
diagrams alike:

```yaml
name: mermaid
on: [push, pull_request]

permissions:
  contents: read

jobs:
  mermaid:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx mermaid-lint check
```

`npm ci` installs the mermaid-lint your lockfile pins, so a new release never
changes a run on its own. Leave it out in a repository with no `package.json`,
and name the version instead (see
[Non-JavaScript projects](#non-javascript-projects-python--go--rust--)).

For inline PR annotations, use the action:

```yaml
- uses: jasonworden/mermaid-lint-action@v1
  with:
    files: 'docs/**/*.md **/*.mmd'
    strict: true
```

See [mermaid-lint-action](https://github.com/jasonworden/mermaid-lint-action)
([GitHub Marketplace](https://github.com/marketplace/actions/mermaid-lint)) for full options and inline PR annotation support.

### Status badge

GitHub gives every workflow file a badge showing its latest result on your
default branch. A badge covers a whole workflow file, never one job or step,
so to show mermaid-lint's result on its own, give it a workflow of its own:
either the `mermaid` workflow above, or one that runs the action. If the check
is a step in a larger CI workflow, that workflow's badge includes it, but no
badge shows it alone.

With the workflow saved as `.github/workflows/mermaid.yml`, add either badge
to your README, with `OWNER/REPO` replaced. GitHub's own:

```markdown
[![mermaid-lint](https://github.com/OWNER/REPO/actions/workflows/mermaid.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/mermaid.yml)
```

Or the same result through [shields.io](https://shields.io), labelled
`mermaid-lint` with the mermaid-lint mark on a dark label. shields.io takes a
custom logo only inline, which is why the URL is long:

```markdown
[![mermaid-lint](https://img.shields.io/github/actions/workflow/status/OWNER/REPO/mermaid.yml?branch=main&label=mermaid-lint&labelColor=24292f&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI%2BPGRlZnM%2BPHBhdGggaWQ9ImhlYWQiIGQ9Ik0yNiAzNFYyM0MyNiAxMyA0MCA3IDYyIDRDNTQgMTAgNDYgMTggNDYgMjdWMzRaIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8%2BPGcgaWQ9ImJydXNoIj48dXNlIGhyZWY9IiNoZWFkIiBmaWxsPSIjZTIzZDc4IiBzdHJva2U9IiNlMjNkNzgiIHN0cm9rZS13aWR0aD0iMiIvPjxwYXRoIGQ9Ik0zMi41IDMwVjI1QzMyLjUgMTkgMzggMTQgNDUgMTFNMzkuNSAzMFYyN0MzOS41IDIzIDQyIDE5IDQ1LjUgMTciIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2E4MWY1NSIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48L2c%2BPG1hc2sgaWQ9ImdhcCI%2BPHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiBmaWxsPSIjZmZmIi8%2BPHVzZSBocmVmPSIjaGVhZCIgZmlsbD0iIzAwMCIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjYuNSIvPjwvbWFzaz48L2RlZnM%2BPHBhdGggZD0iTTMyIDUxVjU5IiBzdHJva2U9IiMwZTlmOGUiIHN0cm9rZS13aWR0aD0iOSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8%2BPHBhdGggZD0iTTE4IDM4SDQ2VjQwQTkgOSAwIDAgMSAzNyA0OUgyN0E5IDkgMCAwIDEgMTggNDBaIiBmaWxsPSIjZjA4YzAwIiBzdHJva2U9IiNmMDhjMDAiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxnIG1hc2s9InVybCgjZ2FwKSI%2BPHVzZSBocmVmPSIjYnJ1c2giIHRyYW5zZm9ybT0ibWF0cml4KC0xIDAgMCAxIDY0IDApIi8%2BPC9nPjx1c2UgaHJlZj0iI2JydXNoIi8%2BPC9zdmc%2B)](https://github.com/OWNER/REPO/actions/workflows/mermaid.yml)
```

Both show runs on the default branch only, so a failing pull request does not
turn the badge red. A `paths:` filter on the workflow (Markdown, `.mmd`
files and the config file) keeps it from running on changes that hold no
diagrams; the badge then shows the last run, which is still current. Don't
filter a workflow that is a required check, though: a required check that
never runs leaves the pull request unable to merge.

### Check diagram formatting

`mermaid-lint check` above already covers this. To check formatting on its
own, or to print the changes as a diff, run `fmt --check`. It writes nothing; it lists the files whose diagrams
[`fmt`](cli.md#formatting) would change and exits `1`, so the job fails until
someone runs `npx mermaid-lint fmt` and commits the result:

```yaml
name: mermaid-fmt
on: [push, pull_request]

permissions:
  contents: read

jobs:
  mermaid-fmt:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx mermaid-lint fmt --check --diff
```

`--diff` prints a unified diff of each file that would change in place of its
name, so the job log shows what to fix; drop it to list only the files.

It takes the same file selection as the lint run (paths, globs, `--since`), and
reads the indentation width from the config file's `fmt.indent`, so set it
there rather than as `--indent` in the workflow.

### GitHub code scanning (SARIF)

`--format sarif` writes findings as SARIF 2.1.0, which
[`github/codeql-action/upload-sarif`](https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/uploading-a-sarif-file-to-github)
turns into code-scanning alerts in the Security tab and annotations on pull
requests. Run it from the repository root so the file paths in the report
match the checkout, and let the upload step run even when mermaid-lint exits
`1`:

```yaml
name: mermaid-lint
on: [push, pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  mermaid-lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx mermaid-lint check --format sarif > mermaid-lint.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: ${{ !cancelled() }}
        with:
          sarif_file: mermaid-lint.sarif
          category: mermaid-lint
```

`check --format sarif` reports the lint findings and, as `mermaid-format`
alerts, the files `fmt` would reformat. To leave formatting out of code
scanning, run `npx mermaid-lint --format sarif` instead. The SARIF shape is
described in [sarif-output.md](sarif-output.md).
Any other CI that can upload a file to a SARIF consumer (GitLab, Azure DevOps,
SonarQube, …) can use the same command.
