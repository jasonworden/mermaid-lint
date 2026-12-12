import type { RuleExample, RuleId } from '../rules.js';

export const radarExamples = {
  'radar-no-curves': {
    incorrect: `radar-beta
  title Team skills
  axis design, backend, frontend, testing`,
    correct: `radar-beta
  title Team skills
  axis design, backend, frontend, testing
  curve alice{4, 2, 3, 5}`,
  },
  'radar-curve-length-mismatch': {
    incorrect: `radar-beta
  title Team skills
  axis design, backend, frontend, testing
  curve alice{4, 2, 3}`,
    correct: `radar-beta
  title Team skills
  axis design, backend, frontend, testing
  curve alice{4, 2, 3, 5}`,
  },
  'radar-duplicate-axis': {
    incorrect: `radar-beta
  title Team skills
  axis design, backend, frontend, design
  curve alice{4, 2, 3, 5}`,
    correct: `radar-beta
  title Team skills
  axis design, backend, frontend, testing
  curve alice{4, 2, 3, 5}`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
