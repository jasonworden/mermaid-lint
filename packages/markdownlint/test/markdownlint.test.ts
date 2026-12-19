import { basename } from 'node:path';
import { applyFixes } from 'markdownlint';
import type { LintResults, Rule } from 'markdownlint';
import { lint } from 'markdownlint/promise';
import { describe, expect, it, vi } from 'vitest';

// Spy on core's validator so the perf test can assert the shared validation runs
// once per document regardless of how many rules are registered. The spy still
// delegates to the real implementation, so every other test exercises real
// validation. (vi.mock is hoisted above the index import below.)
vi.mock('@mermaid-lint/core', async (importActual) => {
  const actual = await importActual<typeof import('@mermaid-lint/core')>();
  return { ...actual, lintMarkdown: vi.fn(actual.lintMarkdown) };
});

import { lintMarkdown } from '@mermaid-lint/core';
import {
  makeMermaid12Project,
  makeMermaidProject,
} from '../../core/test/helpers/mermaid-project.js';
import mermaidRules, { all, recommended, rules } from '../index.js';

/** Build a markdownlint config that enables exactly the given rules by name. */
function enable(ruleList: Rule[], extra: Record<string, unknown> = {}) {
  const config: Record<string, unknown> = { default: false };
  for (const rule of ruleList)
    for (const name of rule.names) config[name] = true;
  return { ...config, ...extra };
}

function lintWith(
  content: string,
  ruleList: Rule[],
  extra: Record<string, unknown> = {},
): Promise<LintResults> {
  return lint({
    strings: { 'test.md': content },
    customRules: ruleList,
    config: enable(ruleList, extra),
  });
}

/** The set of rule names that produced an error for test.md. */
function firedNames(result: LintResults): Set<string> {
  const names = new Set<string>();
  for (const err of result['test.md']) {
    for (const name of err.ruleNames ?? []) names.add(name);
  }
  return names;
}

const VALID = '```mermaid\nflowchart LR\n  A --> B\n```\n';
const PARSE_ERROR = '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
const SELF_LOOP = '```mermaid\nflowchart LR\n  A --> A\n```\n';
const GRAPH_KEYWORD = '```mermaid\ngraph LR\n  A --> B\n```\n';
const ORPHAN = '```mermaid\nflowchart LR\n  A --> B\n  C[Hi]\n```\n';
const DUP_IDS =
  '```mermaid\nflowchart LR\n  A[One] --> B\n  A[Two] --> C\n```\n';
// Self-loop on A plus an orphan node C — triggers two distinct rules.
const SELF_LOOP_AND_ORPHAN =
  '```mermaid\nflowchart LR\n  A --> A\n  C[Hi]\n```\n';

describe('@mermaid-lint/markdownlint exports', () => {
  it('default export is the recommended bundle', () => {
    expect(mermaidRules).toBe(recommended);
  });

  it('recommended excludes the off-by-default rules; all includes them', () => {
    const recNames = new Set(recommended.flatMap((r) => r.names));
    const allNames = new Set(all.flatMap((r) => r.names));
    expect(recNames.has('mermaid-no-orphan-nodes')).toBe(false);
    expect(recNames.has('mermaid-prefer-explicit-participants')).toBe(false);
    expect(allNames.has('mermaid-no-orphan-nodes')).toBe(true);
    expect(allNames.has('mermaid-prefer-explicit-participants')).toBe(true);
  });

  it('rule names mirror core rule ids, with mermaid-syntax for parsing', () => {
    expect(rules.syntax.names).toContain('mermaid-syntax');
    expect(rules['no-self-loop'].names).toContain('mermaid-no-self-loop');
    expect(rules.syntax.tags).toEqual(['mermaid-diagram', 'code']);
    expect(typeof rules['no-self-loop'].description).toBe('string');
  });
});

