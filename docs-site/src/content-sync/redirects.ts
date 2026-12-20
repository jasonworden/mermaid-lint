import { REMOVED_RULES } from '@mermaid-lint/core';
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

/** Where a removed rule's old page sends its readers. */
export const REMOVED_RULES_URL = '/rules/#removed-rules';

/**
 * `_redirects` rules for the pages of rules that no longer exist (core's
 * `REMOVED_RULES`): `/rules/<rule-id>/` goes to the Removed rules section of
 * the rules index, which says why the rule went and what reports its defect
 * now. From core's registry, so a rule removed later is covered too. Each
 * rule gets its path with and without the trailing slash.
 *
 * @param groups - Rule group pages that went with their last rule.
 */
export function removedRuleRedirects(
  groups: readonly string[] = REMOVED_GROUPS,
): string {
  const lines = [...Object.keys(REMOVED_RULES), ...groups].flatMap((id) => [
    `/rules/${id} ${REMOVED_RULES_URL} 301`,
    `/rules/${id}/ ${REMOVED_RULES_URL} 301`,
  ]);
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
}

/**
 * Rule group pages (`/rules/<group>/`) whose every rule was removed, so the
 * group went too: `railroad` held `railroad-duplicate-rule` alone.
 */
export const REMOVED_GROUPS: readonly string[] = ['railroad'];
