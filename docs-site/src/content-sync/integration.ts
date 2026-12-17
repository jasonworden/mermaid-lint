import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { PAGES } from './manifest.js';
import { type ApiPage, legacyRedirects, oldApiRedirects } from './redirects.js';
import { rulePages } from './rule-pages.js';
import { syncContent } from './sync.js';

/**
 * The core API reference's symbol pages in the built site: each
 * `api/<kind>/<slug>/index.html`, with the symbol's name from its heading.
 */
function builtApiPages(apiDir: string): ApiPage[] {
  const pages: ApiPage[] = [];
  for (const kind of readdirSync(apiDir, { withFileTypes: true })) {
    if (!kind.isDirectory()) continue;
    for (const slug of readdirSync(join(apiDir, kind.name), {
      withFileTypes: true,
    })) {
      if (!slug.isDirectory()) continue;
      const html = readFileSync(
        join(apiDir, kind.name, slug.name, 'index.html'),
        'utf8',
      );
      const name = /<h1 id="_top"[^>]*>([^<]+)<\/h1>/.exec(html)?.[1];
      if (!name) {
        throw new Error(`no heading on api/${kind.name}/${slug.name}/`);
      }
      pages.push({ kind: kind.name, slug: slug.name, name });
    }
  }
  return pages;
}

/**
 * Generates the docs pages from the repo's Markdown, and one page per rule
 * from core's rule data, and writes the `_redirects` file that sends the
 * Docs topic's old URLs to `/docs/` and the old typedoc site's symbol URLs to
 * `/api/` (see redirects.ts). Paths come from Astro's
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
        options = {
          repoRoot: fileURLToPath(new URL('../', config.root)),
          outDir: `${root}src/content/docs`,
          assetsDir: `${root}public/repo-assets`,
          // From the built core, so they change only when it is rebuilt: a
          // dev server keeps the pages it started with.
          generated: await rulePages(),
        };
        const { pages, assets } = syncContent(options);
        logger.info(`generated ${pages} pages and ${assets} images`);
      },
      'astro:build:done': ({ dir }) => {
        const dist = fileURLToPath(dir);
        const docs = legacyRedirects();
        // Every top-level path the site serves or already redirects.
        const taken = new Set(
          [
            ...readdirSync(dist).map((entry) => entry.replace(/\.[^.]+$/, '')),
            ...docs.split('\n').map((line) => line.split(/[ /]/)[1] ?? ''),
          ].map((name) => name.toLowerCase()),
        );
        writeFileSync(
          join(dist, '_redirects'),
          docs + oldApiRedirects(builtApiPages(join(dist, 'api')), taken),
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
