# CI & pre-commit

mermaid-lint only requires [Node.js ≥22.12](node-support.md) — it works in any
project regardless of language. This page collects recipes for running it in CI
and as a pre-commit hook.

## Non-JavaScript projects (Python / Go / Rust / …)

mermaid-lint runs via `npx` without adding it to your project's dependencies:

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

The JSON schema is documented in [docs/json-output.md](json-output.md).

## Pre-commit hook (any language)

Using [`pre-commit`](https://pre-commit.com) 4.7.0 or later, point at this
repository and pin a release tag:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/jasonworden/mermaid-lint
    rev: v0.56.0
    hooks:
      - id: mermaid-lint
```

`pre-commit autoupdate` moves `rev:` to the latest release. Each tag's hook
runs the `@mermaid-lint/cli` version released with it.

| Hook id | Runs | Fails on |
|---|---|---|
| `mermaid-lint` | `mermaid-lint` | parse errors and error-severity rules |
| `mermaid-lint-strict` | `mermaid-lint --strict` | the above, plus warnings |

Both hooks check `.md`, `.mdx`, `.markdown`, and `.mmd` files. Extra CLI flags
go in `args:` (for example `args: [--no-semantic]`).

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
        additional_dependencies: ['@mermaid-lint/cli@0.56.0']
        files: \.(md|mdx|markdown|mmd)$
```

## Pre-commit hook (Node.js / JavaScript projects)

Use [husky](https://typicode.github.io/husky/) +
[lint-staged](https://github.com/lint-staged/lint-staged) to run mermaid-lint on
only the staged Markdown files before every commit.

```bash
npm install --save-dev husky lint-staged
npx husky init
```

Add to `package.json`:

```json
{
  "lint-staged": {
    "*.{md,mmd,mdx}": "mermaid-lint"
  }
}
```

Set `.husky/pre-commit` to:

```sh
npx lint-staged
```

lint-staged passes staged file paths as positional arguments — mermaid-lint
validates each file directly.

## GitHub Actions

```yaml
- uses: jasonworden/mermaid-lint-action@v1
  with:
    files: 'docs/**/*.md **/*.mmd'
    strict: true
```

See [mermaid-lint-action](https://github.com/jasonworden/mermaid-lint-action)
for full options and inline PR annotation support.
