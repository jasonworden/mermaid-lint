// The home page demo (components/LintDemo.astro): a broken diagram, what
// mermaid-lint says about it, and the fixed diagram. Nothing here is written
// by hand except the broken sources: the findings come from core's
// `lintMarkdown` and the fix from core's `fixText`, at build time, so the page
// shows what the CLI would print for the same file.
import { type Diagnostic, fixText, lintMarkdown } from '@mermaid-lint/core';

/** One example's source: a Markdown file holding one broken diagram. */
export interface DemoSource {
  id: string;
  /** The tab's label. */
  label: string;
  /** The Markdown file, one broken `mermaid` fence in it. */
  markdown: string;
  /**
   * The corrected file, for a defect `--fix` does not repair. Left out when
   * `fixText` fixes the file itself.
   */
  fixedByHand?: string;
}

/** A finding, in the parts the CLI's text report prints. */
export interface DemoFinding {
  /** `README.md:7:8` */
  location: string;
  line: number;
  message: string;
  /** The CLI's "did you mean:" line. */
  suggestion?: string;
  /** mermaid.js's own error, which a renderer shows in place of the diagram. */
  raw?: string;
}

export interface DemoExample {
  id: string;
  label: string;
  file: string;
  /** True when `mermaid-lint --fix` repairs it; false when a person has to. */
  fixable: boolean;
  broken: { lines: string[]; findings: DemoFinding[] };
  fixed: {
    lines: string[];
    /** 1-indexed lines that differ from the broken file. */
    changedLines: number[];
    /** The fixed diagram's source, for the renderer. */
    diagram: string;
  };
}

export const DEMO_FILE = 'README.md';

const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\``;

export const DEMO_SOURCES: DemoSource[] = [
  {
    id: 'arrow',
    label: 'A short arrow',
    markdown: `## How a change ships

${fence(`flowchart LR
  Write[Write Markdown] --> Lint{mermaid-lint}
  Lint -->|valid| Ship([Ship the docs])
  Lint ->|broken| Fix[Fix the diagram]
  Fix --> Lint`)}
`,
  },
  {
    id: 'colon',
    label: 'A missing colon',
    markdown: `## What CI does

${fence(`sequenceDiagram
  participant Dev
  participant CI
  participant Reader
  Dev->>CI: push README.md
  CI->>CI run mermaid-lint
  CI-->>Dev: 1 diagram failed
  Dev->>CI: push the fix
  CI->>Reader: publish the docs`)}
`,
  },
  {
    id: 'pie',
    label: "One --fix can't repair",
    markdown: `## Where diagrams break

${fence(`pie title Where diagrams break
  "Arrows" : 45
  "Quotes" 30
  "Keywords" : 25`)}
`,
    fixedByHand: `## Where diagrams break

${fence(`pie title Where diagrams break
  "Arrows" : 45
  "Quotes" : 30
  "Keywords" : 25`)}
`,
  },
];

function toFinding(d: Diagnostic): DemoFinding {
  return {
    location: `${DEMO_FILE}:${d.line}:${d.column}`,
    line: d.line,
    // As the CLI's text report prints a multi-line message.
    message: d.message.replace(/\s*\n\s*/g, ' | '),
    suggestion: d.suggestion,
    raw: d.raw,
  };
}

/** The lines of `text`, without the empty one after a final newline. */
const linesOf = (text: string) => text.replace(/\n$/, '').split('\n');

/**
 * Lint and fix one source. Throws when the example no longer demonstrates
 * anything: the broken file passes, or the fixed one still fails.
 */
export async function buildDemoExample(
  source: DemoSource,
): Promise<DemoExample> {
  const found = await lintMarkdown(DEMO_FILE, source.markdown);
  if (found.length === 0) {
    throw new Error(`Demo example "${source.id}" has no finding to show.`);
  }
  const autoFixed = fixText(source.markdown);
  const fixable = autoFixed !== source.markdown;
  const fixedText = fixable ? autoFixed : source.fixedByHand;
  if (fixedText === undefined) {
    throw new Error(
      `Demo example "${source.id}" is not fixed by --fix and has no fixedByHand.`,
    );
  }
  const left = await lintMarkdown(DEMO_FILE, fixedText);
  if (left.length > 0) {
    throw new Error(
      `Demo example "${source.id}" still fails when fixed: ${left[0].message}`,
    );
  }
  const brokenLines = linesOf(source.markdown);
  const fixedLines = linesOf(fixedText);
  const open = fixedLines.indexOf('```mermaid');
  const close = fixedLines.indexOf('```', open + 1);
  return {
    id: source.id,
    label: source.label,
    file: DEMO_FILE,
    fixable,
    broken: { lines: brokenLines, findings: found.map(toFinding) },
    fixed: {
      lines: fixedLines,
      changedLines: fixedLines.flatMap((line, i) =>
        line === brokenLines[i] ? [] : [i + 1],
      ),
      diagram: fixedLines.slice(open + 1, close).join('\n'),
    },
  };
}

export async function buildDemoExamples(): Promise<DemoExample[]> {
  const examples: DemoExample[] = [];
  // One at a time: each lint can load mermaid.js's parser for the diagram's type.
  for (const source of DEMO_SOURCES) {
    examples.push(await buildDemoExample(source));
  }
  return examples;
}
