import type { RuleExample, RuleId } from '../rules.js';

export const yamlExamples = {
  'yaml-folded-line-break': {
    incorrect: `yaml
service:
  name: checkout
  summary: >
    Takes the order
    and charges the card`,
    correct: `yaml
service:
  name: checkout
  summary: >-
    Takes the order
    and charges the card`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
