import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import { contentSync } from './src/content-sync/integration.js';
import { sidebar } from './src/content-sync/sync.js';

// The logo and favicon live with core's assets; they are served from there
// rather than moved, so the root README's <img> keeps working.
const faviconPath = '../packages/core/assets/favicon.svg';

export default defineConfig({
  site: 'https://docs.mermaidlint.com',
  // Smartypants turns `--` in a heading into an en dash, which changes its id
  // (`check-format-json`, not GitHub's `check---format-json`) and breaks every
  // anchor the source Markdown links to. It would also mangle flags in prose.
  markdown: { smartypants: false },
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
      sidebar: sidebar(),
      plugins: [starlightLinksValidator()],
      // The root README ships ```gitignore fences Shiki has no grammar for.
      expressiveCode: { shiki: { langAlias: { gitignore: 'text' } } },
      customCss: ['./src/styles/site.css'],
    }),
  ],
});
