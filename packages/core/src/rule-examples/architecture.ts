import type { RuleExample, RuleId } from '../rules.js';

export const architectureExamples = {
  'architecture-no-elements': {
    incorrect: `architecture-beta
    %% services go here`,
    correct: `architecture-beta
    service api(server)[API]
    service db(database)[Database]
    api:R -- L:db`,
  },
  'architecture-no-edges': {
    incorrect: `architecture-beta
    service api(server)[API]
    service db(database)[Database]`,
    correct: `architecture-beta
    service api(server)[API]
    service db(database)[Database]
    api:R -- L:db`,
  },
  'architecture-duplicate-edge': {
    incorrect: `architecture-beta
    service api(server)[API]
    service db(database)[Database]
    api:R -- L:db
    api:R -- L:db`,
    correct: `architecture-beta
    service api(server)[API]
    service db(database)[Database]
    api:R -- L:db`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
