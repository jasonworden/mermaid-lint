import type { RuleExample, RuleId } from '../rules.js';

export const journeyExamples = {
  'journey-empty-section': {
    incorrect: `journey
    title Checkout
    section Browse
      Find a product: 5: Customer
    section Pay`,
    correct: `journey
    title Checkout
    section Browse
      Find a product: 5: Customer
    section Pay
      Enter card details: 3: Customer`,
  },
  'journey-score-out-of-range': {
    incorrect: `journey
    title Checkout
    section Pay
      Enter card details: 7: Customer
      Confirm order: 4: Customer`,
    correct: `journey
    title Checkout
    section Pay
      Enter card details: 3: Customer
      Confirm order: 4: Customer`,
  },
  'journey-task-without-actor': {
    incorrect: `journey
    title Checkout
    section Pay
      Enter card details: 3
      Confirm order: 4: Customer`,
    correct: `journey
    title Checkout
    section Pay
      Enter card details: 3: Customer
      Confirm order: 4: Customer`,
  },
  'journey-no-tasks': {
    incorrect: `journey
    title Checkout`,
    correct: `journey
    title Checkout
    section Pay
      Enter card details: 3: Customer`,
  },
  'journey-extra-text': {
    incorrect: `journey
    title Checkout
    section Pay
      Enter card details: 3: Customer: Bank
      Confirm order: 4: Customer`,
    correct: `journey
    title Checkout
    section Pay
      Enter card details: 3: Customer, Bank
      Confirm order: 4: Customer`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
