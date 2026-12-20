import type { RuleExample, RuleId } from '../rules.js';

export const eventmodelingExamples = {
  'eventmodeling-invalid-flow': {
    incorrect: `eventmodeling
    tf 01 ui CartScreen
    tf 02 cmd PlaceOrder ->> 01
    tf 03 evt OrderPlaced ->> 01`,
    correct: `eventmodeling
    tf 01 ui CartScreen
    tf 02 cmd PlaceOrder ->> 01
    tf 03 evt OrderPlaced ->> 02`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
