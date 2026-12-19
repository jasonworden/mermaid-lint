import type { RuleExample, RuleId } from '../rules.js';

export const mermaidExamples = {
  'mermaid-warnings': {
    incorrect: `flowchart LR
    cart[Cart] --> checkout[Checkout]
    style pay fill:#cfc`,
    correct: `flowchart LR
    cart[Cart] --> checkout[Checkout]
    style checkout fill:#cfc`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
