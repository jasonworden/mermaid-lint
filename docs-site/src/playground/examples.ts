// The playground's example menu, built at site build so every entry is checked
// against core: a lint example must be reported, a format example must be
// changed by the formatter. An example that stops demonstrating anything fails
// the build rather than shipping.
import {
  RULE_GROUPS,
  defaultSeverityOn,
  explainRule,
  formatText,
  lintDocument,
  resolveRules,
} from '@mermaid-lint/core';
import { DEMO_SOURCES } from '../home/demo-examples';
import type { Mode } from './share';

export interface PlaygroundExample {
  id: string;
  label: string;
  group: 'Syntax errors' | 'Formatting' | string;
  mode: Mode;
  text: string;
  /** Config JSON the example needs, when the defaults do not show it. */
  config?: string;
}

/** Valid diagrams in a layout the formatter changes. */
const FORMAT_SOURCES: Array<{ id: string; label: string; text: string }> = [
  {
    id: 'fmt-flowchart',
    label: 'Nested subgraphs',
    text: `flowchart TD
subgraph Build
compile[Compile] --> bundle[Bundle]
subgraph Checks
lint[Lint] --> test[Test]
end
bundle --> lint
end
test --> ship([Ship])
`,
  },
  {
    id: 'fmt-sequence',
    label: 'Sequence blocks',
    text: `sequenceDiagram
participant Dev
participant CI
Dev->>CI: push
loop Every commit
CI->>CI: mermaid-lint check
alt Diagrams pass
CI-->>Dev: green
else A diagram is broken
CI-->>Dev: red, with the line
end
end
`,
  },
  {
    id: 'fmt-state',
    label: 'Composite states',
    text: `stateDiagram-v2
[*] --> Draft
state Review {
[*] --> Linting
Linting --> Approved: no findings
Linting --> Draft: findings
}
Draft --> Review: open PR
Review --> [*]
`,
  },
];

/** Rules that check the filesystem, which a browser tab does not have. */
const NEEDS_FILES: readonly string[] = ['click-target-not-found'];

const DEFAULT_RULES = resolveRules();

/**
 * Every example, each one checked. Throws on the first that no longer shows
 * what its group says.
 */
export async function buildPlaygroundExamples(): Promise<PlaygroundExample[]> {
  const examples: PlaygroundExample[] = [];

  for (const source of DEMO_SOURCES) {
    examples.push({
      id: `syntax-${source.id}`,
      label: source.label,
      group: 'Syntax errors',
      mode: 'md',
      text: source.markdown,
    });
  }

  for (const source of FORMAT_SOURCES) {
    if (formatText(source.text, { path: 'a.mmd' }) === source.text) {
      throw new Error(`Format example "${source.id}" is already formatted.`);
    }
    examples.push({ ...source, group: 'Formatting', mode: 'mmd' });
  }

  for (const group of RULE_GROUPS) {
    for (const ruleId of group.ruleIds) {
      if (NEEDS_FILES.includes(ruleId)) continue;
      const { examples: pair, majors } = explainRule(ruleId);
      // The playground lints with mermaid 13, where a rule for mermaid 12
      // alone does not run.
      if (majors !== undefined && !majors.includes(13)) continue;
      // A rule that is off by default on mermaid 13 needs turning on to be
      // seen.
      const off = defaultSeverityOn(ruleId, 13) === 'off';
      examples.push({
        id: `rule-${ruleId}`,
        label: ruleId,
        group: `Rules: ${group.title}`,
        mode: 'mmd',
        text: pair.incorrect.endsWith('\n')
          ? pair.incorrect
          : `${pair.incorrect}\n`,
        config: off
          ? JSON.stringify({ rules: { [ruleId]: 'warn' } }, null, 2)
          : undefined,
      });
    }
  }

  for (const example of examples) {
    if (example.group === 'Formatting') continue;
    const config = example.config ? JSON.parse(example.config) : {};
    const path = example.mode === 'mmd' ? 'playground.mmd' : 'playground.md';
    const result = await lintDocument(
      path,
      example.text,
      {},
      config.rules ? resolveRules({ rules: config.rules }) : DEFAULT_RULES,
    );
    const found =
      result.document.length +
      result.blocks.reduce((n, b) => n + b.diagnostics.length, 0);
    if (found === 0) {
      throw new Error(`Playground example "${example.id}" has no finding.`);
    }
  }
  return examples;
}
