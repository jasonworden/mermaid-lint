# Contributing

Thanks for helping improve mermaid-lint. This project follows the
[Code of Conduct](CODE_OF_CONDUCT.md).

Bug fixes, new semantic rules, better error messages, docs fixes and keeping
mermaid current are all welcome. For a new package, a new
integration or a change to a public API, open an issue first.
[AGENTS.md](AGENTS.md) describes the layout, the packages and the conventions;
read it (and the closest `AGENTS.md` to the code you're changing) before a
non-trivial change.

## Set up

You need Node 26 (the latest LTS, in `.nvmrc`; the packages support
`>=22.12.0`) and pnpm 10, at the version pinned in `packageManager`. Node 25
and later no longer bundle Corepack: run `npm install --global corepack@latest`
and then `corepack enable`, or install pnpm 10 any other way.

The spelling and workflow checks use [typos](https://github.com/crate-ci/typos),
[actionlint](https://github.com/rhysd/actionlint) and
[zizmor](https://docs.zizmor.sh), which are not on npm; `brew bundle` installs
them from the [Brewfile](Brewfile).

```sh
pnpm install
brew bundle
pnpm -r build
```

`pnpm install` also sets up a Husky pre-commit hook that runs lint-staged:
Biome fixes the staged JS, TS and JSON, and this checkout's built CLI runs
`fmt` and then lints the staged Markdown, `.mmd` and `.mermaid` files. Don't skip it with
`--no-verify`; fix what it reports.

## Make a change

1. Fork the repository and create a branch from `main`.
2. Make the change, with tests for new or changed behavior.
3. Run the checks below. They are the ones CI runs.
4. Open a pull request with a [Conventional Commits](#pull-request-titles)
   title and fill in the template.

Don't bump package versions unless you're preparing a release: see
"Versioning" in [AGENTS.md](AGENTS.md#conventions). A release bump is one
command, `pnpm bump <patch|minor|major|x.y.z>` (`--dry-run` to preview), which
rewrites every version and pin the tests check.

### Why the rules live in core

The semantic rules ship inside `@mermaid-lint/core`, not as a package of their
own. Core's fixer, validator and suppression code import rule code, and the
rules import core's helpers, so a split would need a third package or a cycle.
Each rule also covers a gap in the mermaid version core pins, so a rules
package could only be released in lockstep with it. An integration gets what
it needs from core's exports: `ALL_RULE_IDS`, `explainRule`, `resolveRules`.

Rules written by users are a separate question, and not supported today. They
would need a public rule API (a rule now reads the diagram's raw text lines,
which is not a contract to freeze), ids that can't collide with the built-in
ones, and an opt-in wherever the MCP server and the Prettier plugin decline to
run a project's JavaScript. If you have a use for them, open an issue.

## Checks

Run all of these before pushing. Each one is a step in CI, named as below.

| Check | Local command | CI job → step |
|---|---|---|
| Lint and format ([Biome](https://biomejs.dev)) | `pnpm lint` (fix with `./node_modules/.bin/biome check --write .`) | `quality` → Lint and format (Biome) |
| Spelling ([typos](https://github.com/crate-ci/typos)) | `pnpm lint:spelling` | `quality` → Spelling (typos) |
| Unused files, dependencies and exports ([knip](https://knip.dev)) | `pnpm lint:unused` | `quality` → Unused files, dependencies and exports (knip) |
| Docs site browser support ([ESLint](https://eslint.org), [Baseline](https://web.dev/baseline) 2025) | `pnpm docs-site:lint:baseline` | `quality` → Docs site browser support (ESLint, Baseline 2025) |
| Workflows ([actionlint](https://github.com/rhysd/actionlint), [zizmor](https://docs.zizmor.sh)) | `pnpm lint:workflows` | `quality` → Workflows (actionlint, zizmor) |
| Build and typecheck | `pnpm -r build` | `quality` → Build; also every test job |
| The repo's own diagrams | `pnpm lint:mermaid` (needs the build) | `quality` → Lint and fmt-check the repo's own diagrams |
| Docs site | `pnpm docs-site:build` (needs the build), then `pnpm docs-site:check` (types, in `.astro` and `.ts` files) and `pnpm vitest run docs-site/test/built-site.test.ts` | `quality` → Docs site build + Cloudflare Pages safety check |
| Docs MCP server | `pnpm docs-mcp:build` (needs the docs site build), `pnpm exec tsc --noEmit -p docs-mcp` and `pnpm vitest run docs-mcp`; try it with `pnpm dlx wrangler@4.99.0 dev --config docs-mcp/wrangler.jsonc` | `quality` → Docs MCP server |
| Playground (browser) | `pnpm docs-site:e2e` (needs the docs site build; once, `pnpm --filter mermaid-lint-docs-site exec playwright install chromium`) | `quality` → Playground end-to-end tests (Playwright) |
| Tests (vitest: core, cli, adapters) | `pnpm test` | `test (node-22)`, `test (node-24)`, `test (node-26)`, `test (windows, 1/2)` and `(2/2)` |
| Tests (jest adapter) | `pnpm --filter @mermaid-lint/jest test` | the same jobs |
| VS Code extension host | `pnpm --filter mermaid-lint-vscode test:e2e` (needs a display) | `e2e (vscode-stable)`, `e2e (vscode-min)` |
| Pull request title | — | `pr-title` → `conventional commits` |
| A breaking change's description | — | `pr-title` → `breaking changes` |

`pnpm test` and the jest suite run the built `dist`, so build first.

### How CI is laid out

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull
request and on `main`:

- **`changes`** runs first and decides which of the jobs below a pull request
  needs, from the files it changes
  ([`scripts/ci-scope.mjs`](scripts/ci-scope.mjs)). A docs-only change keeps
  `quality` and one test leg; a change in one package skips the jobs that
  never load that package. A change to contributor guides alone (this file,
  `AGENTS.md`) runs a short `quality` and no test leg, on `main` too. Anything
  the script doesn't recognize, and every other push to `main`, runs
  everything.
- **`quality`** runs once, on the Node in `.nvmrc`, everything that doesn't
  depend on the Node version: Biome, typos, knip, the docs site's Baseline
  check, actionlint and zizmor, the build, `lint:mermaid` and the docs site
  build. Each check is its own step and runs even when an earlier one failed,
  so one run reports every failure by name. A check that needs the build is skipped when the build fails.
- **`test (node-22)`, `test (node-24)`, `test (node-26)`** only install, build
  and run the vitest and jest suites. They prove the packages run on every
  Node in `engines.node`; a check that doesn't depend on the Node version
  belongs in `quality`, not here.
- **`test (windows, 1/2)` and `(2/2)`** run the same suites on Windows, on the
  Node in `.nvmrc`, split in two by `vitest.sequencer.ts`.
- **`e2e (vscode-stable)` and `e2e (vscode-min)`** run the extension in a real
  VS Code extension host.
- **`test`** is the aggregate gate: it passes only when `quality`, every Node
  leg and both Windows shards pass (or were left out by `changes`). It is the single check the branch ruleset
  requires, so a matrix change never needs a ruleset change. Keep its name.

Every job installs through [`.github/actions/setup`](.github/actions/setup/action.yml):
pnpm from `packageManager`, Node from `.nvmrc` (the matrix passes its own
version), and `pnpm install --frozen-lockfile`, so CI fails when
`package.json` and `pnpm-lock.yaml` disagree instead of resolving afresh. If
you change a dependency, commit the updated lockfile.

The other workflows: `docs.yml` builds and deploys the docs site (CI's
`deploy docs` job calls it on a push to `main` once every other job it needs has
passed), `release.yml` and `publish-vscode.yml` publish (see
[packages/vscode/PUBLISHING.md](packages/vscode/PUBLISHING.md)), and
`pr-title.yml` checks pull request titles, and that a breaking change is
described.

### Adding an ignore

Fix the finding when you can. When it's a false positive:

- **typos**: add the word under `[default.extend-words]` in
  [`_typos.toml`](_typos.toml) (`word = "word"` accepts it), or exclude a
  path under `[files] extend-exclude`. Deliberately broken test fixtures are
  already excluded. Say why in a comment.
- **knip**: configure the workspace in [`knip.json`](knip.json), using
  `entry` for files loaded dynamically, `ignoreDependencies` for a dependency
  that is used without an import (and add the reason to the list of knip ignores in
  [AGENTS.md](AGENTS.md#build-test-lint)), or `ignoreIssues` for one file. A
  package's public exports are its API: knip follows each package's
  `exports` and `bin`, so they aren't reported.
- **zizmor**: add the rule and file to [`.github/zizmor.yml`](.github/zizmor.yml)
  with a comment saying why, or put `# zizmor: ignore[<audit>]` on the
  flagged line with a comment above it.
- **actionlint** has no ignore file; fix the workflow.

### Pinned actions and tools

Every `uses:` in the workflows and the setup action is pinned to a full commit
SHA, with the version in a `# vX.Y.Z` comment. Dependabot
([`.github/dependabot.yml`](.github/dependabot.yml)) opens weekly pull requests
that move the SHA and the comment together, for GitHub Actions and for npm
dependencies, and waits 7 days after a release before proposing it, so a bad or
compromised release is usually pulled first. Pin a new action the same way:

```sh
gh api repos/<owner>/<repo>/git/ref/tags/<tag> -q '.object.sha'
# an annotated tag gives a tag object: peel it with
gh api repos/<owner>/<repo>/git/tags/<tag-object-sha> -q '.object.sha'
```

typos, zizmor and actionlint are not on npm, so Dependabot doesn't see them:
bump their versions in the `quality` job of `ci.yml` by hand (actionlint with
its SHA-256). Homebrew installs the latest release locally, so if one of
these checks passes locally and fails in CI (or the reverse), compare the two
versions.

## Pull request titles

Pull requests are squash-merged (the only merge method enabled), and the squash
commit always takes the pull request title, so the title becomes the commit
message on `main`. It must use a
[Conventional Commits](https://www.conventionalcommits.org/) type, with an
optional scope: `feat: ...`, `fix(cli): ...`, `docs: ...`, `chore(ci): ...`,
`refactor: ...`, `test: ...`. The `pr-title` workflow checks it on every edit
and push.

A change that breaks something for a user gets `!` before the colon
(`feat(cli)!: ...`) and a `## Breaking changes` section in the description,
saying what breaks and what to do instead. The same workflow fails a `!` title
without that text, and the release copies it, as written, to the top of the
GitHub Release notes.

A break is something a user has to change: a rule, option, export, flag or
output field removed or renamed, a default changed, a higher Node or peer
floor. A run that passed and now reports something by design is not one: a new
rule on by default, a mermaid bump, a false accept closed, `fmt --check`
covering another diagram type. That needs no `!`. Describe it under
`## Upgrade notes` when a reader would want to know before upgrading; the
release copies that section too, below the breaking changes, and no check asks
for it.

## Reporting problems

- Bugs and feature ideas: open an issue with the version, the Mermaid that
  misbehaves and what you expected.
- Security issues: follow [SECURITY.md](SECURITY.md). Do not open a public
  issue.
