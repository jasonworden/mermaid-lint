import { PAGES, type PageEntry } from './manifest.js';

/** The Docs topic's pages live under this folder; Rules and Core API do not. */
const DOCS_PREFIX = 'docs/';

/**
 * Cloudflare Pages `_redirects` rules for the URLs the Docs topic had before
 * it moved under `/docs/`, such as `/cli/json-output/` → `/docs/cli/json-output/`.
 *
 * Rules per old top-level folder, from the manifest, so a page added later is
 * covered too: a splat for everything below it (which also matches the
 * trailing slash), and the bare path when the folder is itself a page.
 * `/docs/` opens on the Docs topic's first page.
 */
export function legacyRedirects(pages: PageEntry[] = PAGES): string {
  const docsPages = pages.filter((p) => p.slug.startsWith(DOCS_PREFIX));
  const folders = [
    ...new Set(
      docsPages.map((p) => p.slug.slice(DOCS_PREFIX.length).split('/')[0]),
    ),
  ];
  const first = docsPages[0];
  const lines = first
    ? [`/docs /${first.slug}/ 301`, `/docs/ /${first.slug}/ 301`]
    : [];
  const slugs = new Set(docsPages.map((p) => p.slug));
  for (const folder of folders) {
    // `/concepts` was never a page, so it is left to 404 as before.
    if (slugs.has(`${DOCS_PREFIX}${folder}`)) {
      lines.push(`/${folder} /docs/${folder}/ 301`);
    }
    lines.push(`/${folder}/* /docs/${folder}/:splat 301`);
  }
  return `${lines.join('\n')}\n`;
}

/** One page of the core API reference as the build wrote it. */
export interface ApiPage {
  /** The typedoc kind folder, such as `functions` or `interfaces`. */
  kind: string;
  /** The page's folder, starlight-typedoc's lowercased symbol name. */
  slug: string;
  /** The symbol's own name, as its page heading shows it. */
  name: string;
}

/** The old typedoc site's pages that listed symbols rather than one symbol. */
const OLD_API_INDEXES = ['modules', 'hierarchy'];

/**
 * `_redirects` rules for the core API reference's URLs from before #352,
 * when `docs.mermaidlint.com` was typedoc output with the `structure` router:
 * each exported symbol at the root, as `/<Name>.html`, which Cloudflare also
 * served as `/<Name>`. The `mermaidlint-redirect` Worker sends that host to
 * the apex keeping the path, so these rules finish the move to `/api/`.
 *
 * `taken` holds the site's own top-level paths, lowercased: a symbol that
 * shares one (in any case) gets no rule, so a redirect can never shadow a
 * page.
 */
export function oldApiRedirects(
  pages: ApiPage[],
  taken: ReadonlySet<string>,
): string {
  const lines: string[] = [];
  const add = (name: string, to: string) => {
    if (taken.has(name.toLowerCase())) return;
    lines.push(`/${name} ${to} 301`, `/${name}.html ${to} 301`);
  };
  for (const index of OLD_API_INDEXES) add(index, '/api/');
  for (const page of pages) add(page.name, `/api/${page.kind}/${page.slug}/`);
  return lines.length ? `${lines.join('\n')}\n` : '';
}
