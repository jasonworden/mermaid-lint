import type { RuleExample, RuleId } from '../rules.js';

export const railroadExamples = {
  'railroad-duplicate-rule': {
    incorrect: `railroad-ebnf-beta
    title "Arithmetic"
    expression = term ( ( "+" | "-" ) term )* ;
    term = number | "(" expression ")" ;
    number = digit+ ;
    digit = "0" | "1" | "2" ;
    number = "42" ;`,
    correct: `railroad-ebnf-beta
    title "Arithmetic"
    expression = term ( ( "+" | "-" ) term )* ;
    term = number | "(" expression ")" ;
    number = digit+ ;
    digit = "0" | "1" | "2" ;`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