describe('@mermaid-lint/markdownlint — mermaid-warnings', () => {
  // mermaid 13 warns about a `style` naming a node that does not exist, and
  // no rule of mermaid-lint's own reports it.
  const UNKNOWN_STYLE =
    '```mermaid\nflowchart LR\n  A --> B\n  style pay fill:#f00\n```\n';
  // A pie label used twice: mermaid 13 warns (PIE_DUPLICATE_SLICE), and so
  // does mermaid-lint's own `pie-duplicate-label`.
  const DUPLICATE_SLICE =
    '```mermaid\npie\n  "Dogs" : 40\n  "Cats" : 30\n  "Dogs" : 25\n```\n';

  it('is named mermaid-warnings, an exception to mermaid-<rule-id>', () => {
    expect(rules['mermaid-warnings'].names).toEqual(['mermaid-warnings']);
    const names = all.flatMap((r) => r.names);
    expect(names).toContain('mermaid-warnings');
    expect(names).not.toContain('mermaid-mermaid-warnings');
    expect(recommended.flatMap((r) => r.names)).toContain('mermaid-warnings');
  });

  it('reports a mermaid warning when registered as mermaid-warnings', async () => {
    const result = await lintWith(UNKNOWN_STYLE, [rules['mermaid-warnings']]);
    expect(firedNames(result)).toEqual(new Set(['mermaid-warnings']));
    expect(result['test.md'][0].errorDetail).toBe(
      'STYLE_UNKNOWN_NODE: Style applied to unknown node "pay". This may indicate a typo. The node will be created automatically.',
    );
  });

  // markdownlint's rules are a fixed list: `mermaid-warnings` reports every
  // mermaid 13 warning code (`mermaid/<CODE>`), the code leading the detail,
  // and no other rule reports one.
  it('reports each code as mermaid-warnings, once per occurrence, the code first', async () => {
    const twoBadValues = '```mermaid\nsankey-beta\n\nA,B,abc\nB,C,xyz\n```\n';
    const result = await lintWith(twoBadValues, [...all]);
    const warnings = result['test.md'].filter((e) =>
      e.ruleNames.includes('mermaid-warnings'),
    );
    expect(warnings.map((e) => [e.lineNumber, e.errorDetail])).toEqual([
      [
        4,
        'SANKEY_INVALID_VALUE: The value "abc" of the link from "A" to "B" is not a number: it counts as 0.',
      ],
      [
        5,
        'SANKEY_INVALID_VALUE: The value "xyz" of the link from "B" to "C" is not a number: it counts as 0.',
      ],
    ]);
    expect(
      result['test.md'].filter((e) => e.ruleNames.includes('mermaid-syntax')),
    ).toEqual([]);
  });

  it('writes each related location into the detail, as (line N: ...)', async () => {
    const venn =
      '```mermaid\nvenn-beta\n  set A\n  set B\n  union A,B\n  union A,B\n  set A\n```\n';
    const result = await lintWith(venn, [rules['mermaid-warnings']]);
    expect(result['test.md'].map((e) => [e.lineNumber, e.errorDetail])).toEqual(
      [
        [
          6,
          'VENN_DUPLICATE: A set or overlap is declared more than once: `union A,B` and `set A` repeat earlier ones. Each copy is drawn, and the last size counts; declare each once. (line 5: First declared here: `union A,B`.)',
        ],
        [
          7,
          'VENN_DUPLICATE: Also repeated: `set A`. (line 3: First declared here: `set A`.)',
        ],
      ],
    );
  });

  // The shared pass turns `pie-duplicate-label` off when that rule is not
  // registered, so core keeps mermaid's PIE_DUPLICATE_SLICE and
  // `mermaid-warnings` reports it, as the CLI does with the rule off.
  // Registering the specific rule reports the defect once, through it.
  it('reports a defect a core rule also reports through mermaid-warnings, unless that rule is registered', async () => {
    const warningsOnly = await lintWith(DUPLICATE_SLICE, [
      rules['mermaid-warnings'],
    ]);
    expect(
      warningsOnly['test.md'].map((e) => [
        e.lineNumber,
        e.ruleNames[0],
        e.errorDetail?.split(':')[0],
      ]),
    ).toEqual([[5, 'mermaid-warnings', 'PIE_DUPLICATE_SLICE']]);

    const withRule = await lintWith(DUPLICATE_SLICE, [
      rules['mermaid-warnings'],
      rules['pie-duplicate-label'],
    ]);
    expect(firedNames(withRule)).toEqual(
      new Set(['mermaid-pie-duplicate-label']),
    );
  });
});

