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
  /** No leading or trailing slash, e.g. 'integrations/remark'. */
  slug: string;
  title: string;
  group: Group;
}

const pkg = (dir: string, title: string): PageEntry => ({
  source: `packages/${dir}/README.md`,
  slug: `integrations/${dir}`,
  title,
  group: 'Integrations',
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
    slug: 'getting-started',
    title: 'Getting started',
    group: 'Start',
  },
  doc('configuration.md', 'configuration', 'Configuration', 'Start'),
  doc(
    'project-mermaid.md',
    'configuration/project-mermaid',
    "Using your project's mermaid",
    'Start',
  ),
  {
    source: 'README.md',
    sections: ['Diagram types'],
    slug: 'diagram-types',
    title: 'Diagram types',
    group: 'Start',
  },
  doc('cli.md', 'cli', 'CLI', 'CLI'),
  doc(
    'ci-and-precommit.md',
    'cli/ci-and-precommit',
    'CI and pre-commit',
    'CLI',
  ),
  {
    source: 'README.md',
    sections: ['GitHub Actions'],
    slug: 'cli/github-action',
    title: 'GitHub Action',
    group: 'CLI',
  },
  doc('json-output.md', 'cli/json-output', 'JSON output', 'CLI'),
  doc('sarif-output.md', 'cli/sarif-output', 'SARIF output', 'CLI'),
  pkg('markdownlint', 'markdownlint'),
  pkg('remark', 'remark'),
  pkg('textlint', 'textlint'),
  pkg('prettier', 'Prettier'),
  pkg('mcp', 'MCP server'),
  pkg('vscode', 'VS Code'),
  pkg('jest', 'Jest'),
  pkg('vitest', 'Vitest'),
  doc('integrations/astro.md', 'integrations/astro', 'Astro', 'Integrations'),
  doc(
    'integrations/slidev.md',
    'integrations/slidev',
    'Slidev',
    'Integrations',
  ),
  doc('semantic-rules.md', 'rules', 'Semantic rules', 'Rules'),
  {
    source: 'README.md',
    sections: ['How it works'],
    slug: 'concepts/how-it-works',
    title: 'How it works',
    group: 'Concepts',
  },
  doc(
    'parsing-vs-linting.md',
    'concepts/parsing-vs-linting',
    'Parsing vs. linting',
    'Concepts',
  ),
  doc(
    'error-messages.md',
    'concepts/error-messages',
    'Error messages',
    'Concepts',
  ),
  doc('performance.md', 'concepts/performance', 'Performance', 'Concepts'),
  doc('node-support.md', 'concepts/node-support', 'Node support', 'Concepts'),
  doc('release-history.md', 'release-history', 'Release history', 'Project'),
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
  Configuration: 'configuration',
  CLI: 'cli',
  remark: 'integrations/remark',
  markdownlint: 'integrations/markdownlint',
  textlint: 'integrations/textlint',
  'VS Code extension': 'integrations/vscode',
  Vitest: 'integrations/vitest',
  Jest: 'integrations/jest',
  Prettier: 'integrations/prettier',
  'MCP server (AI agents)': 'integrations/mcp',
  'Semantic rules': 'rules',
  Performance: 'concepts/performance',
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
