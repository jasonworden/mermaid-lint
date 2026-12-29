import type { RuleExample, RuleId } from '../rules.js';

export const classExamples = {
  'class-duplicate-class': {
    incorrect: `classDiagram
    class Order {
        +int id
    }
    class Customer
    class Order
    Customer --> Order`,
    correct: `classDiagram
    class Order {
        +int id
    }
    class Customer
    Customer --> Order`,
  },
  'no-duplicate-methods': {
    incorrect: `classDiagram
    class Order {
        +int id
        +total() float
        +total() float
    }`,
    correct: `classDiagram
    class Order {
        +int id
        +total() float
        +applyDiscount(code) float
    }`,
  },
  'class-bare-name': {
    incorrect: `classDiagram
    class Order
    Invoice`,
    correct: `classDiagram
    class Order
    class Invoice`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