describe('@mermaid-lint/markdownlint — rules mermaid 13 reports itself', () => {
  // `off` by default on mermaid 13 (core's offByDefaultOn), since mermaid 13
  // reports every line each reports, as a warning: here `mermaid-warnings`.
  const GIVE_WAY = [
    'venn-no-sets',
    'venn-duplicate-set',
    'venn-duplicate-union',
    'wardley-undefined-component',
    'eventmodeling-undefined-frame',
    'requirement-undefined-reference',
    'railroad-duplicate-rule',
  ] as const;
  const REPEATED_SET =
    '```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n';

  // On mermaid 12 nothing else reports these defects, so the rules stay
  // registered; on 13 they report nothing (see the tests below).
  it('keeps them in recommended and in all', () => {
    for (const id of GIVE_WAY) {
      expect(recommended, id).toContain(rules[id]);
      expect(all, id).toContain(rules[id]);
    }
  });

  // The major is read when a rule runs, not at registration, so a rule that
  // runs on one major only is in recommended either way.
  it('keeps the rules that run on one major only in recommended', () => {
    for (const id of [
      'xychart-no-series',
      'zenuml-late-alias',
      'zenuml-empty-group',
    ] as const) {
      expect(recommended, id).toContain(rules[id]);
    }
  });

  it('reports the defect once, as mermaid-warnings, under recommended and under all', async () => {
    for (const bundle of [recommended, all]) {
      const result = await lintWith(REPEATED_SET, bundle);
      const found = result['test.md'].filter(
        (e) =>
          e.ruleNames.includes('mermaid-warnings') ||
          e.ruleNames.includes('mermaid-venn-duplicate-set'),
      );
      expect(found.map((e) => [e.lineNumber, e.ruleNames[0]])).toEqual([
        [5, 'mermaid-warnings'],
      ]);
      expect(found[0].errorDetail).toMatch(/^VENN_DUPLICATE: /);
    }
  });

  // The shared pass cannot tell which rules are registered, so it leaves
  // these at core's defaults: on mermaid 13 the rule reports nothing, and
  // registering it alone shows nothing. Documented in the README.
  it('reports nothing through the rule alone on mermaid 13', async () => {
    const result = await lintWith(REPEATED_SET, [rules['venn-duplicate-set']]);
    expect(result['test.md']).toEqual([]);
  });

  it('reports through the rule on mermaid 12, where mermaid returns no warnings', async () => {
    const dir = await makeMermaid12Project();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const result = await lintWith(
        REPEATED_SET,
        [rules['venn-duplicate-set']],
        { 'mermaid-venn-duplicate-set': { mermaid: 'project' } },
      );
      expect(firedNames(result)).toEqual(
        new Set(['mermaid-venn-duplicate-set']),
      );
    } finally {
      cwd.mockRestore();
    }
  });
});

describe('@mermaid-lint/markdownlint — frontmatter-must-be-first', () => {
  // A comment above the frontmatter: mermaid 13 (bundled) reads it, so the
  // portability rule is off by default there, and registering it turns it on.
  const MISPLACED =
    '```mermaid\n%% note\n---\ntitle: T\n---\nflowchart LR\n  A --> B\n```\n';

  it('reports on mermaid 13 when registered', async () => {
    const result = await lintWith(MISPLACED, [
      rules['frontmatter-must-be-first'],
    ]);
    expect(result['test.md']).toHaveLength(1);
    expect(result['test.md'][0].ruleNames).toContain(
      'mermaid-frontmatter-must-be-first',
    );
    expect(result['test.md'][0].lineNumber).toBe(3);
  });

  it('reports through the all bundle', async () => {
    expect(firedNames(await lintWith(MISPLACED, all))).toContain(
      'mermaid-frontmatter-must-be-first',
    );
  });

  it('is not in recommended, matching the CLI default on mermaid 13', async () => {
    expect(recommended).not.toContain(rules['frontmatter-must-be-first']);
    expect((await lintWith(MISPLACED, recommended))['test.md']).toHaveLength(0);
  });
});

