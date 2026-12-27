/**
 * What the footers link: the home page's (SiteFooter.astro) and the small
 * one on every other page (Footer.astro). The style guide's own takes only
 * `newIssue`.
 */

export const author = {
  name: 'Jason Worden',
  href: 'https://jasonworden.com/',
} as const;

/**
 * A wrong verdict is the report a linter most needs, so each footer links the
 * bug form (.github/ISSUE_TEMPLATE/bug_report.yml).
 */
export const newIssue =
  'https://github.com/jasonworden/mermaid-lint/issues/new?template=bug_report.yml';

/**
 * What this site is made with. Astro comes with Starlight, and Mermaid and the
 * lightbox with astro-mermaid-kit, so the line stays short.
 */
export const builtWith = [
  ['Starlight', 'https://starlight.astro.build'],
  ['astro-mermaid-kit', 'https://merfolk-astro.jasonworden.com'],
] as const;
