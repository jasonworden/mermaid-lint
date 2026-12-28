import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where `pnpm docs-site:build` writes the site. */
export const SITE_DIST = fileURLToPath(
  new URL('../../docs-site/dist/', import.meta.url),
);

/** Markdown files for agents that are not a page's version, so no page to give. */
const NOT_PAGES = new Set(['AGENTS.md', 'skill.md']);

/** Each page's Markdown version in a built site; none if it is not built. */
export function readPages(dist: string): { path: string; markdown: string }[] {
  if (!existsSync(dist)) return [];
  return readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.md') && !NOT_PAGES.has(file))
    .map((file) => ({
      path: `/${file.replaceAll('\\', '/')}`,
      markdown: readFileSync(join(dist, file), 'utf8'),
    }));
}