describe('@mermaid-lint/markdownlint — recommended', () => {
  it('passes on a valid mermaid block', async () => {
    expect((await lintWith(VALID, recommended))['test.md']).toHaveLength(0);
  });

  it('flags a parse error under mermaid-syntax', async () => {
    const result = await lintWith(PARSE_ERROR, recommended);
    expect(firedNames(result).has('mermaid-syntax')).toBe(true);
  });

  it('surfaces a warn-default semantic rule (self-loop)', async () => {
    const result = await lintWith(SELF_LOOP, recommended);
    expect(firedNames(result).has('mermaid-no-self-loop')).toBe(true);
  });

  it('surfaces a warn-default rule on the legacy graph keyword (prefer-flowchart)', async () => {
    const result = await lintWith(GRAPH_KEYWORD, recommended);
    expect(firedNames(result).has('mermaid-prefer-flowchart')).toBe(true);
  });

  it('surfaces the error-default rule (duplicate ids)', async () => {
    const result = await lintWith(DUP_IDS, recommended);
    expect(firedNames(result).has('mermaid-duplicate-ids')).toBe(true);
  });

  it('does NOT surface an off-by-default rule (orphan nodes)', async () => {
    expect((await lintWith(ORPHAN, recommended))['test.md']).toHaveLength(0);
  });

  it("violation detail names the finding (so a rule name + detail tell you what's wrong)", async () => {
    const err = (await lintWith(SELF_LOOP, recommended))['test.md'][0];
    expect(err.errorDetail).toMatch(/self-loop/);
  });
});

describe('@mermaid-lint/markdownlint — opt-in granularity', () => {
  it('all surfaces an off-by-default rule (orphan nodes)', async () => {
    const result = await lintWith(ORPHAN, all);
    expect(firedNames(result).has('mermaid-no-orphan-nodes')).toBe(true);
  });

  it('cherry-picking a single off-by-default rule enables just it', async () => {
    const onlyOrphan = [rules['no-orphan-nodes']];
    // The off-by-default rule fires when registered on its own — no config map.
    expect(
      firedNames(await lintWith(ORPHAN, onlyOrphan)).has(
        'mermaid-no-orphan-nodes',
      ),
    ).toBe(true);
    // A self-loop is a different rule — not registered, so nothing fires.
    expect((await lintWith(SELF_LOOP, onlyOrphan))['test.md']).toHaveLength(0);
  });

  it('registering only the syntax rule ignores semantic findings', async () => {
    const onlySyntax = [rules.syntax];
    // Self-loop renders fine — with only the syntax rule registered, nothing fires.
    expect((await lintWith(SELF_LOOP, onlySyntax))['test.md']).toHaveLength(0);
    // A genuine parse error still fires.
    expect(
      firedNames(await lintWith(PARSE_ERROR, onlySyntax)).has('mermaid-syntax'),
    ).toBe(true);
  });

  it('disabling a single rule silences only that rule', async () => {
    const result = await lintWith(SELF_LOOP_AND_ORPHAN, all, {
      'mermaid-no-self-loop': false,
    });
    const fired = firedNames(result);
    expect(fired.has('mermaid-no-self-loop')).toBe(false);
    expect(fired.has('mermaid-no-orphan-nodes')).toBe(true);
  });
});

describe('@mermaid-lint/markdownlint — fences config', () => {
  it('ignores tilde fences when the syntax rule restricts to backtick', async () => {
    const md = '~~~mermaid\nflowchart LR\n  A -->|broken label B\n~~~\n';
    const result = await lintWith(md, [rules.syntax], {
      'mermaid-syntax': { fences: ['backtick'] },
    });
    expect(result['test.md']).toHaveLength(0);
  });

  it('still flags backtick fences when restricted to backtick', async () => {
    const result = await lintWith(PARSE_ERROR, [rules.syntax], {
      'mermaid-syntax': { fences: ['backtick'] },
    });
    expect(firedNames(result).has('mermaid-syntax')).toBe(true);
  });
});

