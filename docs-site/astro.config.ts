import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

// The logo and favicon live with core's assets; they are served from there
// rather than moved, so the root README's <img> keeps working.
const faviconPath = '../packages/core/assets/favicon.svg';

export default defineConfig({
  site: 'https://docs.mermaidlint.com',
  integrations: [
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
      customCss: ['./src/styles/site.css'],
    }),
  ],
});
