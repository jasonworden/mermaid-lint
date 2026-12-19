import type { RuleExample, RuleId } from '../rules.js';

export const zenumlExamples = {
  'zenuml-late-alias': {
    incorrect: `zenuml
    title Checkout
    Client->Shop: placeOrder()
    Shop as "Web shop"
    Shop->Bank: charge()`,
    correct: `zenuml
    title Checkout
    Shop as "Web shop"
    Client->Shop: placeOrder()
    Shop->Bank: charge()`,
  },
  'zenuml-empty-group': {
    incorrect: `zenuml
    group Storefront {
      Client
      Shop
    }
    group Backend {
    }
    Client->Shop: placeOrder()`,
    correct: `zenuml
    group Storefront {
      Client
      Shop
    }
    group Backend {
      Bank
    }
    Client->Shop: placeOrder()
    Shop->Bank: charge()`,
  },
  'zenuml-redeclared-participant': {
    incorrect: `zenuml
    title Checkout
    @Actor Client
    Shop as Storefront
    Shop as WebShop
    Client->Shop: placeOrder()`,
    correct: `zenuml
    title Checkout
    @Actor Client
    Shop as WebShop
    Client->Shop: placeOrder()`,
  },
  'zenuml-participant-in-two-groups': {
    incorrect: `zenuml
    group Storefront { Client Shop }
    group Backend { Shop Bank }
    Client->Shop: placeOrder()
    Shop->Bank: charge()`,
    correct: `zenuml
    group Storefront { Client Shop }
    group Backend { Bank }
    Client->Shop: placeOrder()
    Shop->Bank: charge()`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
