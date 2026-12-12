import type { RuleExample, RuleId } from '../rules.js';

export const treemapExamples = {
  'treemap-zero-value': {
    incorrect: `treemap-beta
"Cloud spend"
  "Compute": 60
  "Storage": 0
  "Network": 15`,
    correct: `treemap-beta
"Cloud spend"
  "Compute": 60
  "Storage": 25
  "Network": 15`,
  },
  'treemap-no-leaves': {
    incorrect: `treemap-beta
"Cloud spend"
  "Compute"
  "Storage"`,
    correct: `treemap-beta
"Cloud spend"
  "Compute": 60
  "Storage": 25`,
  },
  'treemap-duplicate-sibling': {
    incorrect: `treemap-beta
"Cloud spend"
  "Compute": 60
  "Storage": 25
  "Compute": 15`,
    correct: `treemap-beta
"Cloud spend"
  "Compute": 60
  "Storage": 25
  "Network": 15`,
  },
  'treemap-branch-with-value': {
    incorrect: `treemap-beta
"Cloud spend"
  "Compute": 60
    "Virtual machines": 45
    "Containers": 15`,
    correct: `treemap-beta
"Cloud spend"
  "Compute"
    "Virtual machines": 45
    "Containers": 15`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
