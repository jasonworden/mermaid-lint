import type { Block } from '../../src/extract.js';
import {
  type ResolvedRules,
  RULE_DEFAULTS,
  type RuleId,
  resolveRules,
} from '../../src/rules.js';
import { checkSemantics } from '../../src/semantic/index.js';

// A whole-file `.mmd` block, so body lines and file lines coincide: a rule's
// `line` and any line it cites in its message are then the same number, and
// these stay pure rule-logic tests. The body→file mapping that makes the two
// diverge inside a Markdown fence belongs to the adapter, and is covered by
// "line citations in messages" in markdown-adapter.test.ts (#137).
export function block(body: string, type = 'flowchart'): Block {
  return { path: 'test.mmd', line: 1, col: 1, body, type };
}

// Focus a single rule's findings — `checkSemantics` runs every rule, so the
// duplicate-id tests below filter to that rule to stay isolated from, e.g.,
// `prefer-flowchart` also firing on a `graph` fixture.
export function only(b: Block, rule: string, rules?: ResolvedRules) {
  return checkSemantics(b, rules ?? RULE_DEFAULTS).filter(
    (w) => w.rule === rule,
  );
}

// Ids outside ASCII. mermaid reads `可见的世界A`, `ノード`, `узел` or `café`
// as one id in a flowchart, a state diagram, a sequence diagram, a class
// diagram, an ER diagram, C4, a block diagram, a gantt chart and a mindmap
// ("ids outside ASCII" in `mermaid-behavior.test.ts` pins that), so the
// scanners must too: a `\w` pattern takes the ASCII part of such a name for
// the whole id, which invents a finding where two names share that part and
// misses one where the whole name repeats.

/** A name in each script, with ASCII at the end, the start and the middle. */
export const SCRIPT_NAMES = [
  '可见的世界A',
  'A世界',
  '世A界',
  'ノード',
  '노드',
  'узел',
  'café',
  'über',
  'niñez',
  'αβγ',
];

/**
 * Two names that share their ASCII part, which is all an ASCII-only scanner
 * reads of the first: [the name, the id such a scanner takes it for].
 */
export const LOOKALIKE_NAMES: [string, string][] = [
  ['可见的世界A', 'A'],
  ['A世界', 'A'],
  ['niñez', 'ez'],
  ['caféB', 'B'],
  ['узелA', 'A'],
];

const on = (rule: RuleId) => resolveRules({ rules: { [rule]: 'warn' } });

/** One rule on and the rest off, to time a rule by itself. */
export const alone = (rule: RuleId) =>
  resolveRules({
    rules: Object.fromEntries(
      Object.keys(RULE_DEFAULTS).map((id) => [
        id,
        id === rule ? 'warn' : 'off',
      ]),
    ),
  });

/** The lines one rule reports for a body, with the rule turned on. */
export function ruleLines(body: string, type: string, rule: RuleId): number[] {
  return only(block(body, type), rule, on(rule)).map((w) => w.line ?? 0);
}

/** The messages one rule reports for a body, with the rule turned on. */
export function ruleMessages(
  body: string,
  type: string,
  rule: RuleId,
): string[] {
  return only(block(body, type), rule, on(rule)).map((w) => w.message);
}

/**
 * The least time one measurement of `timeGrowth` takes. A shorter one is at
 * the mercy of any hiccup: a scan that takes 0.04ms once failed a release.
 */
const MIN_SAMPLE_MS = 1;

/**
 * How many times longer `work` takes on an input `factor` times the size of
 * the `size` one: about `factor` for a linear scan, `factor` squared for a
 * quadratic one.
 *
 * A linear-time test asserts this rather than a limit in milliseconds, which
 * a slow shared runner misses on code that has not changed: a CI leg once
 * took 507ms against a 500ms limit for a scan that takes 40ms on a laptop.
 * Both sizes are timed on the same machine in the same moment, so its speed
 * cancels out. Each time is the best of several runs, taken in turns, since
 * noise (a GC pause, a busy neighbor) only ever adds time.
 *
 * `input` builds the input outside the timing. A run may be short: it is
 * repeated until it takes long enough to time, as often for both sizes, so a
 * slow scan still runs once. Pick a `size` large enough that the scan, and not
 * a fixed cost, is most of what `work` does.
 */
export function timeGrowth<T>(
  input: (size: number) => T,
  work: (input: T) => void,
  size: number,
  factor = 8,
): number {
  const small = input(size);
  const large = input(size * factor);
  let repeats = 1;
  const time = (value: T) => {
    const start = performance.now();
    for (let i = 0; i < repeats; i++) work(value);
    return performance.now() - start;
  };
  // Not timed: the first run pays for compiling the code under test.
  work(small);
  // The better of two, or one hiccup would end this too early.
  while (Math.min(time(small), time(small)) < MIN_SAMPLE_MS) repeats *= 2;

  let bestSmall = Number.POSITIVE_INFINITY;
  let bestLarge = Number.POSITIVE_INFINITY;
  const started = performance.now();
  for (let round = 0; round < 5; round++) {
    bestSmall = Math.min(bestSmall, time(small));
    bestLarge = Math.min(bestLarge, time(large));
    // A regression makes each round slow, and one round already shows it:
    // stop there, so the test reports the growth instead of timing out.
    if (performance.now() - started > 5_000) break;
  }
  return bestLarge / bestSmall;
}

/**
 * The growth `timeGrowth` must stay under for a scan to count as linear:
 * midway, as a ratio, between linear growth (`factor`) and quadratic
 * (`factor` squared). At the default factor of 8 that is about 22.6, so a
 * linear scan has to be measured 2.8 times too slow to fail, and a quadratic
 * one 2.8 times too fast to pass.
 */
export function superlinearGrowth(factor = 8): number {
  return factor ** 1.5;
}