describe('@mermaid-lint/markdownlint — mermaid config', () => {
  async function withRejectingProject<T>(run: () => Promise<T>): Promise<T> {
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'NEVER',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      return await run();
    } finally {
      cwd.mockRestore();
    }
  }

  it('validates with the project mermaid when the syntax rule sets "project"', async () => {
    const result = await withRejectingProject(() =>
      lintWith(VALID, [rules.syntax], {
        'mermaid-syntax': { mermaid: 'project' },
      }),
    );
    expect(firedNames(result).has('mermaid-syntax')).toBe(true);
  });

  it('stays on the bundled mermaid when unset or "bundled"', async () => {
    for (const config of [{}, { mermaid: 'bundled' }]) {
      const result = await withRejectingProject(() =>
        lintWith(VALID, [rules.syntax], { 'mermaid-syntax': config }),
      );
      expect(result['test.md']).toHaveLength(0);
    }
  });

  it('rejects an invalid value rather than falling back to bundled', async () => {
    await expect(
      withRejectingProject(() =>
        lintWith(VALID, [rules.syntax], {
          'mermaid-syntax': { mermaid: 'Project' },
        }),
      ),
    ).rejects.toThrow(
      'mermaid-syntax: mermaid must be "bundled" or "project", got: "Project"',
    );
    await expect(
      withRejectingProject(() =>
        lintWith(VALID, [rules['duplicate-ids']], {
          'mermaid-duplicate-ids': { mermaid: 'local' },
        }),
      ),
    ).rejects.toThrow(
      'mermaid-duplicate-ids: mermaid must be "bundled" or "project", got: "local"',
    );
  });

  it('keeps one validation per setting for the same file', async () => {
    vi.mocked(lintMarkdown).mockClear();
    const result = await withRejectingProject(() =>
      lintWith(VALID, [rules.syntax, rules['duplicate-ids']], {
        'mermaid-syntax': { mermaid: 'project' },
      }),
    );
    // The syntax rule reports under the project mermaid; duplicate-ids has no
    // option, so it validates (once) on its own sub-key.
    expect(firedNames(result).has('mermaid-syntax')).toBe(true);
    expect(vi.mocked(lintMarkdown)).toHaveBeenCalledTimes(2);
    const settings = vi
      .mocked(lintMarkdown)
      .mock.calls.map(([, , options]) => options?.mermaid?.from);
    expect(settings.sort()).toEqual(['bundled', 'project']);
  });
});

describe('@mermaid-lint/markdownlint — line mapping', () => {
  it('reports a parse error at the correct absolute line', async () => {
    // Fence opens at line 3; body error is on body line 2 → absLine 5.
    const md =
      'Line one\n\n```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const result = await lintWith(md, [rules.syntax]);
    expect(result['test.md'][0].lineNumber).toBe(5);
  });

  it('reports an unclosed fence at the opener line (not past EOF)', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n';
    const errors = (await lintWith(md, [rules.syntax]))['test.md'];
    expect(errors).toHaveLength(1);
    expect(errors[0].lineNumber).toBe(1);
  });

  it('reports an unclosed non-mermaid fence that hides a mermaid fence', async () => {
    const md = '# Doc\n\n```text\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const errors = (await lintWith(md, [rules.syntax]))['test.md'];
    expect(errors).toHaveLength(1);
    expect(errors[0].lineNumber).toBe(3);
    expect(errors[0].errorDetail).toContain('is not closed before');
  });
});

