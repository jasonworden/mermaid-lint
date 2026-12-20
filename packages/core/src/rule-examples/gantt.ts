import type { RuleExample, RuleId } from '../rules.js';

export const ganttExamples = {
  'gantt-duplicate-task-id': {
    incorrect: `gantt
    dateFormat YYYY-MM-DD
    section Launch
    Write copy :copy, 2026-03-01, 5d
    Design page :copy, 2026-03-01, 7d
    Publish :after copy, 2d`,
    correct: `gantt
    dateFormat YYYY-MM-DD
    section Launch
    Write copy :copy, 2026-03-01, 5d
    Design page :design, 2026-03-01, 7d
    Publish :after design, 2d`,
  },
  'gantt-undefined-dependency': {
    incorrect: `gantt
    dateFormat YYYY-MM-DD
    section Launch
    Write copy :copy, 2026-03-01, 5d
    Publish :after review, 2d`,
    correct: `gantt
    dateFormat YYYY-MM-DD
    section Launch
    Write copy :copy, 2026-03-01, 5d
    Publish :after copy, 2d`,
  },
  'gantt-empty-section': {
    incorrect: `gantt
    dateFormat YYYY-MM-DD
    section Build
    Write copy :copy, 2026-03-01, 5d
    section Launch`,
    correct: `gantt
    dateFormat YYYY-MM-DD
    section Build
    Write copy :copy, 2026-03-01, 5d
    section Launch
    Publish :after copy, 2d`,
  },
  'gantt-ignored-exclude': {
    incorrect: `gantt
    dateFormat YYYY-MM-DD
    excludes weekend
    section Build
    Write copy :copy, 2026-03-05, 5d`,
    correct: `gantt
    dateFormat YYYY-MM-DD
    excludes weekends
    section Build
    Write copy :copy, 2026-03-05, 5d`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
