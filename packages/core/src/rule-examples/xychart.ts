import type { RuleExample, RuleId } from '../rules.js';

export const xychartExamples = {
  'xychart-missing-x-axis': {
    incorrect: `xychart-beta
    title "Monthly revenue"
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100, 4200]`,
    correct: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100, 4200]`,
  },
  'xychart-missing-y-axis': {
    incorrect: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    bar [1500, 2300, 3100, 4200]`,
    correct: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100, 4200]`,
  },
  'xychart-no-series': {
    incorrect: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000`,
    correct: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100, 4200]`,
  },
  'xychart-series-length-mismatch': {
    incorrect: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100]`,
    correct: `xychart-beta
    title "Monthly revenue"
    x-axis [jan, feb, mar, apr]
    y-axis "Revenue (USD)" 0 --> 5000
    bar [1500, 2300, 3100, 4200]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