describe('@mermaid-lint/markdownlint — autofix (--fix)', () => {
  /** Lint with the syntax rule, then apply markdownlint's fixes like `--fix`. */
  async function fix(content: string): Promise<string> {
    const result = await lintWith(content, [rules.syntax]);
    return applyFixes(content, result['test.md']);
  }

  it('normalizes a flowchart arrow (-> to -->)', async () => {
    const input = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    expect(await fix(input)).toBe('```mermaid\nflowchart LR\n  A --> B\n```\n');
  });

  it('inserts a missing sequence-message colon', async () => {
    const input = '```mermaid\nsequenceDiagram\n  Alice->>Bob hello\n```\n';
    expect(await fix(input)).toBe(
      '```mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n```\n',
    );
  });

  /** Lint with the given rules, then apply markdownlint's fixes. */
  async function fixWith(content: string, ruleList: Rule[]): Promise<string> {
    const result = await lintWith(content, ruleList);
    return applyFixes(content, result['test.md']);
  }

  // A rule-backed fix rides on its own rule's finding: with that rule
  // registered it applies, with the syntax rule alone it does not.
  const RULE_FIXES: [string, string, string][] = [
    [
      'gantt-ignored-exclude',
      '```mermaid\ngantt\n  excludes weekend\n  T : 2024-01-04, 4d\n```\n',
      '```mermaid\ngantt\n  excludes weekends\n  T : 2024-01-04, 4d\n```\n',
    ],
    [
      'keyword-case-ignored',
      '```mermaid\n%%{INIT: {"theme": "forest"}}%%\nflowchart LR\n  A --> B\n```\n',
      '```mermaid\n%%{init: {"theme": "forest"}}%%\nflowchart LR\n  A --> B\n```\n',
    ],
    [
      'sequence-link-label-cut',
      '```mermaid\nsequenceDiagram\n  participant A\n  link A: Docs https://x.io\n```\n',
      '```mermaid\nsequenceDiagram\n  participant A\n  link A: Docs @ https://x.io\n```\n',
    ],
    [
      'state-truncated-text',
      '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A:hello\n```\n',
      '```mermaid\nstateDiagram-v2\n  A --> B\n  note left of A: hello\n```\n',
    ],
  ];

  it("attaches a rule-backed fix to that rule's own finding", async () => {
    for (const [id, input, fixed] of RULE_FIXES) {
      const rule = rules[id as keyof typeof rules];
      expect(await fixWith(input, [rules.syntax, rule]), id).toBe(fixed);
      const errors = (await lintWith(input, [rules.syntax, rule]))['test.md'];
      expect(
        errors.map((e) => [e.ruleNames[0], e.fixInfo !== null]),
        id,
      ).toEqual([[`mermaid-${id}`, true]]);
      expect(errors[0].errorDetail, id).toContain('(run with --fix)');
    }
  });

  it('offers no rule-backed fix through mermaid-syntax, or with the rule left out', async () => {
    for (const [id, input] of RULE_FIXES) {
      // The diagram is valid: the syntax check reports nothing at all.
      expect((await lintWith(input, [rules.syntax]))['test.md'], id).toEqual(
        [],
      );
      expect(await fixWith(input, [rules.syntax]), id).toBe(input);
      expect(
        await fixWith(
          input,
          recommended.filter((r) => r !== rules[id as keyof typeof rules]),
        ),
        id,
      ).toBe(input);
    }
  });

  it('offers no rule-backed fix on a line a directive suppresses', async () => {
    const input =
      '```mermaid\nstateDiagram-v2\n  A --> B\n  %% mermaid-lint-disable-next-line state-truncated-text: meant\n  note left of A:hello\n```\n';
    const ruleList = [
      rules.syntax,
      rules['state-truncated-text'],
      rules['suppression-unused'],
    ];
    expect((await lintWith(input, ruleList))['test.md']).toEqual([]);
    expect(await fixWith(input, ruleList)).toBe(input);
  });

  it("puts the # into a quadrant colour on mermaid 12 only, on the rule's own finding", async () => {
    const input =
      '```mermaid\nquadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.5] color: f00\n```\n';
    const rule = rules['quadrant-color-without-hash'];
    // mermaid 13 draws the colour: no finding, no fix.
    expect(await fixWith(input, [rules.syntax, rule])).toBe(input);
    const dir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'quadrantChart',
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const config = {
        'mermaid-quadrant-color-without-hash': { mermaid: 'project' },
      };
      const result = await lintWith(input, [rules.syntax, rule], config);
      expect(
        result['test.md'].map((e) => [e.ruleNames[0], e.fixInfo !== null]),
      ).toEqual([['mermaid-quadrant-color-without-hash', true]]);
      expect(applyFixes(input, result['test.md'])).toBe(
        input.replace('f00', '#f00'),
      );
    } finally {
      cwd.mockRestore();
    }
  });

  it('fixes every bad line in one pass (multiple arrows)', async () => {
    const input = '```mermaid\nflowchart LR\n  A -> B\n  C -> D\n```\n';
    expect(await fix(input)).toBe(
      '```mermaid\nflowchart LR\n  A --> B\n  C --> D\n```\n',
    );
  });

  it('preserves indentation when fixing an indented fence', async () => {
    // List-indented fenced block: the fix must keep the 4-space body indent.
    const input =
      '- item\n\n    ```mermaid\n    flowchart LR\n      A -> B\n    ```\n';
    expect(await fix(input)).toBe(
      '- item\n\n    ```mermaid\n    flowchart LR\n      A --> B\n    ```\n',
    );
  });

  it('fixes below frontmatter without rewriting the YAML', async () => {
    // fixInfo maps edits back by line, so the frontmatter must survive
    // byte-identical *and* keep the body's line numbering intact.
    const input =
      '```mermaid\n---\ntitle: A -> B\n---\nflowchart LR\n  A -> B\n```\n';
    expect(await fix(input)).toBe(
      '```mermaid\n---\ntitle: A -> B\n---\nflowchart LR\n  A --> B\n```\n',
    );
  });

  it('leaves a valid block untouched (no fixInfo)', async () => {
    const input = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const result = await lintWith(input, [rules.syntax]);
    expect(result['test.md']).toHaveLength(0);
    expect(applyFixes(input, result['test.md'])).toBe(input);
  });

  it('does not offer a fix for an unfixable parse error', async () => {
    const result = await lintWith(PARSE_ERROR, [rules.syntax]);
    expect(firedNames(result).has('mermaid-syntax')).toBe(true);
    // No mechanical correction applies, so --fix is a no-op.
    expect(applyFixes(PARSE_ERROR, result['test.md'])).toBe(PARSE_ERROR);
  });

  it('names the concrete before → after edit in the finding detail', async () => {
    const input = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const result = await lintWith(input, [rules.syntax]);
    const fixable = result['test.md'].find((e) => e.fixInfo);
    expect(fixable?.errorDetail).toContain('`A -> B` → `A --> B`');
  });

  it('keeps the parser message when a fix rides on the parse error', async () => {
    // The parse error names the offending token's line, so it usually lands on
    // the fixable line itself. That must not cost the reader either half: the
    // parser says what is wrong, the edit says what `--fix` will do about it.
    const input = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const [finding, ...rest] = (await lintWith(input, [rules.syntax]))[
      'test.md'
    ];
    // One finding, not one for the error and a second for the same fix.
    expect(rest).toEqual([]);
    expect(finding.lineNumber).toBe(3);
    // The parser's half, in mermaid 13's own wording.
    expect(finding.errorDetail).toContain(
      'links are written like `-->`, `---`, `-.->`, `==>` or `~~~`',
    );
    expect(finding.errorDetail).toContain('`A -> B` → `A --> B`');
    expect(finding.fixInfo).toBeDefined();
  });

  it('still surfaces a fixable line the parse error did not land on', async () => {
    // mermaid reports one error per block, so a second correctable line has no
    // parse error to ride on and must stand as its own fixable finding.
    const input = '```mermaid\nflowchart LR\n  A -> B\n  C -> D\n```\n';
    const findings = (await lintWith(input, [rules.syntax]))['test.md'];
    const lines = findings.map((e) => e.lineNumber);
    expect(lines).toContain(3);
    expect(lines).toContain(4);
    expect(findings.every((e) => e.fixInfo)).toBe(true);
  });

  it('is idempotent — re-fixing already-fixed content is a no-op', async () => {
    const input = '```mermaid\nflowchart LR\n  A -> B\n```\n';
    const once = await fix(input);
    expect(await fix(once)).toBe(once);
  });

  it('only the syntax rule fixes — semantic rules carry no fixInfo', async () => {
    // A self-loop renders fine (semantic warning); there is nothing to mechanically fix.
    const result = await lintWith(SELF_LOOP, [rules['no-self-loop']]);
    expect(firedNames(result).has('mermaid-no-self-loop')).toBe(true);
    expect(applyFixes(SELF_LOOP, result['test.md'])).toBe(SELF_LOOP);
  });
});

