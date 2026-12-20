import type { RuleExample, RuleId } from '../rules.js';

export const sequenceExamples = {
  'no-activate-without-deactivate': {
    incorrect: `sequenceDiagram
    participant Client
    participant API
    Client->>API: GET /orders
    activate API
    API-->>Client: 200 OK`,
    correct: `sequenceDiagram
    participant Client
    participant API
    Client->>API: GET /orders
    activate API
    API-->>Client: 200 OK
    deactivate API`,
  },
  'prefer-explicit-participants': {
    incorrect: `sequenceDiagram
    participant Client
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
    correct: `sequenceDiagram
    participant Client
    participant API
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
  },
  'sequence-duplicate-participant': {
    incorrect: `sequenceDiagram
    participant Client
    participant API
    participant Client
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
    correct: `sequenceDiagram
    participant Client
    participant API
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
  },
  'sequence-link-label-cut': {
    incorrect: `sequenceDiagram
    participant API
    link API: Runbook https://example.com/runbook
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
    correct: `sequenceDiagram
    participant API
    link API: Runbook @ https://example.com/runbook
    Client->>API: GET /orders
    API-->>Client: 200 OK`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
