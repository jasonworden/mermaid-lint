import type { RuleExample, RuleId } from '../rules.js';

export const wardleyExamples = {
  'wardley-undefined-component': {
    incorrect: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    Customer -> Cup of tea
    Cup of tea -> Kettle
    Kettle -> Power`,
    correct: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    component Power [0.10, 0.90]
    Customer -> Cup of tea
    Cup of tea -> Kettle
    Kettle -> Power`,
  },
  'wardley-orphan-component': {
    incorrect: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    component Loyalty cards [0.60, 0.20]
    Customer -> Cup of tea
    Cup of tea -> Kettle`,
    correct: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    component Loyalty cards [0.60, 0.20]
    Customer -> Cup of tea
    Cup of tea -> Kettle
    Customer -> Loyalty cards`,
  },
  'wardley-no-components': {
    incorrect: `wardley-beta
    title Tea shop
    evolution Genesis -> Custom -> Product -> Commodity`,
    correct: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    Customer -> Cup of tea`,
  },
  'wardley-mixed-coordinate-scale': {
    incorrect: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [79.0, 61.0]
    component Kettle [0.43, 0.35]
    Customer -> Cup of tea
    Cup of tea -> Kettle`,
    correct: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    Customer -> Cup of tea
    Cup of tea -> Kettle`,
  },
  'wardley-duplicate-component': {
    incorrect: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    component Kettle [0.45, 0.50]
    Customer -> Cup of tea
    Cup of tea -> Kettle`,
    correct: `wardley-beta
    title Tea shop
    anchor Customer [0.95, 0.63]
    component Cup of tea [0.79, 0.61]
    component Kettle [0.43, 0.35]
    Customer -> Cup of tea
    Cup of tea -> Kettle`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
