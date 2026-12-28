import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDocs } from '../src/build-index.ts';
import { findPage, pageText, SITE, searchDocs } from '../src/docs.ts';
import { readPages, SITE_DIST } from '../src/read-pages.ts';

// The search over the real docs. Like docs-site/test/built-site.test.ts, it
// needs `pnpm docs-site:build`, skips without it, and runs in CI's quality job.
const sources = readPages(SITE_DIST);

describe.skipIf(sources.length === 0)('the built docs', () => {
  const docs = sources.length > 0 ? buildDocs(sources) : undefined;
  if (!docs) return;

  // Each question, and the pages that answer it: one must be in the top 3.
  it.each<[question: string, ...pages: string[]]>([
    ...[
      ['vitest', 'vitest'],
      ['jest', 'jest'],
      ['markdownlint', 'markdownlint'],
      ['textlint', 'textlint'],
      ['remark', 'remark'],
      ['ESLint', 'eslint'],
      ['Prettier', 'prettier'],
      ['Astro', 'astro'],
      ['Slidev', 'slidev'],
      ['VS Code', 'vscode'],
    ].map(([tool, page]): [string, string] => [
      `how do I configure mermaid-lint for ${tool}`,
      `/docs/integrations/${page}.md`,
    ]),
    [
      'configure mermaid-lint for GitHub Actions',
      '/docs/cli/ci-and-precommit.md',
      '/docs/cli/github-action.md',
    ],
    ['pre-commit hook', '/docs/cli/ci-and-precommit.md'],
    ['how do I ignore a rule', '/rules.md', '/docs/configuration.md'],
    ['suppress a warning on one line', '/rules.md'],
    ['turn off a rule in the config', '/docs/configuration.md', '/rules.md'],
    ['which diagram types are supported', '/docs/diagram-types.md'],
    ['which node versions are supported', '/docs/concepts/node-support.md'],
    ['project on mermaid 12', '/docs/configuration/mermaid-version.md'],
    ['json output format', '/docs/cli/json-output.md'],
    ['sarif', '/docs/cli/sarif-output.md'],
    ['no-self-loop', '/rules/no-self-loop.md'],
    ['duplicate node ids', '/rules/duplicate-ids.md'],
    ['lintMarkdown', '/api/functions/lintmarkdown.md'],
  ])('answers "%s"', (question, ...pages) => {
    const top = searchDocs(docs, question, 3).map((result) => result.path);
    expect(top.filter((path) => pages.includes(path))).not.toEqual([]);
  });

  it('gives back every page whole', () => {
    for (const { path, markdown } of sources) {
      const page = findPage(docs, `${SITE}${path.replace(/\.md$/, '/')}`);
      expect(page && pageText(docs, page), path).toBe(markdown);
    }
  });

  it('links only to sections the site has', () => {
    const missing = docs.sections.flatMap(({ page, anchor }) => {
      const path = docs.pages[page]?.path ?? '';
      const file = join(SITE_DIST, path.replace(/\.md$/, ''), 'index.html');
      if (!existsSync(file)) return [file];
      const html = readFileSync(file, 'utf8');
      return !anchor || html.includes(`id="${anchor}"`)
        ? []
        : [`${path}#${anchor}`];
    });
    expect(missing).toEqual([]);
  });

  it('knows the pages the server tells clients to start from', () => {
    const server = readFileSync(
      new URL('../src/server.ts', import.meta.url),
      'utf8',
    );
    const named = server.match(/\/(?:docs\/[\w/-]+|rules)\.md/g) ?? [];
    expect(named.length).toBeGreaterThan(3);
    for (const path of named) expect(findPage(docs, path), path).toBeDefined();
  });
});
