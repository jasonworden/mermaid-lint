import type { RuleExample, RuleId } from '../rules.js';

export const timelineExamples = {
  'timeline-empty-section': {
    incorrect: `timeline
    title Product history
    section Early days
        2019 : Prototype built
    section Growth`,
    correct: `timeline
    title Product history
    section Early days
        2019 : Prototype built
    section Growth
        2021 : Public launch`,
  },
  'timeline-empty-event': {
    incorrect: `timeline
    title Product history
        2019 : Prototype built :
        2021 : Public launch`,
    correct: `timeline
    title Product history
        2019 : Prototype built
        2021 : Public launch`,
  },
  'timeline-no-entries': {
    incorrect: `timeline
    title Product history`,
    correct: `timeline
    title Product history
        2019 : Prototype built
        2021 : Public launch`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
