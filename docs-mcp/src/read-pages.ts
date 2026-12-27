import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where `pnpm docs-site:build` writes the site. */
export const SITE_DIST = fileURLToPath(
  new URL('../../docs-site/dist/', import.meta.url),
);

/** Each page's Markdown version in a built site; none if it is not built. */
export function readPages(dist: string): { path: string; markdown: string }[] {
  if (!existsSync(dist)) return [];
  return readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.md'))
    .map((file) => ({
      path: `/${file.replaceAll('\\', '/')}`,
      markdown: readFileSync(join(dist, file), 'utf8'),
    }));
}
