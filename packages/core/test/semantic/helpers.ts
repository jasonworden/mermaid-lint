import type { Block } from '../../src/extract.js';
import {
  RULE_DEFAULTS,
  type ResolvedRules,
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
