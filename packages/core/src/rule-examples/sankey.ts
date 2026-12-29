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
  'sankey-empty-node': {
    incorrect: `sankey-beta
Salary,Rent,1200
Salary, ,400
Salary,Savings,600`,
    correct: `sankey-beta
Salary,Rent,1200
Salary,Groceries,400
Salary,Savings,600`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
