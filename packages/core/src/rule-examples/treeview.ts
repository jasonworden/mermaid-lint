import type { RuleExample, RuleId } from '../rules.js';

export const treeviewExamples = {
  'treeview-no-nodes': {
    incorrect: `treeView-beta
    %% files go here`,
    correct: `treeView-beta
    "src"
        "index.ts"
        "utils.ts"`,
  },
  'treeview-duplicate-sibling': {
    incorrect: `treeView-beta
    "src"
        "index.ts"
        "utils.ts"
        "index.ts"`,
    correct: `treeView-beta
    "src"
        "index.ts"
        "utils.ts"
        "types.ts"`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
