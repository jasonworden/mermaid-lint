import type { RuleExample, RuleId } from '../rules.js';

export const generalExamples = {
  'prefer-flowchart': {
    incorrect: `graph LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'require-direction': {
    incorrect: `flowchart
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    pay --> ship[Ship order]`,
  },
  'no-experimental': {
    incorrect: `xychart-beta
    title "Orders per month"
    x-axis [jan, feb, mar]
    y-axis "Orders" 0 --> 100
    bar [40, 65, 80]`,
    correct: `xychart
    title "Orders per month"
    x-axis [jan, feb, mar]
    y-axis "Orders" 0 --> 100
    bar [40, 65, 80]`,
  },
  'frontmatter-must-be-first': {
    incorrect: `%% Pet adoption figures
---
title: Pets adopted
---
pie
    "Dogs" : 65
    "Cats" : 35`,
    correct: `---
title: Pets adopted
---
%% Pet adoption figures
pie
    "Dogs" : 65
    "Cats" : 35`,
  },
  'click-target-not-found': {
    incorrect: `flowchart LR
    cart[Cart] --> pay[Payment]
    click pay "docs/payments.md"`,
    correct: `flowchart LR
    cart[Cart] --> pay[Payment]
    click pay "https://example.com/docs/payments"`,
  },
  'direction-text-drops-line': {
    incorrect: `flowchart TB
    config[Read settings] --> layout["Set direction LR"]
    layout --> render[Render page]`,
    correct: `flowchart TB
    config[Read settings] --> layout["Set direction: LR"]
    layout --> render[Render page]`,
  },
  'keyword-case-ignored': {
    incorrect: `xychart Horizontal
    title "Signups"
    x-axis [Jan, Feb, Mar]
    y-axis "Signups" 0 --> 200
    bar [120, 180, 150]`,
    correct: `xychart horizontal
    title "Signups"
    x-axis [Jan, Feb, Mar]
    y-axis "Signups" 0 --> 200
    bar [120, 180, 150]`,
  },
  'undefined-target': {
    incorrect: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid
    note right of Payed: settled by the bank`,
    correct: `stateDiagram-v2
    [*] --> Pending
    Pending --> Paid
    note right of Paid: settled by the bank`,
  },
  'setting-replaced': {
    incorrect: `pie
    title Orders by region
    "North" : 42
    "South" : 31
    title Orders by channel`,
    correct: `pie
    title Orders by region
    "North" : 42
    "South" : 31`,
  },
  'trailing-comment-drawn': {
    incorrect: `sequenceDiagram
    Client->>Shop: placeOrder() %% retried on timeout
    Shop-->>Client: confirmation`,
    correct: `sequenceDiagram
    %% retried on timeout
    Client->>Shop: placeOrder()
    Shop-->>Client: confirmation`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
