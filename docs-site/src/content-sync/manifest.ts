export const GROUPS = [
  'Start',
  'CLI',
  'Integrations',
  'Rules',
  'Concepts',
  'Project',
  'API',
] as const;
export type Group = (typeof GROUPS)[number];

export interface PageEntry {
  /** Repo-relative POSIX path. */
  source: string;
  /** Exact `##` heading texts, in page order; omit for the whole file. */
  sections?: string[];
  /** No leading or trailing slash, e.g. 'docs/integrations/remark'. */
  slug: string;
  title: string;
  group: Group;
  /** A badge beside the sidebar link, e.g. 'Beta' for a prerelease feature. */
  badge?: string;
}

const pkg = (dir: string, title: string, badge?: string): PageEntry => ({
  source: `packages/${dir}/README.md`,
  slug: `docs/integrations/${dir}`,
  title,
  group: 'Integrations',
  ...(badge ? { badge } : {}),
});

const doc = (
  file: string,
  slug: string,
  title: string,
  group: Group,
): PageEntry => ({ source: `docs/${file}`, slug, title, group });

/** Array order is sidebar order within a group. */
export const PAGES: PageEntry[] = [
  {
    source: 'README.md',
    sections: ['Quick start', 'Why mermaid-lint'],
    slug: 'docs/getting-started',
    title: 'Getting started',
    group: 'Start',
  },
  doc('configuration.md', 'docs/configuration', 'Configuration', 'Start'),
  doc(
    'mermaid-version.md',
    'docs/configuration/mermaid-version',
    'Matching your mermaid version',
    'Start',
  ),
  {
    ...doc(
      'mermaid-13.md',
      'docs/configuration/mermaid-13',
      'mermaid 13',
      'Start',
    ),
    badge: 'Beta',
  },
  doc('diagram-types.md', 'docs/diagram-types', 'Diagram types', 'Start'),
  doc('ai-tools.md', 'docs/ai-tools', 'Use with AI tools', 'Start'),
  doc('cli.md', 'docs/cli', 'CLI', 'CLI'),
  doc(
    'ci-and-precommit.md',
    'docs/cli/ci-and-precommit',
    'CI and pre-commit',
    'CLI',
  ),
  {
    source: 'README.md',
    sections: ['GitHub Actions'],
    slug: 'docs/cli/github-action',
    title: 'GitHub Action',
    group: 'CLI',
  },
  doc('json-output.md', 'docs/cli/json-output', 'JSON output', 'CLI'),
  doc('sarif-output.md', 'docs/cli/sarif-output', 'SARIF output', 'CLI'),
  pkg('markdownlint', 'markdownlint'),
  pkg('remark', 'remark'),
  pkg('textlint', 'textlint'),
  pkg('eslint', 'ESLint', 'Beta'),
  pkg('prettier', 'Prettier'),
  pkg('mcp', 'MCP server'),
  pkg('vscode', 'VS Code'),
  pkg('jest', 'Jest'),
  pkg('vitest', 'Vitest'),
  doc(
    'integrations/astro.md',
    'docs/integrations/astro',
    'Astro',
    'Integrations',
  ),
  doc(
    'integrations/slidev.md',
    'docs/integrations/slidev',
    'Slidev',
    'Integrations',
  ),
  doc('semantic-rules.md', 'rules', 'Semantic rules', 'Rules'),
  {
    source: 'README.md',
    sections: ['How it works'],
    slug: 'docs/concepts/how-it-works',
    title: 'How it works',
    group: 'Concepts',
  },
  doc(
    'parsing-vs-linting.md',
    'docs/concepts/parsing-vs-linting',
    'Parsing vs. linting',
    'Concepts',
  ),
  doc(
    'error-messages.md',
    'docs/concepts/error-messages',
    'Error messages',
    'Concepts',
  ),
  doc(
    'eslint-plugin-design.md',
    'docs/concepts/eslint-plugin-design',
    'ESLint plugin design',
    'Concepts',
  ),
  doc('performance.md', 'docs/concepts/performance', 'Performance', 'Concepts'),
  doc(
    'node-support.md',
    'docs/concepts/node-support',
    'Node support',
    'Concepts',
  ),
  doc(
    'release-history.md',
    'docs/release-history',
    'Release history',
    'Project',
  ),
  // The API group's overview. starlight-typedoc generates the reference pages
  // under api/, which it owns, so this page lives outside that folder.
  {
    source: 'packages/core/README.md',
    slug: 'api',
    title: '@mermaid-lint/core',
    group: 'API',
  },
];

/** Root README `##` heading text → slug ('' is the landing page). */
export const README_ALIASES: Record<string, string> = {
  Packages: '',
  Configuration: 'docs/configuration',
  CLI: 'docs/cli',
  Integrations: '',
  'Diagram types': 'docs/diagram-types',
  'Semantic rules': 'rules',
  Performance: 'docs/concepts/performance',
};

/** Root README `##` headings that are on no page. */
export const README_EXCLUDED: string[] = ['Further reading', 'Development'];

/** Repo-relative files deliberately off the site. */
export const EXCLUDED_SOURCES: string[] = [
  'docs/cloudflare-docs-setup.md',
  'docs/package-manager.md',
  'docs/integrations/README.md',
  'docs/integrations/AGENTS.md',
  'packages/cli/README.md',
];
