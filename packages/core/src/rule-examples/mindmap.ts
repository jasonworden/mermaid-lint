import type { RuleExample, RuleId } from '../rules.js';

export const mindmapExamples = {
  'mindmap-duplicate-sibling': {
    incorrect: `mindmap
  root((Launch plan))
    Marketing
    Engineering
    Marketing`,
    correct: `mindmap
  root((Launch plan))
    Marketing
    Engineering
    Support`,
  },
  'mindmap-no-nodes': {
    incorrect: `mindmap
  %% branches go here`,
    correct: `mindmap
  root((Launch plan))
    Marketing
    Engineering`,
  },
  'mindmap-deep-nesting': {
    incorrect: `mindmap
  root((Company))
    Engineering
      Platform
        Storage
          Backups
            Retention`,
    correct: `mindmap
  root((Company))
    Engineering
      Platform
        Storage
          Backups`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
