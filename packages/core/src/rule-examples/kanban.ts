import type { RuleExample, RuleId } from '../rules.js';

export const kanbanExamples = {
  'kanban-duplicate-column': {
    incorrect: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
    t2[Review the PR]
  todo[Done]
    t3[Ship the release]`,
    correct: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
    t2[Review the PR]
  done[Done]
    t3[Ship the release]`,
  },
  'kanban-duplicate-task-id': {
    incorrect: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
    t1[Review the PR]`,
    correct: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
    t2[Review the PR]`,
  },
  'kanban-empty-column': {
    incorrect: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
  done[Done]
    t2[Ship the release]`,
    correct: `kanban
  todo[To Do]
    t1[Write the docs]
  doing[In Progress]
    t3[Review the PR]
  done[Done]
    t2[Ship the release]`,
  },
  'kanban-no-columns': {
    incorrect: `kanban
  %% columns go here`,
    correct: `kanban
  todo[To Do]
    t1[Write the docs]
  done[Done]
    t2[Ship the release]`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
