import type { RuleExample, RuleId } from '../rules.js';

export const c4Examples = {
  'c4-duplicate-id': {
    incorrect: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    System_Ext(shop, "Payment gateway")
    Rel(customer, shop, "Buys from")`,
    correct: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    System_Ext(payments, "Payment gateway")
    Rel(customer, shop, "Buys from")`,
  },
  'c4-undefined-relationship-endpoint': {
    incorrect: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    Rel(customer, shop, "Buys from")
    Rel(shop, payments, "Charges cards via")`,
    correct: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    System_Ext(payments, "Payment gateway")
    Rel(customer, shop, "Buys from")
    Rel(shop, payments, "Charges cards via")`,
  },
  'c4-undefined-element-style': {
    incorrect: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    Rel(customer, shop, "Buys from")
    UpdateElementStyle(payments, $bgColor="grey")`,
    correct: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    Rel(customer, shop, "Buys from")
    UpdateElementStyle(shop, $bgColor="grey")`,
  },
  'c4-undefined-relationship-style-endpoint': {
    incorrect: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    Rel(customer, shop, "Buys from")
    UpdateRelStyle(customer, payments, $lineColor="red")`,
    correct: `C4Context
    title Online store
    Person(customer, "Customer")
    System(shop, "Web shop")
    Rel(customer, shop, "Buys from")
    UpdateRelStyle(customer, shop, $lineColor="red")`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
