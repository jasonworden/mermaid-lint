import type { RuleExample, RuleId } from '../rules.js';

export const requirementExamples = {
  'requirement-duplicate-name': {
    incorrect: `requirementDiagram
    requirement login_speed {
        id: 1
        text: Login completes within 2 seconds.
        risk: medium
        verifymethod: test
    }
    requirement login_speed {
        id: 2
        text: Login survives a database failover.
        risk: high
        verifymethod: demonstration
    }`,
    correct: `requirementDiagram
    requirement login_speed {
        id: 1
        text: Login completes within 2 seconds.
        risk: medium
        verifymethod: test
    }
    requirement login_failover {
        id: 2
        text: Login survives a database failover.
        risk: high
        verifymethod: demonstration
    }`,
  },
  'requirement-duplicate-id': {
    incorrect: `requirementDiagram
    requirement login_speed {
        id: 1
        text: Login completes within 2 seconds.
        risk: medium
        verifymethod: test
    }
    requirement login_failover {
        id: 1
        text: Login survives a database failover.
        risk: high
        verifymethod: demonstration
    }`,
    correct: `requirementDiagram
    requirement login_speed {
        id: 1
        text: Login completes within 2 seconds.
        risk: medium
        verifymethod: test
    }
    requirement login_failover {
        id: 2
        text: Login survives a database failover.
        risk: high
        verifymethod: demonstration
    }`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
