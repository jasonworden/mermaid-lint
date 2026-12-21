# Node.js version support

If you install or import any `@mermaid-lint/*` package (or run the
`mermaid-lint` CLI), this page tells you which Node.js versions are supported and
what that guarantee is backed by.

## Supported versions

Every published package declares a runtime floor of **Node.js ≥22.12** via
`engines.node` (`">=22.12.0"`). Within that range:

| Node line | Status |
|---|---|
| 20 and older | **Not supported** — below the floor; install will warn or fail |
| 22.0 – 22.11 | **Not supported** — below the floor; install will warn or fail |
| 22.12 and newer 22.x | Supported — minimum version |
| 24 | Supported |
| 26 | Supported — **recommended** (current LTS) |

The bundled mermaid 13 itself asks only for Node 20 or later. The floor is
higher because Node 20 is past its end of life, and 22.12 is the oldest line
CI proves: nothing below it is tested.

**The ESLint plugin needs a little more, from ESLint itself.**
`@mermaid-lint/eslint-plugin` declares the same `>=22.12.0`, and its own code
runs there, but it needs ESLint 10, which declares Node.js `^20.19.0 ||
^22.13.0 || >=24`. On the 22 line, that means **22.13 or newer** for the
plugin; your package manager reports ESLint's floor when you install it. The
plugin's floor is not raised separately, since ESLint, a peer dependency, is
what sets it.

"Supported" means the packages are **actively tested** on that Node version (see
[How this is verified](#how-this-is-verified) below), so you can rely on them
working there. If you're choosing a Node version for a new project, use the
current LTS (Node 26).

## What `engines.node` does on install

The `engines.node` field is a declaration your package manager reads at install
time:

- **npm** prints a warning if your Node is below the floor, but installs anyway
  (unless you set `engine-strict=true` in your `.npmrc`).
- **pnpm** and **Yarn** fail the install by default on a version mismatch.

So on Node 20, or on a Node 22 older than 22.12, you'll see a warning (npm) or a
hard error (pnpm/Yarn). On Node 22.12 or newer, install proceeds normally.

## How this is verified

A declaration alone wouldn't prove the code actually runs on the whole range —
so CI runs the **full test suite on every supported Node version**. The
[`test` job in `.github/workflows/ci.yml`](../.github/workflows/ci.yml) is a
matrix across Node **22, 24, and 26**; a change that relies on an API newer
than the Node 22 floor fails the lower legs instead of shipping. That's the
backing behind the "supported" column above. A pull request that changes
only documentation runs one leg, the current LTS, since no Node line reads
prose differently; every commit on `main` runs them all. The `22` leg runs the newest 22.x
release, so it exercises the supported end of that line, not 22.12 itself.

The matrix runs on Linux. A separate job runs the same suite on **Windows**
with the current LTS (Node 26), which covers what the operating system changes
rather than what the Node version does: backslash path separators, and shells
that hand glob patterns to the CLI unexpanded.

Each Node version runs the whole suite as one check. The Windows job, which
is the slowest, splits the test files across two runners (vitest's `--shard`)
and so appears as two checks; together they run the whole suite. Linux isn't
sharded because Windows sets CI's wall clock either way, and each extra job
repeats its setup and counts against the account's limit on concurrent jobs,
which a stack of PRs fills at once.

## When the supported range changes

The minimum Node version is part of the packages' public contract, so **raising
the floor is a breaking change** and ships as a corresponding version bump —
watch [release-history.md](release-history.md) for those. Newer Node lines are
added to the test matrix as they're released; the recommended pin tracks the
current LTS.

Maintainers: the CI split (why single-version jobs pin the LTS, how to move the
range) is documented in [AGENTS.md](../AGENTS.md).
