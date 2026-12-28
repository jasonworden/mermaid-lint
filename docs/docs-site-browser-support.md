# Docs site browser support

The docs site ([mermaidlint.com](https://mermaidlint.com), `docs-site/`)
targets [Baseline](https://web.dev/baseline) **2025**: the features that
worked in every major browser, on desktop and mobile, by the end of 2025.
Today that is Chrome and Edge 141 or later, Firefox 145 or later, and Safari
26.2 or later on macOS and iOS.

This is about the site, not the packages: the published packages run in Node
and editors, and their support is in [node-support.md](node-support.md).

## Why 2025

Readers arrive from a search or a link in an error message, often on a work
machine whose browser an IT department updates on its own schedule. A fixed
target about a year old keeps the site readable for them, while still
allowing modern CSS such as nesting, `:has()` and the Popover API the mobile
menu uses (Baseline since 2024).

Without a target of its own, the site would get Vite's default,
`baseline-widely-available`: features that have been in every browser for 30
months. That is older than the site needs, so the target is set explicitly.

A browser older than the target still gets every page. It may miss what's
newer than it.

## What follows the target

| Where | What it does |
|---|---|
| `browserslist` in `docs-site/package.json` | The query, `baseline 2025`. `pnpm --filter mermaid-lint-docs-site exec browserslist` lists the browsers |
| `vite.build.target` in `docs-site/astro.config.ts` | Read from the query. What Vite lowers and prefixes CSS for (`cssTarget` follows it), and lowers `<script>` blocks' own code to. Modules they import, such as `src/playground/`, are built for `esnext` |
| `baseline-js/use-baseline` (ESLint) | Flags JavaScript features outside the target in the code that runs in the browser: `<script>` blocks in `.astro` files, `src/playground/`, `src/mermaid-options.ts` and `src/back-to-top.ts` |
| `css/use-baseline` (ESLint, `@eslint/css`) | Flags CSS features outside the target in `.css` files |

`pnpm docs-site:lint:baseline` runs both rules, from
`docs-site/eslint.config.mjs`, and CI runs it in the `quality` job. ESLint
does nothing else here: Biome still lints and formats every file. The
config's `BASELINE` and the query in `package.json` name the same target;
change them together.

Some things don't follow it:

- **Not linted:** `<style>` blocks in `.astro` files, because `@eslint/css`
  reads only `.css` files; HTML elements and attributes; the sidebar script in
  `src/sidebar-current.ts`, which is a string; and code that runs in Node at
  build time (the frontmatter of `.astro` files, `src/content-sync/` and the
  other build helpers).
- **Not ours:** Starlight's and astro-mermaid-kit's own scripts and styles.
  Their CSS is built for the target; their JavaScript ships as their
  authors built it, and nothing checks the features they use.

A year target doesn't move: `baseline 2025` names the same browsers next
year. Bump it by hand when you want newer features, in both places above.
browserslist reads the Baseline data from `baseline-browser-mapping`, and the
lint rules carry their own; Dependabot updates all four together (the
`browsers` group).

## A feature outside the target

A feature that isn't in the target is fine to use if the page still works
without it.

**If a browser can just skip it, write it plainly.** A browser drops a
declaration it doesn't understand and keeps the rest of the rule, so a
property or value that only adds to the page needs no guard.
`css/use-baseline` still flags it, so add a one-line exception that says what
happens without it:

```css
.example {
  display: block;
  /* eslint-disable-next-line css/use-baseline -- Outside the target; without it, the field keeps its own width. */
  field-sizing: content;
}
```

Don't wrap a line like that in `@supports` just to quiet the lint: the
browser skips it anyway, so the wrapper only adds CSS.

**Use `@supports` when support changes what else the CSS says:** a different
rule for browsers without the feature, declarations that only make sense
together, or a new selector, since a browser that doesn't know a selector
drops the whole rule. `css/use-baseline` accepts a feature inside an
`@supports` block that tests for it. A see-through panel, for example, is
only readable with the blur behind it:

```css
.panel {
  background: white;
}

@supports (backdrop-filter: blur(8px)) {
  .panel {
    background: rgb(255 255 255 / 60%);
    backdrop-filter: blur(8px);
  }
}
```

The exception comment is also the answer when `@supports` can't test a
feature safely:

- `@view-transition`: `@supports at-rule(@view-transition)` is newer than
  view transitions, so a browser with view transitions but not that test
  would lose the cross-fade.
- JavaScript: `baseline-js/use-baseline` flags a feature even behind a check
  such as `'requestIdleCallback' in window`, so give it a fallback and an
  exception.

In TypeScript, the same with
`// eslint-disable-next-line baseline-js/use-baseline -- …`. Keep ignores to
one line; `git grep "use-baseline --"` lists them all. If the rule is wrong
about a feature, ignore it in `docs-site/eslint.config.mjs` with a comment
saying why.

The app around the style guide is the `astro-lookbooklet` package, which this lint
does not read. It targets Baseline 2026, a year newer than the site: in a
browser between the two, a contrast badge's tip opens in the page's flow, not
beside its badge.
