import { buildDocs } from '../src/build-index.ts';

/** A small site: enough pages for a rare word to be worth more than a common one. */
export const docs = buildDocs([
  {
    path: '/docs/configuration.md',
    markdown: `# Configuration

> Every config key.

Put a \`.mermaidlintrc.json\` in the project root. \`strict\` makes warnings fail.

## Ignoring files

\`ignore\` lists the globs to leave out.
`,
  },
  {
    path: '/docs/integrations/vitest.md',
    markdown: `# Vitest

> The Vitest adapter.

Turns every diagram into a test.

## Setup

Call \`defineMermaidTests\` in a test file, and configure it with \`strict\`.

\`\`\`ts
## not a heading
defineMermaidTests({ strict: true });
\`\`\`

## Setup

A second section of the same name.
`,
  },
  {
    path: '/rules/no-self-loop.md',
    markdown: `# no-self-loop

> A node with an edge to itself.

Configure its severity in the config file.
`,
  },
  {
    path: '/api/functions/lintmarkdown.md',
    markdown: `# lintMarkdown

> **lintMarkdown**(\`path\`, \`text\`): \`Diagnostic\`[]

Lints the diagrams in a Markdown document.
`,
  },
]);
