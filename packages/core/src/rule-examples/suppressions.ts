import type { RuleExample, RuleId } from '../rules.js';

export const suppressionsExamples = {
  'suppression-unknown-rule': {
    incorrect: `flowchart LR
    queue[Order queue] --> worker[Worker]
    %% mermaid-lint-disable-next-line no-self-lop: retries are intentional
    worker --> worker`,
    correct: `flowchart LR
    queue[Order queue] --> worker[Worker]
    %% mermaid-lint-disable-next-line no-self-loop: retries are intentional
    worker --> worker`,
  },
  'suppression-unused': {
    incorrect: `flowchart LR
    queue[Order queue] --> worker[Worker]
    %% mermaid-lint-disable-next-line no-self-loop: retries are intentional
    worker --> done[Order packed]`,
    correct: `flowchart LR
    queue[Order queue] --> worker[Worker]
    worker --> done[Order packed]`,
  },
  'suppression-malformed': {
    incorrect: `flowchart LR
    queue[Order queue] --> worker[Worker]
    %% mermaid-lint-disable-next-line no-self-loop
    worker --> worker`,
    correct: `flowchart LR
    queue[Order queue] --> worker[Worker]
    %% mermaid-lint-disable-next-line no-self-loop: retries are intentional
    worker --> worker`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
