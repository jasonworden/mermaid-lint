/**
 * Direction tokens mermaid's flowchart grammar accepts, case-sensitively.
 *
 * mermaid rejects any other token in the direction slot (`ZZZZ`, `TB2`, the
 * lowercase spellings); `nearestDirection` in `suggest.ts` reads this set to
 * suggest the one that was meant.
 *
 * Deliberately *not* `semantic.ts`'s `DIRECTION_RE`, which omits `v ^ < >`.
 * That regex answers a style question — did the author state a conventional
 * direction — and this set answers a grammar one.
 */
export const FLOWCHART_DIRECTIONS: ReadonlySet<string> = new Set([
  'TB',
  'TD',
  'BT',
  'RL',
  'LR',
  'v',
  '^',
  '<',
  '>',
]);
