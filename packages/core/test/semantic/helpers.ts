import type { Block } from '../../src/extract.js';
import {
  RULE_DEFAULTS,
  RULE_METADATA,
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
// `prefer-flowchart` also firing on a `graph` fixture. `major` is the mermaid
// that validates the block: 13, bundled, unless a test of a rule that holds on
// mermaid 12 alone says otherwise.
export function only(
  b: Block,
  rule: string,
  rules?: ResolvedRules,
  major = 13,
) {
  return checkSemantics(b, rules ?? RULE_DEFAULTS, undefined, major).filter(
    (w) => w.rule === rule,
  );
}

// The same, on a block a project's mermaid 12 validates.
export function only12(b: Block, rule: string, rules?: ResolvedRules) {
  return only(b, rule, rules, 12);
}

// The same, with `rule` turned on at its default severity, as a user's `rules`
// would: for a rule that is `off` by default on mermaid 13 because mermaid 13
// reports the defect itself (`offByDefaultOn` in rules.ts), which still runs
// there when configured.
export function onlyOn(b: Block, rule: RuleId, major = 13) {
  const rules = resolveRules({
    rules: { [rule]: RULE_METADATA[rule].defaultSeverity },
  });
  return only(b, rule, rules, major);
}
