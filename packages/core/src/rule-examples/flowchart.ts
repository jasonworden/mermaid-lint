import type { RuleExample, RuleId } from '../rules.js';

export const flowchartExamples = {
  'duplicate-ids': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay[Card payment] --> ship[Ship order]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> card[Card payment]
    card --> ship[Ship order]`,
  },
  'no-duplicate-edges': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]
    pay --> ship`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'no-self-loop': {
    incorrect: `flowchart LR
    queue[Order queue] --> worker[Worker]
    worker --> worker`,
    correct: `flowchart LR
    queue[Order queue] --> worker[Worker]
    worker --> done[Order packed]`,
  },
  'no-empty-labels': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[ ]
    pay --> ship[Ship order]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'no-orphan-nodes': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    audit[Audit log]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> audit[Audit log]`,
  },
  'no-duplicate-node-declarations': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay[Payment] --> ship[Ship order]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'agentflow-node-shares-flow-id': {
    incorrect: `agentflow LR
    flow review["Review"]
        lint["Lint"] --> tests["Run tests"]
    end
    review["Approve"] --> ship["Ship"]`,
    correct: `agentflow LR
    flow review["Review"]
        lint["Lint"] --> tests["Run tests"]
    end
    approve["Approve"] --> ship["Ship"]
    tests --> approve`,
  },
  'node-in-two-containers': {
    incorrect: `flowchart LR
    subgraph shop[Shop]
        cart[Cart] --> pay[Payment]
    end
    subgraph warehouse[Warehouse]
        pay
        pick[Pick] --> ship[Ship order]
    end
    pay --> pick`,
    correct: `flowchart LR
    subgraph shop[Shop]
        cart[Cart]
    end
    subgraph warehouse[Warehouse]
        pay[Payment]
        pick[Pick] --> ship[Ship order]
    end
    cart --> pay --> pick`,
  },
  'direction-ignored': {
    incorrect: `flowchart TD
    direction LR
    Cart --> Payment
    Payment --> Receipt`,
    correct: `flowchart LR
    Cart --> Payment
    Payment --> Receipt`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
