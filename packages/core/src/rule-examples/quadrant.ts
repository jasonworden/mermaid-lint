import type { RuleExample, RuleId } from '../rules.js';

export const quadrantExamples = {
  'quadrant-duplicate-point': {
    incorrect: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]
    Dark mode: [0.2, 0.7]`,
    correct: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
  },
  'quadrant-no-points': {
    incorrect: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact`,
    correct: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
  },
  'quadrant-missing-x-axis': {
    incorrect: `quadrantChart
    title Feature prioritisation
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
    correct: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
  },
  'quadrant-missing-y-axis': {
    incorrect: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
    correct: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    Dark mode: [0.2, 0.7]
    Offline sync: [0.8, 0.9]`,
  },
  'quadrant-duplicate-quadrant': {
    incorrect: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    quadrant-1 Do first
    quadrant-2 Plan
    quadrant-1 Do now
    Dark mode: [0.2, 0.7]`,
    correct: `quadrantChart
    title Feature prioritisation
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    quadrant-1 Do first
    quadrant-2 Plan
    quadrant-3 Delegate
    Dark mode: [0.2, 0.7]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
