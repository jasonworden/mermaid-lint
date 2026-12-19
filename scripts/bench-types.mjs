#!/usr/bin/env node
// Times the CLI per diagram type, on the default pipeline (the bundled
// mermaid 13). The benchmark in bench-semantic.mjs covers flowcharts only;
// this one shows how the cost differs by type. With `--render`, each cell
// times the CLI with and without the render check (`--render`).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SIZES = [10, 1000];
const RUNS = 9;
const RENDER = process.argv.includes('--render');
/** The CLI flags each cell is timed with: one run each, side by side. */
const VARIANTS = RENDER ? [[], ['--render']] : [[]];

const DIAGRAMS = {
  flowchart: (i) =>
    `flowchart LR\n  A${i}[Start] --> B${i}{Check}\n  B${i} -->|yes| C${i}[Done]\n  B${i} -->|no| A${i}`,
  sequenceDiagram: (i) =>
    `sequenceDiagram\n  participant A${i}\n  participant B${i}\n  A${i}->>B${i}: hello\n  B${i}-->>A${i}: hi`,
  'stateDiagram-v2': (i) =>
    `stateDiagram-v2\n  [*] --> Idle${i}\n  Idle${i} --> Busy${i}: start\n  Busy${i} --> [*]`,
  erDiagram: (i) =>
    `erDiagram\n  CUSTOMER${i} ||--o{ ORDER${i} : places\n  ORDER${i} ||--|{ ITEM${i} : contains`,
  gantt: (i) =>
    `gantt\n  title Plan ${i}\n  dateFormat YYYY-MM-DD\n  section A\n  Task ${i} :a${i}, 2024-01-01, 3d`,
  pie: (i) => `pie title Pets ${i}\n  "Dogs" : 386\n  "Cats" : 85`,
  'treeView-beta': (i) =>
    `treeView-beta\nsrc${i}/\n├── index.ts\n└── README.md`,
  classDiagram: (i) =>
    `classDiagram\n  Animal${i} <|-- Duck${i}\n  class Animal${i} {\n    +String name\n    +makeSound() void\n  }`,
  mindmap: (i) => `mindmap\n  root((P${i}))\n    A\n    B`,
};

// A plausible docs mix: mostly flowchart and sequence, one class diagram in ten.
const MIXED_WITH_CLASS = [
  'flowchart',
  'sequenceDiagram',
  'flowchart',
  'classDiagram',
  'sequenceDiagram',
  'stateDiagram-v2',
  'flowchart',
  'erDiagram',
  'sequenceDiagram',
  'pie',
];
const MIXED_NO_CLASS = MIXED_WITH_CLASS.map((t) =>
  t === 'classDiagram' ? 'gantt' : t,
);

const ROWS = [
  ...Object.keys(DIAGRAMS).map((type) => [type, [type]]),
  ['mixed, no class', MIXED_NO_CLASS],
  ['mixed, 10% class', MIXED_WITH_CLASS],
];

function makeFile(count, types) {
  return Array.from({ length: count }, (_, i) => {
    const body = DIAGRAMS[types[i % types.length]](i);
    return `\`\`\`mermaid\n${body}\n\`\`\``;
  }).join('\n\n');
}

function median(values) {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

const mermaidLintBin = new URL('../packages/cli/dist/cli.js', import.meta.url)
  .pathname;

if (!existsSync(mermaidLintBin)) {
  console.error(
    `Error: dist/cli.js not found. Run "pnpm build" first.\n  Expected: ${mermaidLintBin}`,
  );
  process.exit(1);
}

console.log(
  `\nmermaid-lint per-type benchmark (median of ${RUNS} runs${RENDER ? '; without / with --render' : ''})\n`,
);
console.log(
  `${'Type'.padEnd(18)} ${SIZES.map((s) => `${s} diagrams`.padEnd(RENDER ? 20 : 16)).join(' ')}`,
);
console.log('-'.repeat(18 + SIZES.length * (RENDER ? 21 : 17)));

const tmp = mkdtempSync(join(tmpdir(), 'mermaid-bench-types-'));
try {
  for (const [label, types] of ROWS) {
    const cells = SIZES.map((size) => {
      const file = join(tmp, 'bench.md');
      writeFileSync(file, makeFile(size, types));
      const medians = VARIANTS.map((flags) => {
        const times = [];
        for (let run = 0; run < RUNS; run++) {
          const start = performance.now();
          const r = spawnSync(
            process.execPath,
            [mermaidLintBin, ...flags, file],
            { cwd: tmp, encoding: 'utf8' },
          );
          times.push(performance.now() - start);
          if (r.status !== 0) {
            throw new Error(`${label}: expected a clean run\n${r.stdout}`);
          }
        }
        return `${median(times).toFixed(0)} ms`;
      });
      return medians.join(' / ').padEnd(RENDER ? 20 : 16);
    });
    console.log(`${label.padEnd(18)} ${cells.join(' ')}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log();
