import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type RehypePlugin, unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import starlightMermaid from '@merfolk-js/starlight-mermaid';
import starlightLookbook from 'astro-lookbook/starlight';
import { defineConfig } from 'astro/config';
import browserslist from 'browserslist';
import starlightLinksValidator from 'starlight-links-validator';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightSidebarTopics from 'starlight-sidebar-topics';
import starlightTypeDoc, { typeDocSidebarGroup } from 'starlight-typedoc';
import { contentSync } from './src/content-sync/integration.js';
import { sidebarTopics } from './src/content-sync/sync.js';
import { MERMAID_OPTIONS } from './src/mermaid-options.js';
import { rehypeExternalLinks } from './src/rehype-external-links.js';
import { SIDEBAR_CURRENT_SCRIPT } from './src/sidebar-current.js';

const site = 'https://mermaidlint.com';

const LLMS_TXT_DETAILS = `Every diagram in these files is its \`mermaid\` source. To lint diagrams from an agent rather than read about it, use the MCP server: \`claude mcp add mermaid-lint -- npx -y @mermaid-lint/mcp\`. How to use it, and the matching commands, are in [skill.md](${site}/skill.md); how to use this site is in [AGENTS.md](${site}/AGENTS.md). To search these docs from an agent instead of loading them, use the docs MCP server: \`claude mcp add --transport http mermaid-lint-docs https://mcp.mermaidlint.com/mcp\`.

Start here:

- [Getting started](${site}/docs/getting-started/): install and first run
- [Use with AI tools](${site}/docs/ai-tools/): the MCP server and these files
- [CLI](${site}/docs/cli/): check, fix, fmt and the flags
- [Configuration](${site}/docs/configuration/): config files, keys and rule severities
- [Semantic rules](${site}/rules/): diagrams that parse but render wrong`;

// The logo and favicon live with core's assets; they are served from there
// rather than moved, so the root README's <img> keeps working.
const faviconPath = '../packages/core/assets/favicon.svg';

