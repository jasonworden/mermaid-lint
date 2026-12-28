# Package manager & toolchain

This repo is a **pnpm workspace**. The pnpm version is the single source of
truth in `package.json` → `packageManager`, and CI's `pnpm/action-setup` (in
`.github/actions/setup`) reads it (no version is hardcoded in the workflows), so
local and CI stay in lockstep. CI installs with `pnpm install --frozen-lockfile`,
so commit `pnpm-lock.yaml` with any dependency change.

## Pinned versions

| Tool | Version | Where it's pinned |
|---|---|---|
| **pnpm** | `10.34.3` | `packageManager` in `package.json` |
| **Node** | `>=22.12.0` (CI runs the `.nvmrc` LTS, `26`) | `engines.node`; `.nvmrc` (read by `.github/actions/setup`); the matrix in `.github/workflows/ci.yml` |
| **TypeScript** | `6.0.3` | `catalog` in `pnpm-workspace.yaml` |
| **Vitest** | `5.1.x` (`^5.1.2`) | `catalog` in `pnpm-workspace.yaml` |
| **Vite** | `8.4.x` (`^8.4.4`) | `catalog` in `pnpm-workspace.yaml` |
| **Biome** (lint + format) | `2.6.12` (`^2.6.11`) | root `devDependencies` |
| **husky** | `9.1.x` | root `devDependencies` (pre-commit → `lint-staged`) |
| **lint-staged** | `17.0.x` | runs `biome check --write` on staged JS/TS |
| **knip** | `6.x` | root `devDependencies` (`pnpm lint:unused`) |
| **typos**, **actionlint**, **zizmor** | pinned in CI | not on npm: `ci.yml`'s `quality` job pins them; `brew bundle` (Brewfile) installs them locally |

Consumer-side peer requirement worth knowing: `@mermaid-lint/markdownlint`
requires `markdownlint >= 0.37`, and when run via markdownlint-cli2,
**`markdownlint-cli2 >= 0.17`** — older cli2 versions bundle a markdownlint that
predates async custom rules and silently skip the rule.

## Run the repo's pinned binary, not an ambient one

A check that runs the wrong tool version can pass locally and fail in CI (or
vice versa). Prefer, in order:

- ✅ a package script — `pnpm lint`, `pnpm test`, `pnpm -r build`
- ✅ the local binary directly — `./node_modules/.bin/<tool>`
- ✅ `pnpm exec <tool>`
- ❌ avoid `npx <tool>` and `pnpm dlx <tool>` for gating checks — both can
  resolve to a different version than the repo pins

### Lint/format is Biome (not ESLint)

`pnpm lint` runs `biome check .`. When verifying a lint/format result that gates
a commit or PR, run the **repo's** Biome binary so output matches CI:

```sh
./node_modules/.bin/biome check .          # check (matches `pnpm lint` / CI)
./node_modules/.bin/biome check --write .  # apply fixes
```

Do **not** rely on `npx biome` — it may resolve a different Biome version and
report a misleading "no issues" result.