describe('@mermaid-lint/markdownlint — performance', () => {
  it('validates a document once even with all rules registered', async () => {
    vi.mocked(lintMarkdown).mockClear();
    await lintWith(VALID, all);
    // all = 12 rules; without the shared memoized pass this would be 12 calls.
    expect(vi.mocked(lintMarkdown)).toHaveBeenCalledTimes(1);
  });
});

// Regression guard: markdownlint-cli2 must run async rules through its OWN
// bundled markdownlint. Versions < 0.17 bundle markdownlint < 0.37, which
// predates async custom rules and silently skips them (zero errors). This
// exercises that real path end-to-end.
describe('@mermaid-lint/markdownlint — markdownlint-cli2 integration', () => {
  it('runs through markdownlint-cli2 and flags invalid blocks', async () => {
    const { main } = await import('markdownlint-cli2');
    let results: Array<{ fileName: string; lineNumber: number }> = [];
    const exitCode = await main({
      directory: process.cwd(),
      argv: [],
      optionsOverride: {
        config: enable([rules.syntax]),
        customRules: [rules.syntax],
        outputFormatters: [
          [
            (options: { results: typeof results }) => {
              results = options.results;
            },
          ],
        ],
      },
      nonFileContents: {
        'bad.md': '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n',
        'good.md': '```mermaid\nflowchart LR\n  A --> B\n```\n',
      },
      logMessage: () => {},
      logError: () => {},
    });
    expect(exitCode).toBeTruthy();
    expect(results).toHaveLength(1);
    expect(basename(results[0].fileName)).toBe('bad.md');
    expect(results[0].lineNumber).toBe(3);
  });
});

