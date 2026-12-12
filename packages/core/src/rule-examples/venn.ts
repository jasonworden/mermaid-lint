import type { RuleExample, RuleId } from '../rules.js';

export const vennExamples = {
  'venn-duplicate-set': {
    incorrect: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  set Frontend["Designers"]
  union Frontend, Backend["Full stack"]`,
    correct: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  set Design["Designers"]
  union Frontend, Backend["Full stack"]`,
  },
  'venn-non-positive-size': {
    incorrect: `venn-beta
  set Frontend["Frontend developers"]: 0
  set Backend["Backend developers"]: 10
  union Frontend, Backend["Full stack"]`,
    correct: `venn-beta
  set Frontend["Frontend developers"]: 8
  set Backend["Backend developers"]: 10
  union Frontend, Backend["Full stack"]`,
  },
  'venn-single-set': {
    incorrect: `venn-beta
  set Frontend["Frontend developers"]`,
    correct: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Backend["Full stack"]`,
  },
  'venn-self-union': {
    incorrect: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Frontend["Full stack"]`,
    correct: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Backend["Full stack"]`,
  },
  'venn-no-sets': {
    incorrect: `venn-beta
  %% sets go here`,
    correct: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Backend["Full stack"]`,
  },
  'venn-duplicate-union': {
    incorrect: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Backend["Full stack"]
  union Backend, Frontend["Generalists"]`,
    correct: `venn-beta
  set Frontend["Frontend developers"]
  set Backend["Backend developers"]
  union Frontend, Backend["Full stack"]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
