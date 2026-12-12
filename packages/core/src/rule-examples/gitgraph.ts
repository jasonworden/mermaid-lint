import type { RuleExample, RuleId } from '../rules.js';

export const gitgraphExamples = {
  'gitgraph-duplicate-commit-id': {
    incorrect: `gitGraph
    commit id: "init"
    branch feature
    commit id: "add-login"
    commit id: "add-login"`,
    correct: `gitGraph
    commit id: "init"
    branch feature
    commit id: "add-login"
    commit id: "fix-login"`,
  },
  'gitgraph-duplicate-tag': {
    incorrect: `gitGraph
    commit tag: "v1.0"
    commit
    commit tag: "v1.0"`,
    correct: `gitGraph
    commit tag: "v1.0"
    commit
    commit tag: "v1.1"`,
  },
  'gitgraph-no-commits': {
    incorrect: `gitGraph
    branch develop`,
    correct: `gitGraph
    commit
    branch develop
    commit`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
