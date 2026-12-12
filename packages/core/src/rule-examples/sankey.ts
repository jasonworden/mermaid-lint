import type { RuleExample, RuleId } from '../rules.js';

export const sankeyExamples = {
  'sankey-non-positive-value': {
    incorrect: `sankey-beta
Salary,Rent,1200
Salary,Groceries,0
Salary,Savings,600`,
    correct: `sankey-beta
Salary,Rent,1200
Salary,Groceries,400
Salary,Savings,600`,
  },
  'sankey-duplicate-link': {
    incorrect: `sankey-beta
Salary,Rent,1200
Salary,Savings,600
Salary,Rent,1200`,
    correct: `sankey-beta
Salary,Rent,1200
Salary,Savings,600`,
  },
  'sankey-self-loop': {
    incorrect: `sankey-beta
Salary,Savings,600
Savings,Savings,50
Savings,Vacation,300`,
    correct: `sankey-beta
Salary,Savings,600
Savings,Vacation,300`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
