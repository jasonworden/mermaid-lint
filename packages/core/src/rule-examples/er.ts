import type { RuleExample, RuleId } from '../rules.js';

export const erExamples = {
  'er-duplicate-attribute': {
    incorrect: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER {
        int id PK
        date placed_at
        date placed_at
    }`,
    correct: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER {
        int id PK
        date placed_at
        date shipped_at
    }`,
  },
  'er-duplicate-entity': {
    incorrect: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
        int id PK
        string name
    }
    CUSTOMER {
        string email
    }`,
    correct: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
        int id PK
        string name
        string email
    }`,
  },
  'er-standalone-entity': {
    incorrect: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    COUNTRY {
        string code PK
        string name
    }`,
    correct: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    COUNTRY ||--o{ CUSTOMER : "lives in"
    COUNTRY {
        string code PK
        string name
    }`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