describe('@mermaid-lint/markdownlint — mermaid-format (report-only)', () => {
  const FORMATTED = '```mermaid\nflowchart LR\n    A --> B\n```\n';
  const UNFORMATTED = '```mermaid\nflowchart LR\n  A --> B\n```\n';
  // A stray `end` unbalances the blocks, so `fmt` declines the diagram.
  const DECLINED = '```mermaid\nflowchart LR\n  A --> B\n  end\n```\n';
  // `%% mermaid-lint-fmt: off` (#279) keeps `fmt` away from the diagram.
  const DISABLED =
    '```mermaid\nflowchart LR\n  %% mermaid-lint-fmt: off\n  A --> B\n```\n';
  const NOT_FORMATTED = /not formatted.*mermaid-lint fmt/;

  function formatErrors(result: LintResults) {
    return result['test.md'].filter((e) =>
      e.ruleNames.includes('mermaid-format'),
    );
  }

  it('is in all but not in recommended', () => {
    expect(rules.format.names).toEqual(['mermaid-format']);
    expect(all).toContain(rules.format);
    expect(recommended).not.toContain(rules.format);
  });

  it('reports nothing for a formatted block', async () => {
    const result = await lintWith(FORMATTED, [rules.format]);
    expect(result['test.md']).toHaveLength(0);
  });

  it('reports an unformatted block once, at its opening fence, with no fix', async () => {
    const md = `# Title\n\n${FORMATTED}\n${UNFORMATTED}`;
    const errors = formatErrors(await lintWith(md, [rules.format]));
    expect(errors).toHaveLength(1);
    expect(errors[0].lineNumber).toBe(8);
    expect(errors[0].errorDetail).toMatch(NOT_FORMATTED);
    expect(errors[0].fixInfo).toBeNull();
  });

  it('reports nothing for a block fmt declines', async () => {
    const result = await lintWith(DECLINED, [rules.format]);
    expect(result['test.md']).toHaveLength(0);
  });

  it('reports nothing for a block that turns formatting off', async () => {
    const result = await lintWith(DISABLED, [rules.format]);
    expect(result['test.md']).toHaveLength(0);
  });

  it('honors the indent option', async () => {
    const result = await lintWith(UNFORMATTED, [rules.format], {
      'mermaid-format': { indent: 2 },
    });
    expect(result['test.md']).toHaveLength(0);
    const tabbed = await lintWith(FORMATTED, [rules.format], {
      'mermaid-format': { indent: 'tab' },
    });
    expect(formatErrors(tabbed)).toHaveLength(1);
  });

  it('rejects an invalid indent', async () => {
    await expect(
      lintWith(FORMATTED, [rules.format], { 'mermaid-format': { indent: 9 } }),
    ).rejects.toThrow(/indent must be a number of spaces from 1 to 8/);
  });

  it('honors the fences option', async () => {
    const tilde = '~~~mermaid\nflowchart LR\n  A --> B\n~~~\n';
    const result = await lintWith(tilde, [rules.format], {
      'mermaid-format': { fences: ['backtick'] },
    });
    expect(result['test.md']).toHaveLength(0);
    expect(formatErrors(await lintWith(tilde, [rules.format]))).toHaveLength(1);
  });

  it('markdownlint --fix leaves an unformatted block as it is', async () => {
    const result = await lintWith(UNFORMATTED, [rules.format]);
    expect(applyFixes(UNFORMATTED, result['test.md'])).toBe(UNFORMATTED);
  });
});

describe('@mermaid-lint/markdownlint — render option', () => {
  const GANTT =
    '# Plan\n\n```mermaid\ngantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20\n```\n';

  it('is off by default: a gantt task with no start passes', async () => {
    const result = await lintWith(GANTT, [rules.syntax]);
    expect(result['test.md']).toHaveLength(0);
  });

  it('reports what a render finds when the syntax rule sets it', async () => {
    const result = await lintWith(GANTT, [rules.syntax], {
      'mermaid-syntax': { render: true },
    });
    expect(result['test.md']).toEqual([
      expect.objectContaining({
        lineNumber: 7,
        ruleNames: ['mermaid-syntax'],
        errorDetail: expect.stringContaining('has no start'),
      }),
    ]);
  });

  it('rejects a value that is not a boolean', async () => {
    await expect(
      lintWith(GANTT, [rules.syntax], { 'mermaid-syntax': { render: 'yes' } }),
    ).rejects.toThrow(
      'mermaid-syntax: render must be true or false, got: "yes"',
    );
  });
});
