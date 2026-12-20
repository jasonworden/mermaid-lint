import { describe, expect, it } from 'vitest';
import { DIAGRAM_TYPE_INFO } from '../../src/explain/diagram-types.js';
import { lintDocument } from '../../src/markdown-adapter.js';
import { RULE_EXAMPLES } from '../../src/rule-examples/index.js';
import {
  ALL_RULE_IDS,
  RULE_METADATA,
  type RuleId,
  defaultSeverityOn,
  resolveRules,
} from '../../src/rules.js';
import { detectDiagramType } from '../../src/type-detect.js';
import { MERMAID_12 } from '../helpers/legacy.js';

// mermaid 13 documents each experimental type's plain keyword (`treemap`,
// `venn`, ...) as its keyword, with `-beta` an alias. The rules are written
// against the `-beta` spellings; this holds that they see the plain ones too.

/** `-beta` keyword -> its plain alias, from DIAGRAM_TYPE_INFO. */
const PLAIN = new Map(
  DIAGRAM_TYPE_INFO.filter(
    (i) => !i.keyword.endsWith('-beta') && i.type.endsWith('-beta'),
  ).map((i) => [`${i.keyword}-beta`, i.keyword]),
);

function onlyRule(ruleId: RuleId) {
  const severity = defaultSeverityOn(ruleId, 13);
  return resolveRules({
    rules: Object.fromEntries(
      ALL_RULE_IDS.map((id) => [
        id,
        id !== ruleId ? 'off' : severity === 'off' ? 'warn' : severity,
      ]),
    ),
  });
}

async function fired(
  ruleId: RuleId,
  source: string,
  major: 12 | 13 = 13,
): Promise<boolean> {
  const { blocks } = await lintDocument(
    'example.mmd',
    `${source}\n`,
    major === 12 ? { mermaid: MERMAID_12 } : {},
    onlyRule(ruleId),
  );
  return blocks.some((b) => b.diagnostics.some((d) => d.ruleId === ruleId));
}

/** Each rule whose incorrect example opens with a `-beta` keyword that has a plain alias, with that example rewritten to the plain keyword. */
const CASES = Object.entries(RULE_EXAMPLES).flatMap(([id, example]) => {
  const keyword = detectDiagramType(example.incorrect).replace(/:$/, '');
  const plain = PLAIN.get(keyword);
  if (plain === undefined || id === 'no-experimental') return [];
  return [
    {
      id: id as RuleId,
      keyword,
      plain,
      source: example.incorrect.replace(keyword, plain),
    },
  ];
});

describe('rules on a keyword written without -beta', () => {
  it('covers every rule-bearing type with a plain keyword', () => {
    expect(
      [...new Set(CASES.map((c) => c.plain))].sort(),
    ).toMatchInlineSnapshot(`
      [
        "architecture",
        "ishikawa",
        "packet",
        "radar",
        "railroad-ebnf",
        "sankey",
        "treeView",
        "treemap",
        "venn",
        "wardley",
        "xychart",
      ]
    `);
  });

  // A rule that runs on mermaid 12 alone is checked there, where only the
  // plain keywords 12 accepts (sankey, packet, xychart, ...) get it.
  it.each(CASES)('$id fires on `$plain`', async (c) => {
    const major = RULE_METADATA[c.id].majors?.includes(13) === false ? 12 : 13;
    expect(await fired(c.id, c.source, major)).toBe(true);
    expect(await fired(c.id, example(c.id), major)).toBe(true);
  });

  it('on mermaid 12, leaves a plain keyword 12 rejects as written', async () => {
    const venn = 'venn\n  set A\n  set A';
    expect(await fired('venn-duplicate-set', venn, 12)).toBe(false);
    expect(await fired('venn-duplicate-set', venn, 13)).toBe(true);
  });

  it('runs on an embedded diagram written without -beta', async () => {
    const host =
      'flowchart TD\n  t["Tree"]\n  mermaid inner {\n    treeView\n  }';
    expect(await fired('treeview-no-nodes', host)).toBe(true);
  });

  it('reads embedded diagrams in a `swimlane` host', async () => {
    const host =
      'swimlane LR\n  subgraph s [S]\n    a[A]\n  end\n  mermaid inner {\n    treeView\n  }';
    expect(await fired('treeview-no-nodes', host)).toBe(true);
  });

  it('runs the type-set rules on `usecase` and `cynefin` too', async () => {
    // Neither has rules of its own; `require-acc-title` keys on a set of
    // types that names their `-beta` spellings.
    for (const body of [
      'usecase\n  actor Customer\n  Customer --> Checkout',
      'cynefin\n  complex\n    "x"',
    ]) {
      expect(await fired('require-acc-title', body), body).toBe(true);
      expect(
        await fired('require-acc-title', body.replace(/^\w+/, '$&-beta')),
        body,
      ).toBe(true);
    }
  });

  it('flags the -beta spelling as experimental, and not the plain one', async () => {
    expect(await fired('no-experimental', 'treemap-beta\n"A": 1')).toBe(true);
    expect(await fired('no-experimental', 'treemap\n"A": 1')).toBe(false);
    expect(await fired('no-experimental', 'radar-beta:\n  axis a')).toBe(true);
  });
});

function example(id: RuleId): string {
  return RULE_EXAMPLES[id].incorrect;
}
