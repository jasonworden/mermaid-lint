# Agent guide — docs site (`docs-site/`)

Rules and gotchas for anyone, human or agent, working on the Starlight site
that builds [docs.mermaidlint.com](https://docs.mermaidlint.com). Read this
before you change the site's config, components, content sync or
dependencies. The root [AGENTS.md](../AGENTS.md) still applies; this guide
only adds to it.

## What it is

- **A private Astro [Starlight](https://starlight.astro.build) app, never
  published.** `mermaid-lint-docs-site` is `"private": true`. A change here
  needs no version bump and no changeset.
- **The pages are the repo's own Markdown.** `docs/*.md`, the package READMEs
  and the root README's `##` sections are synced into the gitignored
  `src/content/docs/` at build time. Only `src/content/docs/index.mdx` is
  written by hand.
- **The API reference is generated from core's source.**
  `starlight-typedoc` reads `../packages/core/index.ts` and writes it under
  `/api/`.

## Commands

Run these from the repo root:

```sh
pnpm -r build                                   # first: the site validates diagrams with the built core
pnpm docs-site:dev                              # dev server
pnpm docs-site:build                            # production build into docs-site/dist/
pnpm exec tsc --noEmit -p docs-site             # type-check (after a build or dev run: it needs .astro/ types)
pnpm vitest run docs-site/test                  # the site's tests (the built-site ones skip without dist/)
node scripts/check-docs-cloudflare-safe.mjs docs-site/dist
```

- **Node.** Astro 7 needs Node >= 22.23.4, above the repo's `engines.node`. Use
  the `.nvmrc` Node. CI builds the site only on that Node, never in the Node
  matrix.
- **`package.json` holds only `docs-site:*` scripts.** The root forwards to
  them, and `test/scaffold.test.ts` checks the list. Add a new script to both,
  and to that test.

## Dependencies and the lockfile

- **There is one lockfile, the root `pnpm-lock.yaml`.** The site is a pnpm
  workspace member (`pnpm-workspace.yaml`) and depends on
  `@mermaid-lint/core` as `workspace:*`, so it cannot have a lockfile, an
  `.npmrc` or an install of its own. Install and add dependencies from the
  root: `pnpm --filter mermaid-lint-docs-site add -E <pkg>`.
- **Pin every dependency exactly** (`1.2.3`, `workspace:*` or `catalog:`).
  `test/scaffold.test.ts` fails on a range.
- **Dependabot bumps the site in its own `docs-site` group**
  (`.github/dependabot.yml`). A Starlight or Astro bump needs the override
  check below.
- **Keep `mermaid` on core's exact version.** The site renders the diagrams
  that core validated, so the two must agree. Dependabot bumps `mermaid` in
  its own group, outside the `docs-site` group, so it moves both together.

## Content

- **Pages come from a manifest.** `src/content-sync/manifest.ts` (`PAGES`,
  `README_ALIASES`, `README_EXCLUDED`, `EXCLUDED_SOURCES`) decides what becomes
  a page. A new `docs/*.md`, package README or root-README `##` section must be
  added there as a page or to an exclude list: `test/manifest.test.ts` fails
  otherwise.
- **Source Markdown stays plain GFM.** No frontmatter, MDX or Starlight syntax
  in the repo's Markdown: it also renders on GitHub and npm. The sync rewrites
  links by source offset, so it needs the source as it is.
- **Mermaid fences become figures.** `src/mermaid/remark-mermaid-figures.ts`
  replaces a `mermaid` fence that core's validator accepts with a rendered
  figure. Its source goes into a hidden `.mermaid-source` block behind the
  lightbox's source button. A fence the validator rejects stays a visible code
  block, so a broken diagram shows up on the page rather than failing the
  build.
- **Smartypants stays off** (`astro.config.ts`). It changes heading ids and
  breaks the anchors the source Markdown links to.
- **Links are checked at build time** by `starlight-links-validator`. A broken
  internal link fails `docs-site:build`.

## Code that comes from elsewhere

- **The Mermaid client files are copies.** `src/mermaid/client/` and
  `src/mermaid/mermaid-meta.ts` come from `jasonworden/astro-mermaid-starter`;
  each file's first line names the commit. Make a change there first and copy
  it here, updating that line, so the two sites stay in step. `biome.json` has
  an override for these files and their tests.
- **The theme toggle is shared with jasonworden.com and
  astro-mermaid-starter.** `src/components/ThemeSelect.astro` is their
  sun/moon switch. Keep the three in step.

## Starlight component overrides

`astro.config.ts` replaces these Starlight components:

| Override | Why |
|---|---|
| `MarkdownContent.astro` | Starlight's content wrapper plus the Mermaid runtime |
| `ThemeSelect.astro` | The shared sun/moon switch |
| `SocialIcons.astro` | The header GitHub link opens in a new tab |
| `EditLink.astro` | "Edit page" opens in a new tab |

- **An override replaces Starlight's component outright**, so upstream fixes
  to it stop reaching the site. On a Starlight bump, diff each override against
  the new version's own component (`node_modules/@astrojs/starlight/components/`)
  and carry over what changed.
- **`ThemeSelect` keeps Starlight's theme contract**: the theme lives in
  `<html data-theme>` and `localStorage['starlight-theme']`, which Starlight's
  inlined ThemeProvider reads before first paint, and the Mermaid re-render
  watches `data-theme`. Don't rename either.

## External links

- **Every link to another host opens in a new tab.**
  `src/rehype-external-links.ts` sets `target="_blank"` and `rel="noopener"`
  on content links. Starlight renders some links outside the content; those are
  set where they are rendered (the `SocialIcons` and `EditLink` overrides, the
  hero's `attrs` in `index.mdx`).
- **A new component or override that renders an external link must set both
  attributes itself.** `test/built-site.test.ts` checks every link in the
  built site.

## Tests

| Test | Covers | Runs in |
|---|---|---|
| `test/*.test.ts` (except `built-site`) | content sync, manifest, remark/rehype plugins, package scaffold | `pnpm test`: the Node matrix and Windows jobs |
| `test/mermaid-client/` | the copied Mermaid client (happy-dom) | `pnpm test` |
| `test/built-site.test.ts` | the built `dist/`: the API reference, reserved paths, external links | CI's `quality` job, after the site build; it skips without `dist/` |

- A new built-output check goes in `built-site.test.ts`, never a test that
  builds the site itself: the build takes a minute and needs the `.nvmrc`
  Node.
- **Look at a UI change in the browser.** Run `pnpm docs-site:dev` and check
  both themes and a narrow viewport (the mobile menu renders its own copy of
  the header controls).

## CI and deploy

- **CI's `quality` job** builds the site, type-checks it, runs the Cloudflare
  safety check and `built-site.test.ts`. That is the site's only build on a
  pull request.
- **The deploy runs only from `ci.yml`**: its `deploy docs` job calls
  `.github/workflows/docs.yml` on a push to `main` once `test` and `e2e` pass.
  `release.yml` also builds the site. Don't give `docs.yml` a `push` trigger of
  its own: a commit that fails CI would ship its docs.
- **Nothing may land at the root of `dist/` as `functions/` or
  `_worker.js`.** Cloudflare Pages reserves both and silently drops them from
  the deploy. `starlight-typedoc` writes its own `functions/` folder under
  `/api/`; keep it there. See
  [docs/cloudflare-docs-setup.md](../docs/cloudflare-docs-setup.md).

## Gotchas

- **After changing the remark plugin** (not after editing docs), delete
  `.astro/data-store.json` and restart `pnpm docs-site:dev`. Astro's dev
  content cache is keyed on the source, not on the plugin.
- **Ignored output.** `dist/`, `.astro/`, `public/repo-assets/` and the
  generated pages are left out of Biome, typos and the dogfood run
  (`biome.json`, `_typos.toml`, `.mermaidlintrc.json`). A new generated path
  needs the same.
