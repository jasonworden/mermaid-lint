import type { RuleExample, RuleId } from '../rules.js';

export const embeddedExamples = {
  'embedded-config-ignored': {
    incorrect: `flowchart LR
    orders[Orders] --> share
    mermaid share {
      ---
      config:
        theme: dark
        pie:
          textPosition: 0.6
      ---
      pie title Orders by channel
        "Web" : 70
        "Store" : 30
    }`,
    correct: `---
config:
  theme: dark
---
flowchart LR
    orders[Orders] --> share
    mermaid share {
      ---
      config:
        pie:
          textPosition: 0.6
      ---
      pie title Orders by channel
        "Web" : 70
        "Store" : 30
    }`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
