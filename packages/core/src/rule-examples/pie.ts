import type { RuleExample, RuleId } from '../rules.js';

export const pieExamples = {
  'pie-duplicate-label': {
    incorrect: `pie title Pets adopted
    "Dogs" : 40
    "Cats" : 35
    "Dogs" : 25`,
    correct: `pie title Pets adopted
    "Dogs" : 65
    "Cats" : 35`,
  },
  'pie-zero-value': {
    incorrect: `pie title Pets adopted
    "Dogs" : 65
    "Cats" : 35
    "Rabbits" : 0`,
    correct: `pie title Pets adopted
    "Dogs" : 65
    "Cats" : 30
    "Rabbits" : 5`,
  },
  'pie-no-data': {
    incorrect: 'pie title Pets adopted',
    correct: `pie title Pets adopted
    "Dogs" : 65
    "Cats" : 35`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
