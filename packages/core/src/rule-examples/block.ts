import type { RuleExample, RuleId } from '../rules.js';

export const blockExamples = {
  'block-no-blocks': {
    incorrect: `block-beta
    columns 3`,
    correct: `block-beta
    columns 3
    api["API"] db[("Database")] cache["Cache"]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
