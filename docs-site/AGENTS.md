# Agent guide — docs site (`docs-site/`)

Rules for the private Astro [Starlight](https://starlight.astro.build) app that
builds [mermaidlint.com](https://mermaidlint.com). The root
[AGENTS.md](../AGENTS.md) still applies; this adds to it. Never published, so a
change here needs no version bump.

**Read [DESIGN.md](DESIGN.md) before a visual change**: which color, kind of
link, font and shape to use. This file says how the parts are built.

## Commands (from the repo root)

```sh
pnpm -r build                        # first: the site validates diagrams with the built core
pnpm docs-site:dev                   # dev server
pnpm docs-site:build                 # build into docs-site/dist/
pnpm docs-site:check                 # astro check: types in .astro and .ts files, tests included; needs no site build
pnpm vitest run docs-site/test       # tests; built-site.test.ts skips without dist/
pnpm docs-site:e2e                   # Playwright, on the built site; once: pnpm --filter mermaid-lint-docs-site exec playwright install chromium
```

- **Node >= 22.23.4** (Astro 7), above the repo's `engines.node`: use `.nvmrc`.
  CI builds the site only on that Node, never in the Node matrix.
- **`package.json` holds only `docs-site:*` scripts**, which the root forwards
  to; `test/scaffold.test.ts` checks the list.

## Dependencies

- **One lockfile: the root `pnpm-lock.yaml`.** The site is a workspace member
  and uses core as `workspace:*`, so no lockfile, `.npmrc` or install of its
  own. Add from the root: `pnpm --filter mermaid-lint-docs-site add -E <pkg>`.
- **Exact pins only** (`1.2.3`, `workspace:*`, `catalog:`); the scaffold test
  fails on a range.
- **`mermaid` stays on core's exact version**, so the site renders what core
  validated. Dependabot bumps it in its own group; the rest of the toolchain
  moves in the `docs-site` group.

## Types

- **`src/env.d.ts` declares the `virtual:starlight/*` modules the site
  imports**, since Starlight ships no types for them. Importing another one
  needs its declaration there, written from what Starlight's
  `integrations/vite-virtual-modules.js` generates.
- **`astro check` reads `.astro` files; `tsc` cannot**, so `tsc -p docs-site`
  passing says nothing about them.

## Browser support

- **The site targets Baseline 2025** (Chrome and Edge 141, Firefox 145,
  Safari 26.2 and later): `browserslist` in `package.json`, which
  `astro.config.ts` reads into Vite's `build.target`. The target, why, and
  what it covers are in
  [docs/docs-site-browser-support.md](../docs/docs-site-browser-support.md).
- **`pnpm docs-site:lint:baseline` flags features outside it** in `.css` files
  and in browser code (`<script>` blocks, `src/playground/`,
  `src/mermaid-options.ts`, `src/back-to-top.ts`). It is the one thing ESLint does here
  (`eslint.config.mjs`); Biome still lints and formats. In CSS, write a feature
  that a browser can skip as a plain declaration with a one-line
  `eslint-disable-next-line ... -- reason`, and use `@supports` only when the
  CSS without it must differ, as that doc says.
- **The target is a fixed year.** Bump it by hand, in `package.json`'s
  `browserslist` and `BASELINE` in `eslint.config.mjs` together. A new
  browser-side `.ts` file outside `src/playground/` needs adding to the
  config's `files`.

## Mermaid diagrams

- **[astro-mermaid-kit](https://github.com/merfolk-js/mermaid-kit)
  (`@merfolk-js/astro-mermaid-kit` on npm) draws the diagrams**, set up by its
  Starlight plugin, `@merfolk-js/starlight-mermaid` (`starlightMermaid()` in
  Starlight's `plugins` in `astro.config.ts`, with its options in
  `src/mermaid-options.ts`). Don't list `mermaidKit()` in `integrations` too.
  The plugin brings the kit, and passes on what this site imports from it
  (`/components`, `/mermaid-config`), so the kit is not a dependency here. It
  turns each `mermaid` fence into a figure with a caption, an Enlarge button and the highlighted source, injects its
  browser runtime and stylesheet on every page, and re-renders when
  `<html data-theme>` changes. Its options are in its README; a figure bug or
  a missing option is fixed in the kit, not here.
- **The colors are the kit's `rose-teal` preset** (`src/mermaid-options.ts`),
  with the dark `page` at slate-900. Starlight's dark accent in `site.css`
  repeats one of its colors; the light one is green, where the preset's is rose. The kit writes the palette out as `--mermaid-*` CSS
  variables on every page.
- **`validate: 'mermaid-lint'`**: the kit asks core (this workspace's
  `@mermaid-lint/core`) whether each fence parses. A rejected one stays a
  visible code block and the build logs a warning; the docs may show broken
  diagrams on purpose.
- **`site.css` keeps this site's look where it differs from the kit's
  stylesheet**: captions in Starlight's gray and the lightbox on Starlight's
  background.
- **The home page demo's diagram is the kit's `<MermaidDiagram>`** with
  `caption={false}` and `sourceView={false}`, so it keeps the Enlarge button.
- **The playground's preview draws with the kit's config**:
  `resolveMermaidConfig(MERMAID_OPTIONS, mode)` from
  `@merfolk-js/starlight-mermaid/mermaid-config` (the entry that is safe in
  the browser), plus `securityLevel: 'strict'`. Pass it the same options object the
  plugin gets, so the preview matches the site's figures.
- **Code blocks use the kit's grammar**, which the plugin registers with
  Expressive Code: Shiki's grammar plus rules for `timeline` and the
  diagram types Shiki has none for, which would otherwise show in one color.
  `test/built-site.test.ts` fails if a Mermaid block is built in one color.

## Content

- **Pages come from `src/content-sync/manifest.ts`.** The repo's Markdown is
  synced into the gitignored `src/content/docs/`; only `index.mdx` and
  `playground.mdx` are hand-written. A new `docs/*.md`, package README or root-README `##` section
  needs an entry there or `test/manifest.test.ts` fails.
- **The page per rule (`/rules/<rule-id>/`) has no Markdown source.**
  `src/content-sync/rule-pages.ts` builds each one from core's `explainRule`
  and lints the rule's incorrect example for the output it shows; the sync
  writes them beside the manifest pages. They are listed in the Rules
  topic's sidebar under their diagram type, each page opens with a link back
  to the rules index, and the index (`docs/semantic-rules.md`) links to each.
- **So has the page per rule group (`/rules/<group-id>/`).**
  `src/content-sync/group-pages.ts` builds one for each of core's
  `RULE_GROUPS`: its rules with their defaults and scopes, and the rules from
  other groups whose `docsScope` names the type. A group that is a diagram
  type takes its keyword, status and note from the row of
  `docs/diagram-types.md` whose Type is the group's title, so the two tables
  keep one name per type; the cross-cutting groups (`CROSS_CUTTING_GROUPS`)
  have no row. The page opens the group's sidebar entry (Overview), and the
  rules index, each rule page and the types table's Rules column link to it.
  A group id must never be a rule id; the sync throws if one is.
  `packages/core/test/rule-docs.test.ts` holds both tables to `RULE_GROUPS`.
- **A prerelease page gets a badge, not a title suffix**: a manifest entry's
  `badge` (e.g. `'Beta'`) shows beside its sidebar link (Starlight's
  `caution` variant). The ESLint plugin has one.
- **The site has three topics, each with its own sidebar**
  ([starlight-sidebar-topics](https://starlight-sidebar-topics.netlify.app)):
  Docs, Rules and Core API (the `@mermaid-lint/core` reference). `sidebarTopics()` in
  `src/content-sync/sync.ts` builds them from the manifest's groups, core's
  `RULE_GROUPS` and the starlight-typedoc group; Starlight's own `sidebar`
  option must stay unset. A manifest `Group` goes in a topic there
  (`DOCS_GROUPS` for the Docs topic), and `test/sync.test.ts` fails when a
  page is in none. The landing page is excluded, and `/api/**` is assigned to
  the API topic in `astro.config.ts`, because starlight-typedoc writes pages
  its sidebar group does not list.
- **Each topic has its own URL folder**: `/docs/` (every Docs page's slug
  starts with `docs/`; `test/manifest.test.ts` checks), `/rules/` and `/api/`.
  Core prints `/rules/<rule-id>/` links (`ruleDocsUrl` in
  `packages/core/src/rules.ts`), so the Rules folder never moves. The Docs
  pages were at the root until they moved under `/docs/`; the
  `_redirects` file `src/content-sync/redirects.ts` writes at build sends the
  old URLs on, from the manifest, so it needs no edit for a new page. A
  removed rule's page redirects from core's `REMOVED_RULES`. A Docs page
  that is deleted or folded into another needs an entry in `MOVED_PAGES`
  there, so its old URL goes to the page that holds its content now.
- **The topics are tabs above the sidebar's list** (`src/styles/site.css`), in
  the style of a folder tab: the current one, the list and the page share one
  background, with no line where the tab meets the page. From 50rem up they
  are fixed, and `.sidebar-pane` starts below them, so they stay put while the
  list scrolls.
  `--ml-topics-height` counts three topics; change it if you add one. A strip
  of page (`--ml-topics-gap`) is fixed under them, so the three read as one
  set and not as the list's first sections, also once the list scrolls. It
  has no line of its own: the one under the last tab is the only line between
  the tabs and the list. Their labels line up under the logo's name, and each
  icon is centered under the logo's mark, with no line beside it. On a phone
  they are a row of pills, sticky at the top of the menu.
  `e2e/sidebar-tabs.spec.ts` checks all of this.
- **The sidebar's list is rows from edge to edge** (`.top-level` in
  `src/styles/site.css`), to match the tabs: a section's title is a small
  white label in capitals, unshaded so that it does not read as another tab,
  and sticky from 50rem up while its links scroll; the line between two
  sections is only as long as the text, so that lines from edge to edge stay
  the tabs' own; and the current page's row is tinted with a bar at its
  start. Links and titles under the pointer turn the accent's color. A
  title is not tinted, and a link that is a row of its own (the Rules' index)
  has no line below it: a tint runs from edge to edge, past the ends of those
  lines.
  `e2e/sidebar-list.spec.ts` checks it.
- **The search dialog is rows too** (`site-search dialog` in
  `src/styles/site.css`): the field is the top row and stays put while the
  results scroll, and "Load more results" is the last row. The markup is
  Pagefind's, so check it on a Starlight bump; it shows only in a built site,
  not in the dev server. Until something is typed it lists a few pages to
  start from (`startPages` in `src/components/Search.astro`).
  `e2e/search-dialog.spec.ts` checks it.
- **With a mouse, the arrow keys move one highlight through the results**
  (`src/search-keys.ts`), a page's sections and "Load more results" included,
  while focus stays in the field (the
  [combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)).
  Each result's own link is the `option`, so it is still a link to a mouse;
  Down and Up also walk the pages to start from. The script adds the roles to
  Pagefind's markup each time it draws, and relies on its class names. It
  takes the results to be for what the field held when Pagefind last showed its
  "Searching" line. It only compares that line's text, to notice a new search,
  so a translation without the search term could miss one started during
  another. A line of keys (the `search-keys` template in `Search.astro`, which
  also names the list in `data-results`) is the bottom row with a mouse and a
  window of 40rem by 30rem: "to move" and "to open" while there is something to
  move through, and an Esc button that closes the dialog. It takes the place of
  Starlight's close button, which `site.css` shows wherever the line isn't, at
  every width. Without a mouse the script adds nothing. Another Starlight site
  can copy it: take `search-keys.ts`, its import and that template in
  `Search.astro`, and all the `site-search` and `#starlight__search` rules in
  `site.css`, with the `--ml-*` variables they use (`--ml-search-row` and
  `--ml-search-pad` come with those rules; `--ml-fill` is set per
  theme near the top of the file). The layout rules are needed too:
  the results must scroll inside the dialog for the line to stay in view, so a
  site with its own dialog layout must do the same. The script has no imports,
  and the pages to start from (`.search-start a`) are optional.
- **The sidebar scrolls to the current page's link** when that link is out of
  view (`src/sidebar-current.ts`, an inline script in Starlight's `head`). It
  allows for the section's sticky title, which covers the top of the list. It
  runs on load, so not in the phone menu, which is closed then.
  Starlight opens the right groups by itself but restores the last scroll
  position, which hides a link far down the list. To change a page's
  examples, edit `packages/core/src/rule-examples/`, rebuild core and restart
  the dev server; to change its layout, edit `rule-pages.ts`.
- **A link to `https://mermaidlint.com/...` in source Markdown becomes a
  site path**, so it works in a dev server and the link validator checks it.
  That is how the rules index links to the rule pages while still working on
  GitHub.
- **Source Markdown stays plain GFM** (no frontmatter, MDX or Starlight
  syntax): it also renders on GitHub and npm, and the sync rewrites links by
  source offset.
- **A page built from one README `##` section drops that heading** and raises
  the headings below it one level; a link to the section's own anchor loses
  its fragment. Give the page a second section and the `##` headings come back.
- **Mermaid fences become figures** (astro-mermaid-kit, see above) when
  core's validator accepts them; a rejected one stays a visible code block.
- **Smartypants stays off**: it changes heading ids and breaks anchors.
  `starlight-links-validator` fails the build on a broken internal link.

## Overrides

- **Starlight overrides** (`components` in `astro.config.ts`):
  `ThemeSelect` (the sun/moon switch shared with jasonworden.com and
  astro-mermaid-starter),
  `SocialIcons` and `EditLink` (open in a new tab), `SiteTitle` (the title as
  a wordmark beside the unchanged logo), `Hero` (the home page's hero),
  `Footer` (Starlight's, plus "Back to top" where there is a sidebar, and a
  small footer on every page but the home page) and `PageFrame` (Starlight's, plus the home page's
  footer under a wave; see Footer below for both; its script makes a wide table
  a tab stop, `src/scrollable-tables.ts`) and
  `PageTitle` (the default title; on a generated API reference page it adds
  the package name above and the import line below, from `src/api-symbol.ts`,
  and on a page with a Markdown version the links to it).
- **An override replaces Starlight's component outright**, so upstream fixes
  stop arriving. On a Starlight bump, diff each one against
  `node_modules/@astrojs/starlight/components/` and carry over what changed.
- **`ThemeSelect` keeps Starlight's theme contract**: `<html data-theme>` and
  `localStorage['starlight-theme']`, which Starlight reads before first paint
  and astro-mermaid-kit's re-render watches (its default `darkSelector`).
  Don't rename either.
- **`ThemeSelect`'s icon is one drawing that morphs between sun and moon.** At
  rest it is the current theme's, in gray; under a mouse (`data-preview`) the
  other theme's, in color, until a click makes that the current one. A touch
  never previews. `e2e/theme-switch.spec.ts` checks it.

## Back to top

- **Every page with a sidebar has the button**
  (`src/components/BackToTop.astro`), as on jasonworden.com: a round arrow that
  slides into the corner once the page's title is out of view
  (`src/back-to-top.ts`). The home page and the playground do not: both are
  short, and the header stays in view. The `Footer` override adds it, because
  that is inside `<main>`.
- **The style guide's is `astro-lookbooklet`'s**, so do not add this one there.
- **It must never cover text at a page's end**, where nothing can be scrolled
  out from under it. `e2e/back-to-top.spec.ts` checks each kind of page, the
  style guide too.
- **`.main-pane` has a `z-index` for it** (`site.css`): Starlight makes that
  column a stacking context, under "On this page".

## Footer

- **Two footers, one family.** The home page's is dark water under a wave;
  every other page has a small one in its text column. The wave was on every
  page, and beside a sidebar it was too much and covered "On this page", so
  keep it to the home page. Both have the tree of what mermaid-lint is
  (`src/components/FooterTree.astro`): made by Jason Worden, built on
  mermaid.js (with Mermaid's mark, `MermaidMark.astro`, from its repository,
  in its own colors) and sibling of merfolk-js (its logo). The mark is drawn
  to line up with merfolk-js's logo under it: the two marks from the same left
  edge, and the two names starting level. Keep that if either changes. Both
  footers take their links from `src/footer-links.ts`. The "Site
  built with" line ends with the link to the style guide, the only one on the
  site. `src/styles/footer.css` draws both and says how.
- **Every page but the home page: `src/components/Footer.astro`**, the
  `Footer` override. Starlight's own footer (the edit link and pagination),
  then, under a line (beside a sidebar, the one under the page's title:
  `--ml-fading-line` in `site.css`), the tree at about two thirds of its size with the
  `social` links and Report an issue beside it, and the license note and
  "Site built with" under them. It is in the page's colors, which change with
  the theme (`.site-credits` sets them; its lines are `--ml-color-tree` in
  `site.css`, darker on white, as in the style guide's sidebar). No water,
  wave, shapes or tree of the site's parts: the sidebar has those links. Each
  row wraps, so nothing needs a breakpoint.
- **The home page: `src/components/SiteFooter.astro`**, after
  jasonworden.com's and merfolkjs.com's footers; keep the three alike. Two
  trees (what mermaid-lint is, and the site's parts) are over the license
  note, the `social` links, Report an issue and the "Site built with" line.
  Its colors are its own, set on `.site-footer`: Starlight's change with the
  theme. The `PageFrame` override adds it after the page's content, outside
  `main`, so it is as wide as the page.
- **The wave footer is laid out by its own width** (container queries in
  rem): under 45rem one tree is over the other and the site's parts are a
  plain row of links, with no lines: a tree takes too much room there, and
  dashes between the links lead nowhere when the row wraps. A tree's branch
  lights up with its link, because it leads there (`e2e/footer.spec.ts`).
- **Shapes in the logo's colors rise once, then drift**, and the wave drifts
  into place, when the wave footer is first seen (the script in
  `SiteFooter.astro` sets `data-seen`). They are beside the column where there
  is room, between and under the trees where there is not, and beside the
  first tree on a phone; never behind text. Nothing moves under
  `prefers-reduced-motion`, and all of it is in place without JavaScript.
- After changing either footer's text, or the shapes, check every width from
  320px up, and the small one in both themes.
- `test/built-site.test.ts` checks both footers' links and which pages each is
  on; `e2e/a11y.spec.ts` covers them on each page it runs on.

## Home page

- **`index.mdx` is hand-written.** Its hero is the `Hero`
  override, which reads the title, tagline and actions from the page's `hero`
  frontmatter as Starlight's does, and the link above the headline from
  `announcement` (label, text, link), a field `src/content.config.ts` adds to
  the schema. Restart the dev server after changing that schema.
- **The headline's wavy line draws itself in on load** (`.squiggle` in
  `Hero.astro`): a wave cut out of a pink bar with a CSS mask, on a
  pseudo-element, revealed with `clip-path`. `text-decoration: underline wavy`
  can't be revealed along its length. It is the same line as
  astro-mermaid-starter's hero (`.accent` in `HomeHero.astro`); keep the two
  alike. It does not animate under `prefers-reduced-motion`. The mask is one
  image with one long path and empty space above and below the wave: a
  repeated tile breaks at every join, and a wave that touches the mask's edge
  leaves dashes along the opposite edge.
- **The logo is `packages/core/assets/favicon.svg` and stays as it is.** The
  hero's drawing reuses its colors and diagram shapes; it is not the logo.
- **The demo's findings are never typed in.** `src/home/demo-examples.ts`
  holds the broken sources and gets the findings from core's `lintMarkdown`
  and the fix from `fixText` at build time; it throws, failing the build, when
  an example stops failing or its fix stops passing.
  `test/demo-examples.test.ts` covers it.
- **The demo hides with `visibility`, never `display: none`.** Its examples,
  and each pane's broken and fixed states, share one grid cell
  (`LintDemo.astro`). That keeps the demo one height, so the page below does
  not move on a click, and keeps every diagram laid out: Mermaid measures a
  diagram in place, and one under `display: none` is drawn with no sizes.
- **The demo's examples are tabs** (`role="tablist"`, one `tabpanel` per
  example): an underlined strip, the arrow keys, Home and End move between
  them, and only the selected tab is a Tab stop.
- **The Install section's package-manager tabs look like the demo's.** They
  are Starlight's `<Tabs syncKey="pkg">`, restyled in `site.css` to the
  demo's `.tab` (font, rule, accent underline, line height), so the page has
  one tab look; only their package-manager icons are extra. Change both
  together, and check that all four still fit on a phone. Yarn's icon is
  its current logo, `public/icons/yarn.svg`, drawn as a mask over the third
  tab's `seti:yarn` (Starlight has no other): keep Yarn the third tab.
- **Below 40rem the demo is its first example only**, with no tabs or arrows
  and no raw mermaid error; the rest is CSS in `LintDemo.astro`. Keep the
  first entry of `DEMO_SOURCES` the one that reads best alone.
- **Running text's 48rem limit is a list of elements.** `site.css` caps
  the page's top-level paragraphs, lists, blockquotes and code blocks; a new
  top-level element that holds text needs adding to that rule. A list that
  is a component's layout has `not-content`, which exempts it. Docs pages need
  nothing: Starlight's `--sl-content-width` limits them.
- **The display font is Fredoka** (`@fontsource-variable/fredoka`, loaded by
  `SiteTitle.astro`, exposed as `--ml-font-display`).
- **Further reading is `PostCards.astro`**: four posts, their titles as the blog
  has them. The README lists every post. The launch post is left out here
  because the hero's announcement links it. The banners in `src/home/banners/`
  are copies of the posts' cover images in jasonworden/jasonworden.github.io.

## Style guide

- **[`/style-guide/`](https://mermaidlint.com/style-guide/) shows the pieces
  [DESIGN.md](DESIGN.md) has rules for**, drawn in a light and a dark panel with
  the site's own CSS and components. A section of DESIGN.md is a group there
  and a file in `src/style-guide/`; change both together.
  `test/built-site.test.ts` checks that the groups, the color table's tokens
  and the kinds of link match.
- **It is a plain Astro page** (`src/pages/style-guide.astro`), because the kit
  fills the window. So it has no `starlightRoute`: a component that reads it
  (`Hero`, `SiteTitle`, `Footer`) can't be a sample, and the part to show is a
  component of its own (`ButtonRow`, `Wordmark`, `FooterTree`).
- **The app around the samples is
  [`astro-lookbooklet`](https://github.com/jasonworden/lookbooklet)**: the
  sidebar, toolbar, search, panels and contrast badges. Fix those there and
  release it, not here. Its Starlight plugin stays last in Starlight's
  `plugins`, so that it reads the styles the others add.
- **The panels get their theme from that plugin.** Starlight and `site.css` set
  a page's one theme on `:root`; the plugin reads both stylesheets at build
  time and repeats their `:root` tokens on the panels. A
  new token needs nothing. A `:root[data-theme="light"] .thing` rule does not
  reach a panel, so make the color that differs a token on `:root`.
  `e2e/style-guide.spec.ts` compares the panels with a page of each theme.

## Markdown pages

- **Every page built from Markdown has a Markdown version** at its URL with
  `.md` for the last slash (`/docs/cli/` has `/docs/cli.md`), rule, group and
  API pages included. `src/pages/[...slug].md.ts` writes them from the same
  collection entry the page is built from, so nothing is converted back from
  HTML and each diagram stays its `mermaid` fence. The logic is in
  `src/page-markdown.ts`: the title, the description and, on an API page, the
  import line, then the body with its site links made absolute and pointed at
  the target's `.md`.
- **The home page, the playground and the style guide have none**: they are
  components, with no Markdown to give. `markdownPath` decides, and everything below
  follows it.
- **Three things point to them**: a `<link rel="alternate">` in the page's
  head (`src/route-data.ts`), "Copy page" and "View Markdown" under the title
  (`src/components/PageActions.astro`, from the `PageTitle` override), and the
  page lists in `/llms.txt`.
- **"Copy page" and "View Markdown" are quiet boxes on the line under the
  title**, divided as the header's are and ending where the page's column does.
  Few readers need them, so they stay small and gray. They are placed on the
  bottom edge of the title's panel, which keeps room for them
  (`--actions-height`). On a phone they are a taller row as wide as the page.
- **`/llms.txt`'s page lists are added in `src/middleware.ts`**:
  starlight-llms-txt links only its sets, and reads its options before the API
  pages exist. A page outside `docs/`, `rules/` and `api/` fails the build
  there until its folder is in `TOPICS`.
- **`public/_headers` sends `rel="canonical"`** with each `.md`, naming the
  page, so a search engine does not list the copy.
- `test/page-markdown.test.ts`, the "Markdown pages" part of
  `test/built-site.test.ts` and `e2e/page-actions.spec.ts` cover them.

## llms.txt

- **[starlight-llms-txt](https://delucis.github.io/starlight-llms-txt/)
  writes `/llms.txt`, `/llms-full.txt`, `/llms-small.txt`** and three custom
  sets under `/_llms-txt/` (Docs, Rules, Core API reference), from the same pages
  the site builds, rule and API pages included. Its options are in
  `astro.config.ts`: the API and playground are left out of the abridged set.
  There is one custom set per topic (Docs, Rules, Core API reference); the
  file name comes from the set's label, and `docs/ai-tools.md` links each by
  URL, so renaming a label breaks that page.
- **`/llms.txt` carries a hand-written part** (`LLMS_TXT_DETAILS` in
  `astro.config.ts`, the plugin's `details`): what the files hold, the MCP
  server, and a "Start here" list. `test/built-site.test.ts` fails if one of
  its links is not a built page.
- **The header's search has no box** (`header.header button[data-open-modal]`
  in `src/styles/site.css`): it fills the header from the sidebar's edge to
  the buttons, and on docs pages its icon starts where the page's text does.
  `e2e/header-divider.spec.ts` checks both.
- **On pages with no sidebar a Docs button follows the search**
  (`src/components/Search.astro`, a `Search` override): nothing else in the
  header leads to the docs there. Desktop only; the mobile menu lists Docs at
  its top.
- **The header is boxes as tall as it is**, with a line between each (all in
  `src/styles/site.css`): the search, the links (`.header-button` and
  `.icon-link`, shared by Search and SocialIcons) and the theme switch, each
  evenly padded, gray at rest and tinted under the pointer (the theme switch
  has no tint: it shows the other theme's icon, in color). Beside "On this
  page" the links end where the text does and the theme switch's box is over that column.
  Playground is in the accent color. As the window narrows npm goes first (the
  footer has it), then some padding, then the search's shortcut; labels and
  glyphs stay. On a phone the menu's bottom row keeps rounded, solid buttons.
  `e2e/header-divider.spec.ts` checks the boxes.
- **The sidebar's edge runs up through the header** (`header.header::before`
  in `src/styles/site.css`), boxing in the logo, on pages with a sidebar and
  from 50rem up only. The wordmark has to stay narrower than the sidebar;
  `e2e/header-divider.spec.ts` checks both.
- **Header button contrast is tested** (`e2e/header-contrast.spec.ts`): text
  at 4.5:1 and icons at 3:1 against the button in both themes and on hover, in
  the header and in the phone menu.
  The hover tint is quiet by choice: AA does not ask a labeled button's fill
  to stand out from the header.
- **The header has an Agents button** next to the Playground button
  (`src/components/SocialIcons.astro`), linking `/docs/agents/`, on every page
  and in the mobile menu. Their glyphs' viewBoxes are cropped to the drawing,
  so the padding is even. That page's source stays `docs/ai-tools.md`: on a
  Mac, `docs/agents.md` is also `docs/AGENTS.md`, which an agent working in
  this repo would read as rules.
- **The pages with no sidebar have their own mobile menu**: the home page,
  the playground, the 404 page, and any page added later without one
  (`src/components/Header.astro`, a `Header` override). Starlight's mobile
  menu is the sidebar, and those pages have none, so on a phone they had
  no menu and no header buttons. The override adds a ☰ button and a popover
  with the three topics and Starlight's `MobileMenuFooter`, only where the
  page has no sidebar. `e2e/mobile-menu.spec.ts` checks it at phone width.
- **On a phone, every menu pins its bottom row** (Playground, Agents, the
  theme switch) to the bottom of the pane, and the docs pages' menu shows the
  topics as a row of pills (`src/styles/site.css`). GitHub and npm are left
  out of that row: the footer on every page has them.
- **`public/_headers` adds a `Link` to `/llms.txt`, `/AGENTS.md` and
  `/skill.md`** to every response, so a tool that fetches any page can find
  them. Cloudflare Pages reads it; `astro dev` does not.
- **Its `customSelectors` drop `pre.mermaid` and `.sl-anchor-link`**, so each
  diagram comes out once, as its `mermaid` source, without the "Section
  titled" link. A selector there tests one element at a time: no combinators.
- `test/built-site.test.ts` checks the sets, a section per rule, and those
  two removals.

## Files for agents

- **`/skill.md` is `skills/mermaid-lint/SKILL.md`**, served unchanged by
  `src/pages/skill.md.ts`. Edit it there; `packages/mcp/test/skills.test.ts`
  holds it to the MCP server's tools and the CLI.
- **`/AGENTS.md` is `src/site-agents.md`**, served by `src/pages/AGENTS.md.ts`:
  how an agent should use the site. It is not called `AGENTS.md` here because
  an agent working in this repo would read it as rules for the code beside it.
- **Neither is a copy of a page.** So `/llms.txt` links them by hand
  (`LLMS_TXT_DETAILS`) and not in its page lists, `public/_headers` takes the
  `rel="canonical"` for `.md` files off them, and the docs MCP server leaves
  them out of its index (`docs-mcp/src/read-pages.ts`).
- `test/built-site.test.ts` ("Files for agents") checks all of that.

## External links

Every link to another host opens in a new tab with `rel="noopener"`.
`src/rehype-external-links.ts` does it for content; links rendered outside the
content set it themselves (the `SocialIcons` and `EditLink` overrides,
`PostCards`, the hero's `attrs` in `index.mdx`). A new component that renders an external link
must set both attributes; `test/built-site.test.ts` checks every built link.

## Playground

- **`playground.mdx` is hand-written too**; it only mounts
  `src/components/Playground.astro`. Both hand-written pages are un-ignored by
  name in `.gitignore`.
- **The linter runs in the visitor's browser** through
  `@mermaid-lint/core/browser` (`src/playground/client.ts`). The page has no
  logic of its own for judging or rewriting text: a wrong finding or layout is
  fixed in core.
- **The preview sets `securityLevel: 'strict'` on every render.** A share link
  carries someone else's diagram onto this site, and the preview shares one
  mermaid instance with whatever ran before it. Findings are inserted as
  text, never as HTML.
- **The examples are built and checked at site build**
  (`src/playground/examples.ts`): a lint example with no finding, or a format
  example already formatted, fails the build. `click-target-not-found` is left
  out because it checks the filesystem.
- **Links stay in the tab**, as everywhere on the site (`built-site.test.ts`
  rejects an internal link that opens a new one). The text, mode and config
  are kept in `sessionStorage` instead, and restored on Back or a reload; a
  fresh visit starts from the first example.
- **Share links hold the state in the URL hash** (`src/playground/share.ts`),
  with a version prefix (`s1=`). Change the encoding only by adding a version,
  so old links keep working.
- **A rewrite is reviewed before it is applied.** Fix, Format and Tidy open
  the Review tab with the changed lines; Apply writes them as one editor
  edit, so one undo restores the text.
- **The page takes the full width and the height under the header**, and
  hides Starlight's title panel off screen (the `:has(.playground)` rules in
  the component). The header link to it is in the `SocialIcons` override.
- **Controls sit in the pane they act on**: Fix, Format and Tidy (filled,
  with icons) in the Source header; the tabs, Strict and the share link in
  the Results header. Keep actions, tabs and the mode switch visually
  distinct.
- **Examples are a sidebar**, grouped as the rules index is, with a filter;
  the panel icon in its header collapses it to a narrow rail, and it starts
  collapsed below 50rem.
- **Each "i" is a button with a `role="tooltip"`** shown by CSS on hover and
  focus; Escape hides it. Explain a new control the same way.
- **The playground validates and draws with mermaid 13.** Core's browser
  entry validates with the mermaid 13 it depends on, and the preview imports
  this site's `mermaid`, pinned to the same version
  (`test/scaffold.test.ts` holds the two equal). The site's own figures are
  drawn by astro-mermaid-kit with that same `mermaid`, so what core accepts
  is what gets drawn. `astro.config.ts` keeps `@mermaid-lint/core` external
  in the prerender build, so core resolves the `mermaid` beside its own file
  and not this site's.

## Tests and CI

- `test/` (except `built-site.test.ts`) runs in `pnpm test`, in the Node matrix
  and on Windows. The kit's own tests cover its figures, runtime and palette.
- `test/built-site.test.ts` checks `dist/`: the API reference, reserved paths
  and links. It runs in CI's `quality` job after the site build, type-check and
  Cloudflare check. A new built-output check goes there; never write a test
  that builds the site itself.
- `e2e/` holds the Playwright tests (`pnpm docs-site:e2e`): the playground's,
  the mobile menu's on pages with no sidebar, the header's boxes, the
  theme switch, the sidebar's tabs and list, the header buttons' contrast,
  links and the contrast axe does not see (`links.spec.ts`), the style guide's
  panels, "Back to top",
  and `a11y.spec.ts`, which runs [axe](https://github.com/dequelabs/axe-core)
  on the home page, a docs page, a rule page, the playground and the style guide in both
  themes and fails on any violation. Its exclusions (Starlight's search
  button, Mermaid's unnamed `<svg role="img">`) are commented there; fix
  anything else it finds rather than excluding it. They run
  in CI's `quality` job after the build. They serve `dist/` with
  `e2e/serve.mjs`, so build first. `playground.spec.ts` covers the page's
  behavior, that a hostile diagram runs nothing, that a failed engine never
  reads as a pass, and that every example gets the findings in the browser
  that core's Node entry gives. A new playground behavior needs a test there.
- Look at a UI change in `pnpm docs-site:dev`: both themes and a narrow
  viewport (the mobile menu renders its own copy of the header controls).
- **Deploy only through `ci.yml`**: its `deploy docs` job calls `docs.yml` on a
  push to `main` once CI passes. Don't give `docs.yml` its own `push` trigger.
- **Nothing at the root of `dist/` as `functions/` or `_worker.js`**: Cloudflare
  Pages reserves both and silently drops them. starlight-typedoc's `functions/`
  stays under `/api/`. See
  [docs/cloudflare-docs-setup.md](../docs/cloudflare-docs-setup.md).

## Gotchas

- After changing a remark plugin or `mermaidKit()`'s options, delete
  `.astro/data-store.json` and restart the dev server: Astro's dev content
  cache is keyed on the source, not the plugins.
- `dist/`, `.astro/`, `public/repo-assets/` and the generated pages are
  ignored by Biome, typos and the dogfood run (`biome.json`, `_typos.toml`,
  `.mermaidlintrc.json`). A new generated path needs the same.
