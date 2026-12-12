import type { RuleExample, RuleId } from '../rules.js';

export const ishikawaExamples = {
  'ishikawa-no-causes': {
    incorrect: `ishikawa-beta
    Checkout page is slow`,
    correct: `ishikawa-beta
    Checkout page is slow
        Code
            Unindexed order query`,
  },
  'ishikawa-empty-category': {
    incorrect: `ishikawa-beta
    Checkout page is slow
        Code
            Unindexed order query
        Infrastructure`,
    correct: `ishikawa-beta
    Checkout page is slow
        Code
            Unindexed order query
        Infrastructure
            Undersized database`,
  },
  'ishikawa-deep-nesting': {
    incorrect: `ishikawa-beta
    Checkout page is slow
        Code
            Order query
                Missing index
                    Column added late
                        Migration skipped`,
    correct: `ishikawa-beta
    Checkout page is slow
        Code
            Order query
                Missing index
                    Migration skipped`,
  },
  'ishikawa-duplicate-sibling': {
    incorrect: `ishikawa-beta
    Checkout page is slow
        Code
            Unindexed order query
            Unindexed order query`,
    correct: `ishikawa-beta
    Checkout page is slow
        Code
            Unindexed order query
            Chatty payment calls`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
