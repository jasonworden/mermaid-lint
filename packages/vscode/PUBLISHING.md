# Releasing & publishing

This repo ships to **three** registries from **two** toolchains:

| Artifact | Registry | Tool | Trigger |
|---|---|---|---|
| `@mermaid-lint/{core,cli,vitest,jest,remark,markdownlint,textlint,mcp,prettier-plugin}` | npm | `pnpm publish` (GitHub Actions trusted publishing) | version bump merged to `main` |
| `@mermaid-lint/eslint-plugin` | npm, dist-tag `beta` | `pnpm publish --tag beta` (GitHub Actions trusted publishing) | the same version bump (it is `<version>-beta.0`), or a plugin-only bump to `<version>-beta.N` |
| `mermaid-lint-vscode` | VS Code Marketplace | [`vsce`](https://github.com/microsoft/vscode-vsce) (GitHub Actions trusted publishing) | extension version bump merged to `main` |
| `mermaid-lint-vscode` | [Open VSX](https://open-vsx.org) | [`ovsx`](https://github.com/eclipse/openvsx/tree/master/cli) (GitHub Actions trusted publishing) | extension version bump merged to `main` |

The extension is **not** on npm (it's `"private": true`) and the libraries are
**not** extensions — so the two toolchains never overlap. The only ordering
constraint is: **publish `@mermaid-lint/core` to npm before building the
`.vsix`**, because the `.vsix` installs core from npm (see
[`README.md`](README.md#packaging--publishing)).

> **Versions are independent.** The npm libraries share one version (`core`,
> `cli`, … all move together in one automated release). `mermaid-lint-vscode` carries its **own**
> version in [`package.json`](package.json) and is bumped on its own cadence
> (e.g. an icon-only change bumps just the extension). When building a `.vsix`,
> pin it to a *published* core version with `--core-version`.

---

## 1. Publish the npm libraries (version bump on `main`)

The monorepo publishes `@mermaid-lint/*` from [`.github/workflows/release.yml`](../../.github/workflows/release.yml)
when a commit on `main` bumps the shared package version. The workflow uses npm
trusted publishing (GitHub Actions OIDC), then creates the matching git tag and
a GitHub Release with GitHub-generated notes. There is no npm token: see
[How the workflow authenticates](#how-the-workflow-authenticates-trusted-publishing)
for what has to be set up on npmjs.com.

Bump the lockstep package version(s), merge to `main`, then wait for the
workflow to finish:

```bash
# from the repo root, on a branch that will merge to main
# bump packages/{core,cli,vitest,jest,remark,markdownlint,textlint,mcp,prettier}/package.json
# to X.Y.Z, and packages/eslint/package.json to X.Y.Z-beta.0
git push
# merge to main -> release.yml builds, tests and packs every package, publishes the
# tarballs (all but the ESLint plugin), then creates vX.Y.Z + a GitHub Release and,
# in a job of its own, publishes the ESLint plugin with `--tag beta`
```

The ESLint plugin is `X.Y.Z-beta.N`: N is 0 on every lockstep bump. To ship a
fix to the plugin alone between lockstep releases, raise N
(`X.Y.Z-beta.1`) and change no other version: `release.yml` finds the other
packages, the tag and the GitHub Release already there and publishes only the
plugin.

Verify (bypassing any local registry mirror such as a corporate Nexus in
`.npmrc`):

```bash
npm view @mermaid-lint/core version --registry=https://registry.npmjs.org/
```

The workflow runs as four jobs: `build` (read-only; installs, lints, builds,
tests, and packs every package into a tarball), `publish` (the nine stable
tarballs), `publish-prerelease` (the ESLint plugin) and `github-release` (the
tag and the GitHub Release, once `publish` has passed). Only the two publish
jobs can mint the OIDC token npm trades for a publish credential, and they run
nothing but `npm publish --ignore-scripts` on the build job's tarballs: no
checkout, no install, no cache.

If publish succeeded but tag / GitHub Release creation failed, rerun
`release.yml` manually from the Actions tab. The workflow detects that the npm
packages are already published, skips the re-publish, then backfills the
missing tag and/or GitHub Release. It counts the ESLint plugin apart from the
other nine and publishes it from its own job: if only its publish failed, a
rerun publishes just the plugin.

If the `publish` job failed part-way, use **Re-run failed jobs** on that same
run: the job publishes the tarballs the run's build job made (kept for 7
days), skipping each version already on npm, so it finishes the release with
the same bytes. A *new* run instead reports a **partial publish** state (some
but not all of the nine) and stops, since it would build new tarballs: repair
that release manually before rerunning it.

### How the workflow authenticates (trusted publishing)

`release.yml` holds no npm credential. Its `build` job packs each package with
`pnpm pack` (rewriting `workspace:*` and `catalog:` to real versions) and
uploads the tarballs; the `publish` jobs download them and run `npm publish` on
each, and the npm CLI trades the job's GitHub OIDC token for a short-lived
credential scoped to that one package, and attaches a provenance attestation.
The OIDC work is the npm CLI's, so the publish jobs' **npm** must be 11.5.1 or
newer (and Node 22.14 or newer) — they check this before publishing anything. See npm's [trusted publishers](https://docs.npmjs.com/trusted-publishers)
documentation, and [Publishing to npm, the VS Code Marketplace and Open VSX Without Tokens](https://jasonworden.com/blog/publishing-without-tokens/)
for why this repo dropped tokens and a walkthrough of all three registries.

Three things have to hold for a publish to succeed, and npm checks none of them
until a publish is attempted:

1. **Each package has its own trusted publisher on npmjs.com.** It is configured
   per package, not per scope or organization. For all ten
   (`@mermaid-lint/core`, `cli`, `eslint-plugin`, `jest`, `markdownlint`, `mcp`,
   `prettier-plugin`, `remark`, `textlint`, `vitest`), under *Package → Settings → Trusted publishing → GitHub Actions*:

   | Field | Value |
   |---|---|
   | Organization or user | `jasonworden` |
   | Repository | `mermaid-lint` |
   | Workflow filename | `release.yml` |
   | Environment name | `npm` |
   | Allowed actions | allow **`npm publish`** |

   Every field is case-sensitive, and the filename is the bare name, not a
   path. The environment is what limits publishing to `main`: `npm` is a
   GitHub environment (*Settings → Environments*) that only `main` can deploy
   to, and the two publish jobs run in it. A trusted publisher with no
   environment would accept a copy of the workflow pushed to any branch, and
   release.yml's `mcp-registry` job, which also mints an OIDC token. A
   trusted publisher can't be edited, so to change one, add the new one,
   publish through it, then delete the old one. *Allowed actions* matters: a new trusted publisher permits only
   `npm stage publish` unless direct `npm publish` is allowed too, and this
   workflow publishes directly. With npm 11.15 or newer the same thing can be
   done from a terminal, once per package (it asks for 2FA):

   ```bash
   npm trust github @mermaid-lint/core --file release.yml --repo jasonworden/mermaid-lint --env npm --allow-publish
   ```

2. **Each published `package.json` has a `repository.url` naming this
   repository** (`git+https://github.com/jasonworden/mermaid-lint.git`). npm
   compares it with the repository in the OIDC token. `pnpm test` fails if a
   public package is missing it.
3. **The workflow keeps `id-token: write`, its filename, and a GitHub-hosted
   runner.** Renaming `release.yml`, or moving the publish jobs into a
   different workflow file, breaks the match in step 1 — a trusted publisher
   cannot be edited, only deleted and recreated.

> **A new trusted publisher expires after 2 days unless a publish uses it.**
> Create them shortly before a release, not long in advance. An expired one has
> to be deleted and recreated.

#### Adding a package

npm accepts a trusted publisher for a package name that does not exist yet:
`@mermaid-lint/eslint-plugin`'s was created before its first version, and npm
took it. So the release can publish a new package's first version itself. A
hand-published placeholder first is optional (it reserves the name early).
`@mermaid-lint/mcp` and `@mermaid-lint/prettier-plugin` were added with one,
from back when npm was thought to require it. In order:

1. **Create its trusted publisher** (the `npm trust github …` command above,
   or the package settings page) and add the package to the two lists in
   `release.yml`: the `paths` trigger and the manifest list (`stable`, or
   `prereleases` with its dist-tag for a package published as
   `<version>-<tag>.N`; the list also gives the names and versions checked on
   npm). `pnpm test` fails if either misses a package, or if a prerelease
   is in the wrong list.
2. **Merge the release within 2 days**, before the new trusted publisher
   expires unused. A hand publish is not a use of it.

If you do hand-publish a placeholder first:

- **Publish it at a version the release will not publish**, so the
  partial-publish guard, which counts the packages that exist at the release's
  versions, does not count it. A code-free `0.0.0-placeholder.0` works, and
  must be published with a `--tag` (npm refuses a prerelease without one).
  Don't use `0.0.0-stage`: npm creates and reserves that version itself and
  rejects a manual publish of it with E403.
- **The placeholder becomes `latest`.** npm sets `latest` on a package's first
  publish even when it is published with `--tag`, and `latest` can be moved
  but not removed. A package that will itself publish under `latest` moves it
  on its first release; a prerelease package (the ESLint plugin, under `beta`)
  leaves `latest` on the placeholder, so `npm deprecate` the placeholder with
  a message naming the right tag.
- **Its `@mermaid-lint/core` dependency must name a version that is on npm.**
  `pnpm publish` rewrites `workspace:*` to whatever version the workspace's
  core has, which after the lockstep bump is unpublished. If the branch is
  already bumped, publish from a copy of the built package with `version` and
  the core dependency set to a published version.
- **Publish with `pnpm publish` from the package directory**, or, if you use
  `npm publish` on a folder, write `bin` paths without a leading `./`.
  npm 11.17 dropped a `bin` entry written as `./dist/bin.js` ("script name …
  was invalid and removed") and published the package without it. The release is
  not affected: it publishes pnpm-packed tarballs, which keep the entry.
  Check the result with `npm view <package> bin`.

If the hand-published version turned out unusable, `npm deprecate` it once the
real release is out.

**When authentication fails**, npm does not say so. The OIDC exchange fails
silently and the publish goes out unauthenticated, ending in
`E404 … could not be found or you do not have permission to access it` (the
same message an expired token produced) or `ENEEDAUTH`. Check the three points
above, starting with a typo, a missing `npm` environment or a missing
*allow `npm publish`* on the package that failed. Packages publish in dependency order, `core` first: a failure on
`core` leaves nothing published and the workflow can simply be rerun, while a
failure on a later package leaves a partial publish, which **Re-run failed
jobs** on the same run finishes (see above) and a new run refuses. The
ESLint plugin publishes from its own job, after the stable packages, and is
counted apart: a failure on it alone is fixed by a rerun, which publishes
just the plugin. The tag, the GitHub Release and the `mcp-registry` job wait
only for the stable packages, so a failure on the plugin holds none of them
back.

---

## 2. Build the extension `.vsix`

Core must already be on npm (step 1). Then:

```bash
pnpm install --frozen-lockfile
pnpm --filter mermaid-lint-vscode package
# → packages/vscode/mermaid-lint-vscode-<version>.vsix
```

`scripts/package-vsix.sh` stages a clean directory, rewrites the
`@mermaid-lint/core: workspace:*` dependency to the published version (by
default the one in `packages/core/package.json` — the core this checkout was
tested against, not the extension's own version), runs a
flat `npm install --omit=dev` (pnpm's symlinked `node_modules` can't be packaged
by `vsce`), then `vsce package`. Override the core version for a test build with
`--core-version <ver>`.

Sanity-check the bundle before publishing:

```bash
pnpm --filter mermaid-lint-vscode exec vsce ls    # files that will ship
```

---

## 3. Publish to the VS Code Marketplace (`publish-vscode.yml`)

The Marketplace release is automated, together with Open VSX (step 4). When a
commit on `main` changes [`package.json`](package.json),
[`.github/workflows/publish-vscode.yml`](../../.github/workflows/publish-vscode.yml)
checks both public listings, and if this version is missing from either, waits
for the matching `@mermaid-lint/core` to be on npm, builds the `.vsix` once with
`scripts/package-vsix.sh`, and publishes it to each registry that lacks it:
`vsce publish --oidc` for the Marketplace, `ovsx publish --trusted-publishing`
for Open VSX. To publish without a new commit (a failed run, say), run the
workflow by hand from the Actions tab (`workflow_dispatch`); it skips a version
a registry already lists.

### How the workflow authenticates (Marketplace trusted publishing)

There is no Personal Access Token. `vsce publish --oidc` (vsce 4.x) exchanges
the job's GitHub OIDC token for a short-lived Marketplace credential, which the
Marketplace grants only when a **trusted publishing policy** on the
`mermaid-lint` publisher matches the run. The policy is set at
<https://marketplace.visualstudio.com/manage/publishers/mermaid-lint/trustedpublishing>
(**Create**), with these values:

| Field | Value |
|---|---|
| Policy name | `publish-vscode workflow` (any descriptive name) |
| Repository owner | `jasonworden` |
| Repository | `mermaid-lint` |
| Workflow | `publish-vscode.yml` |
| Environment | *(empty: the job uses no GitHub environment)* |

So: don't rename the workflow file, don't add a GitHub `environment:` to the
job without adding it to the policy, and keep `id-token: write`. Azure DevOps
retired global PATs on 2026-12-01, and creating an Azure DevOps organization
(where PATs live) now needs an Azure billing subscription, so trusted publishing
is the supported route.

If the workflow can't publish, see [Manual fallbacks](#5-manual-fallbacks): the
Marketplace accepts a `.vsix` uploaded on its manage page, with no token.

The Marketplace re-verifies the listing after upload; the new version usually
goes live within a minute or two. Confirm:

```bash
pnpm --filter mermaid-lint-vscode exec vsce show mermaid-lint.mermaid-lint-vscode
```

---

## 4. Publish to Open VSX (`publish-vscode.yml`)

Open VSX is the registry used by Cursor, VSCodium, Windsurf, Gitpod, and other
non-Microsoft VS Code builds. It takes the **same** `.vsix` and the **same**
install id (`mermaid-lint.mermaid-lint-vscode`), and `publish-vscode.yml`
publishes it in the same run as the Marketplace (step 3).

### How the workflow authenticates (Open VSX trusted publishing)

There is no stored token here either. `ovsx publish --trusted-publishing`
(ovsx 1.4+) exchanges the job's GitHub OIDC token for a short-lived Open VSX
token, which open-vsx.org issues only to a **trusted publisher** registered for
the extension. Register it at
<https://open-vsx.org/user-settings/trusted-publishers>, signed in with the
GitHub account that owns the `mermaid-lint` namespace, with the same
repository (`jasonworden/mermaid-lint`) and workflow (`publish-vscode.yml`) as
the Marketplace policy, and no environment. This repository is public, so no
registration code is needed. The same rules as step 3 hold: don't rename the
workflow, and don't add a GitHub `environment:` without registering it here
too. Never set `OVSX_PAT` in the workflow: ovsx prefers a token over trusted
publishing when one is present.

Neither registry's trusted publisher restricts the branch (Open VSX says so on
its registration form, and the Marketplace policy has no branch field), so the
`if: github.ref == 'refs/heads/main'` guard on the job is what keeps publishing
to `main`. Keep it.

If the workflow can't publish, see [Manual fallbacks](#5-manual-fallbacks).

> **First publish only:** the `mermaid-lint` namespace must exist on Open VSX —
> `npx ovsx create-namespace mermaid-lint --pat "$OVSX_TOKEN"` (idempotent).
>
> **Important:** creating the namespace is **not** enough to remove the
> "publisher is not verified" warning. Open VSX starts new namespaces in an
> **unverified** state until someone claims ownership of the namespace.
>
> If the extension page shows that warning, log in to <https://open-vsx.org>
> with the publishing GitHub account and open a public namespace-claim issue at
> <https://github.com/EclipseFdn/open-vsx.org/issues/new>. Request ownership of
> the `mermaid-lint` namespace and include the Open VSX listing, the VS Code
> Marketplace listing, and this repo as proof of control.
>
> After Eclipse grants ownership, the namespace becomes verified and future
> versions published by a namespace member no longer show the warning banner.

Confirm: <https://open-vsx.org/extension/mermaid-lint/mermaid-lint-vscode>

### The MCP registry listing (`mcp-registry` job)

`@mermaid-lint/mcp` is also listed in the
[official MCP registry](https://registry.modelcontextprotocol.io) as
`io.github.jasonworden/mermaid-lint`, from
[`packages/mcp/server.json`](../mcp/server.json). After the `release` job, the
`mcp-registry` job in `release.yml` publishes that file for the new version.
Like npm it holds no credential: `mcp-publisher login github-oidc` trades the
job's GitHub OIDC token for a registry token scoped to `io.github.jasonworden/*`,
which needs no setup on the registry side. The registry then checks ownership
by reading `mcpName` from the published `@mermaid-lint/mcp` manifest, so
`mcpName` in [`packages/mcp/package.json`](../mcp/package.json) must equal
`name` in `server.json`, and both `version` fields in `server.json` must match
the package version (`pnpm test` checks both).

The job is separate so a registry outage cannot fail the npm release. It skips
a version the registry already lists, so re-running `release.yml` retries only
what is missing. `mcp-publisher` is pinned (`MCP_PUBLISHER_VERSION`) and checked
against its Sigstore bundle before it runs; when the registry rejects it with
`invalid audience`, the pin is too old for the registry and needs moving.

---

## 5. Manual fallbacks

Every registry is normally published by a workflow with no stored credential.
When a workflow can't publish (a registry outage, a broken trusted publisher,
GitHub Actions down), use these, in this order of preference. Each manual
publish skips provenance, so return to the workflow for the next release.

### First, re-run the workflow

Both workflows are idempotent: they skip whatever is already published. Fix the
cause, then run `release.yml` (npm) or `publish-vscode.yml` (extension) by hand
from the Actions tab (`workflow_dispatch`, on `main`). If the run fails at the
token exchange, check the trusted publisher first:

| Registry | Where it's configured | Keyed on |
|---|---|---|
| npm | each package's *Settings → Trusted publishing* on npmjs.com (step 1) | `jasonworden/mermaid-lint`, `release.yml` |
| VS Code Marketplace | <https://marketplace.visualstudio.com/manage/publishers/mermaid-lint/trustedpublishing> | `jasonworden/mermaid-lint`, `publish-vscode.yml`, no environment |
| Open VSX | <https://open-vsx.org/user-settings/trusted-publishers> | `jasonworden/mermaid-lint`, `publish-vscode.yml`, no environment |
| MCP registry | nothing to configure: GitHub OIDC grants the repository owner's namespace | `io.github.jasonworden/*` |

### npm, by hand

From a clean checkout of `main` at the bumped version, signed in to npm as a
maintainer with 2FA (`npm login`):

```bash
pnpm install --frozen-lockfile
pnpm -r build
pnpm -r publish --access public --no-git-checks --filter '!@mermaid-lint/eslint-plugin'   # add --otp <code> if npm does not prompt for 2FA
pnpm --filter @mermaid-lint/eslint-plugin publish --access public --no-git-checks --tag beta
```

The ESLint plugin is a prerelease (`X.Y.Z-beta.N`): npm refuses to publish it
without `--tag`, and it must never be published as `latest`.

To repair a partial publish, publish only the packages that are missing, in
dependency order (`core` first), with
`pnpm --filter @mermaid-lint/<name> publish --access public --no-git-checks`,
and the ESLint plugin, if it is missing too, last, with
`pnpm --filter @mermaid-lint/eslint-plugin publish --access public --no-git-checks --tag beta`.
Then re-run `release.yml`: it sees every package published and only creates the
missing `vX.Y.Z` tag and GitHub Release. (A missing ESLint plugin alone is not a
partial publish: the rerun publishes it.)

### VS Code Marketplace, by hand (no token)

Build the `.vsix` (step 2), then on the publisher's
[manage page](https://marketplace.visualstudio.com/manage/publishers/mermaid-lint)
open the extension's **⋯** menu → **Update** → **Click here to upload a package**,
pick the `.vsix`, and **Upload**. The page needs a browser signed in as a
publisher member and may show a reCAPTCHA. The new version shows as
**Verifying** for a few minutes, sometimes longer, before the listing serves it.

`vsce publish --pat` is not a practical fallback any more: Azure DevOps retired
global PATs, and the publisher's account has no Azure DevOps organization to
create one in (a new organization needs an Azure billing subscription).

### Open VSX, by hand

The publisher account's access token is in **1Password** under the item
**`open-vsx.org Access Token`** (field: `credential`); a new one can be created
at <https://open-vsx.org/user-settings/tokens>. Retrieve it at publish time,
never paste the value into a file or shell history, and publish the `.vsix`
built in step 2:

```bash
# requires the 1Password CLI (`op`), signed in
OVSX_TOKEN="$(op item get 'open-vsx.org Access Token' --fields credential --reveal)"

npx ovsx publish \
  packages/vscode/mermaid-lint-vscode-<version>.vsix \
  --pat "$OVSX_TOKEN"

unset OVSX_TOKEN
```

Open VSX scans each upload before serving it, so `0.x.y` can take several
minutes to appear on the listing after `ovsx` reports it published.

### MCP registry, by hand (no token)

With [`mcp-publisher`](https://github.com/modelcontextprotocol/registry/releases)
installed, from a checkout of `main` at the released version, once npm serves
that version of `@mermaid-lint/mcp`:

```bash
mcp-publisher login github   # device flow, signed in to GitHub as jasonworden
mcp-publisher publish packages/mcp/server.json
```

---

## Quick checklist for a normal release

- [ ] Bump versions (npm libs via the shared package manifests; extension via `package.json`).
- [ ] Check every `@mermaid-lint/*` package still lists its trusted publisher on npmjs.com (step 1).
- [ ] Bump the shared `@mermaid-lint/*` version and merge it to `main`.
- [ ] Wait for `release.yml` to publish npm, create `vX.Y.Z`, and create the GitHub Release.
- [ ] Check the `mcp-registry` job listed the new `@mermaid-lint/mcp` version in the MCP registry.
- [ ] Merge the extension version bump to `main`; `publish-vscode.yml` publishes it to the Marketplace and Open VSX (steps 3 and 4). If it fails, fix and re-run it from the Actions tab, or use the manual fallbacks (step 5).
- [ ] If Open VSX shows an unverified publisher warning, claim ownership of the
      `mermaid-lint` namespace (step 4 note).
- [ ] Verify both listings show the new version and icon.
