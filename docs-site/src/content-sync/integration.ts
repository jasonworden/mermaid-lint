import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { PAGES } from './manifest.js';
import { syncContent } from './sync.js';

/**
 * Generates the docs pages from the repo's Markdown. Paths come from Astro's
 * resolved project root rather than `import.meta.url`, which Vite changes when
 * it bundles `astro.config.ts`.
 */
export function contentSync(): AstroIntegration {
  let options: Parameters<typeof syncContent>[0];
  return {
    name: 'mermaid-lint-content-sync',
    hooks: {
      'astro:config:setup': ({ config, logger }) => {
        const root = fileURLToPath(config.root);
        options = {
          repoRoot: fileURLToPath(new URL('../', config.root)),
          outDir: `${root}src/content/docs`,
          assetsDir: `${root}public/repo-assets`,
        };
        const { pages, assets } = syncContent(options);
        logger.info(`generated ${pages} pages and ${assets} images`);
      },
      'astro:server:setup': ({ server, logger }) => {
        const sources = new Set(
          PAGES.map((p) => `${options.repoRoot}${p.source}`),
        );
        const normalize = (path: string) => path.replaceAll('\\', '/');
        const watched = new Set([...sources].map(normalize));
        server.watcher.add([...sources]);
        const regenerate = (path: string) => {
          if (!watched.has(normalize(path))) return;
          try {
            syncContent(options);
            logger.info(`regenerated pages after a change to ${path}`);
          } catch (error) {
            // A half-edited source must not take the dev server down.
            logger.error(
              error instanceof Error ? error.message : String(error),
            );
          }
        };
        for (const event of ['change', 'add', 'unlink'] as const) {
          server.watcher.on(event, regenerate);
        }
      },
    },
  };
}
