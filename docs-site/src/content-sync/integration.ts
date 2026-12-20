import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { groupPages } from './group-pages.js';
import { PAGES } from './manifest.js';
import {
  legacyRedirects,
  movedPageRedirects,
  removedRuleRedirects,
} from './redirects.js';
import { rulePages } from './rule-pages.js';
import { syncContent } from './sync.js';

/**
 * Generates the docs pages from the repo's Markdown, one page per rule from
 * core's rule data, one page per rule group (core's `RULE_GROUPS`, with each
 * type's row of `docs/diagram-types.md`), and writes the `_redirects` file that sends the
 * Docs topic's old URLs to `/docs/` and each removed rule's page to the
 * Removed rules section (see redirects.ts). Paths come from Astro's
 * resolved project root rather than `import.meta.url`, which Vite changes when
 * it bundles `astro.config.ts`.
 */
export function contentSync(): AstroIntegration {
  let options: Parameters<typeof syncContent>[0];
  return {
    name: 'mermaid-lint-content-sync',
    hooks: {
      'astro:config:setup': async ({ config, logger }) => {
        const root = fileURLToPath(config.root);
        const repoRoot = fileURLToPath(new URL('../', config.root));
        options = {
          repoRoot,
          outDir: `${root}src/content/docs`,
          assetsDir: `${root}public/repo-assets`,
          // From the built core, so they change only when it is rebuilt: a
          // dev server keeps the pages it started with.
          generated: [...(await rulePages()), ...groupPages(repoRoot)],
        };
        const { pages, assets } = syncContent(options);
        logger.info(`generated ${pages} pages and ${assets} images`);
      },
      'astro:build:done': ({ dir }) => {
        writeFileSync(
          fileURLToPath(new URL('_redirects', dir)),
          legacyRedirects() + removedRuleRedirects() + movedPageRedirects(),
        );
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