export default defineConfig({
  site,
  vite: {
    build: {
      // The browser support target (`browserslist` in package.json): what
      // Vite lowers and prefixes CSS for (cssTarget follows it), and lowers
      // the code written in `<script>` blocks to. Modules those scripts
      // import are built for esnext whatever this says.
      // See docs/docs-site-browser-support.md.
      target: viteTargets(
        browserslist(undefined, { path: fileURLToPath(import.meta.url) }),
      ),
    },
    // Core finds the mermaid it validates with by resolving `mermaid` from its
    // own file. Vite would bundle a workspace package into the prerender
    // chunks, where that resolves this site's mermaid and not core's. The two
    // are pinned to one version, but left external, core loads from
    // packages/core and gives the verdicts the CLI does whatever this site
    // installs.
    environments: {
      prerender: { resolve: { external: ['@mermaid-lint/core'] } },
      ssr: { resolve: { external: ['@mermaid-lint/core'] } },
    },
  },
  markdown: {
    // The remark pipeline rather than Astro's default Sätteri one. The
    // astro-mermaid-kit integration below adds its own plugin first in this
    // list; it works on either. Starlight supports both.
    processor: unified({
      // External links open in a new tab. The cast: the plugin types only the
      // hast it reads, rather than depending on @types/hast.
      rehypePlugins: [[rehypeExternalLinks as RehypePlugin, { site }]],
      // Smartypants turns `--` in a heading into an en dash, which changes its
      // id (`check-format-json`, not GitHub's `check---format-json`) and breaks
      // every anchor the source Markdown links to. It would also mangle flags
      // in prose.
      smartypants: false,
    }),
  },
  integrations: [
    contentSync(),
    {
      name: 'mermaid-lint-favicon',
      hooks: {
        'astro:server:setup': ({ server }) => {
          server.middlewares.use('/favicon.svg', (_req, res) => {
            res.setHeader('Content-Type', 'image/svg+xml');
            res.end(readFileSync(new URL(faviconPath, import.meta.url)));
          });
        },
        'astro:build:done': ({ dir }) => {
          copyFileSync(
            new URL(faviconPath, import.meta.url),
            fileURLToPath(new URL('favicon.svg', dir)),
          );
        },
      },
    },
    starlight({
      title: 'mermaid-lint',
      logo: { src: faviconPath },
      favicon: '/favicon.svg',
      // npm first, so GitHub sits in the corner, as on merfolkjs.com.
      social: [
        {
          icon: 'npm',
          label: 'npm',
          href: 'https://www.npmjs.com/package/@mermaid-lint/cli',
        },
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/jasonworden/mermaid-lint',
        },
      ],
      plugins: [
        // Mermaid fences become figures drawn in the page's light or dark
        // colours, with a caption, an Enlarge button and the highlighted
        // source. The options are in src/mermaid-options.ts, shared with the
        // playground. The plugin also gives Expressive Code a Mermaid grammar
        // that covers the types Shiki's own leaves plain, such as `timeline`.
        starlightMermaid(MERMAID_OPTIONS),
        // Docs, Rules and the core API each get a sidebar of their own. The
        // landing page is a splash page with no sidebar, so it is in no topic.
        starlightSidebarTopics(sidebarTopics([typeDocSidebarGroup]), {
          // The playground is a full-width page with no sidebar either.
          exclude: ['/', '/playground'],
          // starlight-typedoc also writes pages its sidebar group does not
          // list (api/readme); they belong with the rest of the reference.
          topics: { api: ['/api/**/*'] },
        }),
        starlightLinksValidator(),
        // /llms.txt, /llms-full.txt and /llms-small.txt for AI tools.
        starlightLlmsTxt({
          description:
            'Validate, fix and format Mermaid diagrams in Markdown, `.mmd` and `.mermaid` files: a CLI, an MCP server, and plugins for markdownlint, remark, textlint, Prettier, Jest, Vitest and VS Code.',
          // Under the description in /llms.txt: which file to read for what,
          // and where to start. Markdown, no headings.
          details: LLMS_TXT_DETAILS,
          // The home page, then Getting started, then the rest of the guides.
          promote: ['index*', 'docs/getting-started'],
          // The rule pages, then the generated core API reference, after the
          // guides; the playground is an interactive page with no prose.
          demote: ['rules/**', 'api/**', 'playground'],
          // The abridged set keeps the guides and rules for small context
          // windows. The full set still has everything.
          exclude: ['api/**', 'playground'],
          // One set per topic. The file name comes from the label:
          // /_llms-txt/docs.txt, rules.txt and core-api-reference.txt.
          customSets: [
            {
              label: 'Docs',
              description:
                'setup, the CLI, integrations and concepts, without the rules or the API',
              paths: ['docs/**'],
            },
            {
              label: 'Rules',
              description:
                'every semantic rule, with an incorrect and a correct example',
              paths: ['rules', 'rules/**'],
            },
            {
              label: 'Core API reference',
              description:
                'the @mermaid-lint/core API, generated from its types',
              paths: ['api/**'],
            },
          ],
          customSelectors: {
            all: [
              // astro-mermaid-kit puts each diagram in the page twice: drawn
              // from `pre.mermaid`, and as highlighted source in its source
              // view. The source view comes out as a `mermaid` fence.
              'pre.mermaid',
              // The "Section titled" link beside each heading.
              '.sl-anchor-link',
            ],
          },
        }),
        starlightTypeDoc({
          entryPoints: ['../packages/core/index.ts'],
          tsconfig: '../packages/core/tsconfig.json',
          output: 'api',
          // Open on load, like the Rules sidebar. The plugin keeps the kind
          // groups inside it (Functions, Interfaces, ...) collapsed itself.
          sidebar: { label: 'Reference', collapsed: false },
          typeDoc: { excludeInternal: true },
        }),
        // Last, so that it reads the styles the others add.
        starlightLookbook(),
      ],
      // The root README ships ```gitignore fences Shiki has no grammar for.
      expressiveCode: { shiki: { langAlias: { gitignore: 'text' } } },
      customCss: ['./src/styles/site.css'],
      // Links each page's <head> to its Markdown version.
      routeMiddleware: './src/route-data.ts',
      // Keeps the current page's sidebar link in view; see sidebar-current.ts.
      head: [
        { tag: 'script', content: SIDEBAR_CURRENT_SCRIPT },
        // The share card for link previews, on every page. Starlight sets
        // twitter:card to summary_large_image but adds no image of its own.
        // public/og-card.png is drawn with merfolk-js/brand's share-card
        // layout (scripts/og.mjs) and mermaid-lint's own mark.
        {
          tag: 'meta',
          attrs: {
            property: 'og:image',
            content: 'https://mermaidlint.com/og-card.png',
          },
        },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:alt',
            content: 'mermaid-lint: Stop shipping broken diagrams',
          },
        },
      ],
      components: {
        // The default header, plus a mobile menu on the pages with no
        // sidebar (the home page and the playground).
        Header: './src/components/Header.astro',
        // The default search, plus a Docs link joined to it on the pages
        // with no sidebar.
        Search: './src/components/Search.astro',
        // The default title, plus the package name and import line on a
        // generated API reference page.
        PageTitle: './src/components/PageTitle.astro',
        // The sun/moon switch from jasonworden.com and astro-mermaid-starter.
        ThemeSelect: './src/components/ThemeSelect.astro',
        // The GitHub link and "Edit page" open in a new tab, like every
        // external link in the content (rehype-external-links.ts).
        SocialIcons: './src/components/SocialIcons.astro',
        EditLink: './src/components/EditLink.astro',
        // The title as a wordmark, and the home page's hero.
        SiteTitle: './src/components/SiteTitle.astro',
        Hero: './src/components/Hero.astro',
        // The default footer, plus a small version of the home page's on
        // every other page.
        Footer: './src/components/Footer.astro',
        // The default frame, plus the home page's footer under a wave.
        PageFrame: './src/components/PageFrame.astro',
      },
    }),
  ],
});

// Browserslist names browsers `safari 26.2`; Vite wants `safari26.2`, the
// oldest version of each browser it knows. Android Chrome and Firefox are left
// out: their desktop versions cover them.
function viteTargets(browsers: string[]) {
  const names: Record<string, string> = {
    chrome: 'chrome',
    edge: 'edge',
    firefox: 'firefox',
    safari: 'safari',
    ios_saf: 'ios',
  };
  const oldest = new Map<string, string>();
  for (const entry of browsers) {
    // A range such as `ios_saf 26.6-26.7` starts at its first version.
    const [, browser = '', version = ''] = /^(\S+) ([\d.]+)/.exec(entry) ?? [];
    const name = names[browser];
    if (!name) continue;
    const current = oldest.get(name);
    if (
      !current ||
      version.localeCompare(current, 'en', { numeric: true }) < 0
    ) {
      oldest.set(name, version);
    }
  }
  return [...oldest].map(([name, version]) => `${name}${version}`);
}
