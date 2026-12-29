import type { RuleExample, RuleId } from '../rules.js';

export const blockExamples = {
  'block-no-blocks': {
    incorrect: `block-beta
    columns 3`,
    correct: `block-beta
    columns 3
    api["API"] db[("Database")] cache["Cache"]`,
  },
  'block-labelled-edge-start': {
    incorrect: `block-beta
  columns 2
  api["API"] db[("Database")]
  api <-- "queries" --> db`,
    correct: `block-beta
  columns 2
  api["API"] db[("Database")]
  api -- "queries" --> db`,
  },
  'block-duplicate-block': {
    incorrect: `block
    columns 3
    Web API Web`,
    correct: `block
    columns 3
    Web API Mobile`,
  },
  'block-stray-node': {
    incorrect: `block
  columns 3
  api["API"] space db[("Database")]
  api -->|queries| db`,
    correct: `block
  columns 3
  api["API"] space db[("Database")]
  api -- "queries" --> db`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
