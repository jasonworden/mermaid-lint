import type { RuleExample, RuleId } from '../rules.js';

export const accessibilityExamples = {
  'require-acc-title': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
    correct: `flowchart LR
    accTitle: Checkout flow
    accDescr: A cart is paid for and then shipped.
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'low-contrast-style': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    classDef highlight fill:#ffd54f,color:#ffffff
    class pay highlight`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    classDef highlight fill:#ffd54f,color:#1a1a1a
    class pay highlight`,
  },
  'unclosed-acc-descr': {
    incorrect: `flowchart LR
    accDescr {
      A cart is paid for and then shipped.
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
    correct: `flowchart LR
    accDescr {
      A cart is paid for and then shipped.
    }
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
