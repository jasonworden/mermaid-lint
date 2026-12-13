import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type RehypePlugin, unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import starlightSidebarTopics from 'starlight-sidebar-topics';
import starlightTypeDoc, { typeDocSidebarGroup } from 'starlight-typedoc';
import { contentSync } from './src/content-sync/integration.js';
import { sidebarTopics } from './src/content-sync/sync.js';
import { mermaidGrammar } from './src/mermaid/mermaid-grammar.mjs';
import { remarkMermaidFigures } from './src/mermaid/remark-mermaid-figures.js';
import { rehypeExternalLinks } from './src/rehype-external-links.js';
import { SIDEBAR_CURRENT_SCRIPT } from './src/sidebar-current.js';

const site = 'https://mermaidlint.com';

// The logo and favicon live with core's assets; they are served from there
// rather than moved, so the root README's <img> keeps working.
const faviconPath = '../packages/core/assets/favicon.svg';

export default defineConfig({
  site,
  vite: {
    // merman finds its WASM with `new URL(..., import.meta.url)`. Vite's
    // dependency pre-bundling moves the module and breaks that path in dev,
    // so the playground's copy is served as it is.
    optimizeDeps: { exclude: ['@mermanjs/web-analysis'] },
  },
  markdown: {
    // The remark pipeline rather than Astro's default Sätteri one, because the
    // Mermaid figures plugin is an async remark plugin (it asks mermaid.js
    // whether each diagram parses). Starlight supports both.
    processor: unified({
      remarkPlugins: [remarkMermaidFigures],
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
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/jasonworden/mermaid-lint',
        },
      ],
      plugins: [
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
        starlightTypeDoc({
          entryPoints: ['../packages/core/index.ts'],
          tsconfig: '../packages/core/tsconfig.json',
          output: 'api',
          // Open on load, like the Rules sidebar. The plugin keeps the kind
          // groups inside it (Functions, Interfaces, ...) collapsed itself.
          sidebar: { label: 'Reference', collapsed: false },
          typeDoc: { excludeInternal: true },
        }),
      ],
      // The root README ships ```gitignore fences Shiki has no grammar for.
      // Shiki's own Mermaid grammar leaves some diagram types plain, such as
      // `timeline` and `kanban`; mermaid-grammar.mjs adds them.
      expressiveCode: {
        shiki: { langs: [mermaidGrammar], langAlias: { gitignore: 'text' } },
      },
      customCss: ['./src/styles/site.css'],
      // Keeps the current page's sidebar link in view; see sidebar-current.ts.
      head: [{ tag: 'script', content: SIDEBAR_CURRENT_SCRIPT }],
      components: {
        // The default content wrapper plus the Mermaid runtime.
        // The default title, plus the package name and import line on a
        // generated API reference page.
        PageTitle: './src/components/PageTitle.astro',
        MarkdownContent: './src/components/MarkdownContent.astro',
        // The sun/moon switch from jasonworden.com and astro-mermaid-starter.
        ThemeSelect: './src/components/ThemeSelect.astro',
        // The GitHub link and "Edit page" open in a new tab, like every
        // external link in the content (rehype-external-links.ts).
        SocialIcons: './src/components/SocialIcons.astro',
        EditLink: './src/components/EditLink.astro',
        // The title as a wordmark, and the home page's hero.
        SiteTitle: './src/components/SiteTitle.astro',
        Hero: './src/components/Hero.astro',
      },
    }),
  ],
});
