import type { RuleExample, RuleId } from '../rules.js';

export const stateExamples = {
  'state-duplicate-state': {
    incorrect: `stateDiagram-v2
    state "Awaiting payment" as Pending
    state "Payment pending" as Pending
    [*] --> Pending
    Pending --> Paid`,
    correct: `stateDiagram-v2
    state "Awaiting payment" as Pending
    [*] --> Pending
    Pending --> Paid`,
  },
  'state-duplicate-transition': {
    incorrect: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid: pay
    Paid --> Shipped
    Pending --> Paid: pay`,
    correct: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid: pay
    Paid --> Shipped`,
  },
  'state-empty-composite': {
    incorrect: `stateDiagram-v2
    [*] --> Checkout
    state Checkout {
    }
    Checkout --> [*]`,
    correct: `stateDiagram-v2
    [*] --> Checkout
    state Checkout {
        [*] --> Address
        Address --> Payment
    }
    Checkout --> [*]`,
  },
  'state-self-transition': {
    incorrect: `stateDiagram-v2
    [*] --> Pending
    Pending --> Pending: retry
    Pending --> Paid`,
    correct: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid`,
  },
  'state-truncated-text': {
    incorrect: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid
    note right of Pending:awaiting card`,
    correct: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid
    note right of Pending: awaiting card`,
  },
  'state-semicolon': {
    incorrect: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid: card accepted; receipt sent
    Paid --> [*]`,
    correct: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid: card accepted#59; receipt sent
    Paid --> [*]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
