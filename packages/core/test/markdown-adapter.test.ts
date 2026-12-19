import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type Diagnostic,
  SYNTAX_RULE_ID,
  blockToDiagnostics,
  extractMermaidBlocks,
  lintDocument,
  lintMarkdown,
  resolveRules,
  selectFailures,
} from '../index.js';
// The legacy mermaid 12 pipeline, for the tests of what only it reports
// (mermaid 12's own text in `raw`, its end-of-input positions).
import {
  MERMAID_12,
  lintMarkdown as lintMarkdown12,
} from './helpers/legacy.js';
import { makeMermaidProject } from './helpers/mermaid-project.js';

const repoRoot = resolve(import.meta.dirname, '../../..');

describe('lintMarkdown', () => {
  it('returns no diagnostics for a valid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n```\n';
    expect(await lintMarkdown('test.md', md)).toEqual([]);
  });

  it('returns an error diagnostic for an invalid mermaid block', async () => {
    const md = '```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const diags = await lintMarkdown('test.md', md);
    const errors = diags.filter((d) => d.severity === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].ruleId).toBe('mermaid');
  });

  it('maps a body error to its absolute document line', async () => {
    // Fence opens at line 3; body error is on body line 2 → 3 + 2 = 5.
    const md =
      'Line one\n\n```mermaid\nflowchart LR\n  A -->|broken label B\n```\n';
    const errors = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'error',
    );
    expect(errors[0].line).toBe(5);
  });

  it('reports an unclosed fence at the opener line, not past EOF', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n';
    const errors = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'error',
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(1);
  });

  it('reports an empty mermaid block at the opener line', async () => {
    const md = '```mermaid\n```\n';
    const errors = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'error',
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(1);
  });

  it('ignores non-mermaid code blocks', async () => {
    const md = '```js\nconsole.log("hello")\n```\n';
    expect(await lintMarkdown('test.md', md)).toEqual([]);
  });

  it('flags only the invalid block among several', async () => {
    const md = [
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      '```mermaid',
      'flowchart LR',
      '  C -->|broken label D',
      '```',
      '',
    ].join('\n');
    const errors = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'error',
    );
    expect(errors).toHaveLength(1);
  });

  it('surfaces warn-severity findings as warning diagnostics', async () => {
    // Legacy `graph` keyword → prefer-flowchart, a warn-severity rule.
    const md = '```mermaid\ngraph LR\n  A --> B\n```\n';
    const warnings = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'warning',
    );
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0].ruleId).toBe('prefer-flowchart');
  });

  it('surfaces error-severity findings as error diagnostics', async () => {
    // Conflicting duplicate ids → duplicate-ids, an error-severity rule.
    const md =
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n';
    const errors = (await lintMarkdown('test.md', md)).filter(
      (d) => d.severity === 'error' && d.ruleId === 'duplicate-ids',
    );
    expect(errors).toHaveLength(1);
  });
});

describe('blockToDiagnostics', () => {
  it('validates a single block built from explicit coordinates', async () => {
    const block = {
      path: 'doc.md',
      line: 10,
      col: 1,
      body: 'flowchart LR\n  A -->|broken label B',
      type: 'flowchart',
    };
    const errors = (await blockToDiagnostics(block)).filter(
      (d) => d.severity === 'error',
    );
    expect(errors).toHaveLength(1);
    // Body error on line 2 → opener(10) + 2 = 12.
    expect(errors[0].line).toBe(12);
  });

  // https://github.com/jasonworden/mermaid-lint/issues/123 — the diagram
  // parses, so before this rule the whole document came back clean. Still true
  // under mermaid 12 for the Langium grammars, pie among them. On 13, which
  // draws the diagram, the rule is off by default (tested below).
  it('reports frontmatter-must-be-first as an error diagnostic on mermaid 12', async () => {
    const text = [
      '# Doc',
      '',
      '```mermaid',
      '%% a note',
      '---',
      'title: T',
      '---',
      'pie',
      '  "A" : 40',
      '```',
    ].join('\n');
    const diags = await lintMarkdown12('doc.md', text);
    expect(diags).toHaveLength(1);
    expect(diags[0].ruleId).toBe('frontmatter-must-be-first');
    expect(diags[0].severity).toBe('error');
    // Body line 2 (the `---`) → opener(3) + 2 = 5.
    expect(diags[0].line).toBe(5);
  });

  // mermaid 12 parses a body once, so every jison grammar rejects the stray
  // `---` itself. The rule's finding would restate that syntax error at the
  // same position, so only the syntax error is reported — in the rule's words.
  it('reports misplaced frontmatter once when mermaid 12 rejects it too', async () => {
    const text = [
      '# Doc',
      '',
      '```mermaid',
      '%% a note',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A --> B',
      '```',
    ].join('\n');
    const diags = await lintMarkdown12('doc.md', text);
    expect(diags).toHaveLength(1);
    expect(diags[0].ruleId).toBe('mermaid');
    expect(diags[0].severity).toBe('error');
    expect(diags[0].line).toBe(5);
    expect(diags[0].message).toBe(
      'YAML frontmatter must open the diagram, but a `%%` comment precedes it — move the comment below the closing `---`',
    );
  });

  // mermaid 13 reads frontmatter below a comment and draws the diagram with
  // its title, so by default there is nothing to report; the diagram's own
  // rules still run, at file lines.
  it('reports nothing for misplaced frontmatter on mermaid 13, and checks the diagram below it', async () => {
    const text = [
      '# Doc',
      '',
      '```mermaid',
      '%% a note',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A --> B',
      '```',
    ].join('\n');
    expect(await lintMarkdown('doc.md', text)).toEqual([]);

    const duplicate = text.replace(
      '  A --> B',
      '  A[Start] --> B\n  A[Begin] --> C',
    );
    const diags = await lintMarkdown('doc.md', duplicate);
    expect(diags.map((d) => [d.line, d.ruleId])).toEqual([
      [10, 'duplicate-ids'],
    ]);
  });

  // On mermaid 13 the rule is off by default, a portability check a config
  // turns on; it reports the `---` at its file line, fenced or not.
  it('reports misplaced frontmatter on mermaid 13 once rules turn the rule on', async () => {
    const body = ['%% a note', '---', 'title: T', '---', 'pie', '  "A" : 40'];
    const rules = resolveRules({
      rules: { 'frontmatter-must-be-first': 'warn' },
    });
    const message =
      'frontmatter is not the first thing in the diagram; mermaid 13 reads it, but mermaid 12 and older do not. Move the `---` block to the top if the diagram must render on an older mermaid.';
    const fencedText = ['# Doc', '', '```mermaid', ...body, '```'].join('\n');
    expect(await lintMarkdown('doc.md', fencedText, {}, rules)).toEqual([
      {
        line: 5,
        column: 1,
        message,
        ruleId: 'frontmatter-must-be-first',
        severity: 'warning',
      },
    ]);
    expect(
      await lintMarkdown('a.mmd', `${body.join('\n')}\n`, {}, rules),
    ).toEqual([
      {
        line: 2,
        column: 1,
        message,
        ruleId: 'frontmatter-must-be-first',
        severity: 'warning',
      },
    ]);
    // Off by default: the same file with no config is clean.
    expect(await lintMarkdown('doc.md', fencedText)).toEqual([]);
  });

  it('reports nothing when the frontmatter opens the diagram', async () => {
    const text = [
      '# Doc',
      '',
      '```mermaid',
      '---',
      'title: T',
      '---',
      'flowchart LR',
      '  A --> B',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('doc.md', text);
    expect(diags).toEqual([]);
  });

  it('is suppressible only from file scope, as docs/semantic-rules.md documents', async () => {
    // A `%%` directive above the frontmatter would be the content that breaks
    // the render, so the file-scope directive is the only escape hatch that
    // works. docs/semantic-rules.md's "Directives must sit below any YAML
    // frontmatter" paragraph tells readers to use exactly this — keep them in step.
    const block = [
      '```mermaid',
      '%% a note',
      '---',
      'title: T',
      '---',
      'pie',
      '  "A" : 40',
      '```',
    ];
    const text = [
      '<!-- mermaid-lint-disable-file frontmatter-must-be-first: vendored -->',
      '',
      ...block,
    ].join('\n');
    const diags = await lintMarkdown12('doc.md', text);
    expect(diags.some((d) => d.ruleId === 'frontmatter-must-be-first')).toBe(
      false,
    );

    // Non-vacuous: the same document without the directive still reports.
    const without = await lintMarkdown12('doc.md', block.join('\n'));
    expect(without.some((d) => d.ruleId === 'frontmatter-must-be-first')).toBe(
      true,
    );
  });
});

describe('line citations in messages', () => {
  // Rules count lines from the diagram body, but a message crosses into the
  // file's coordinate space the moment it is printed next to a file:line
  // position. These lock the two together — a citation must name the line the
  // reader would see, not the body-relative one (#137).
  it('cites the file line, not the body line, inside a fence', async () => {
    const text = [
      '# Title',
      '',
      'Some prose here.',
      '',
      'More prose.',
      '',
      '```mermaid',
      'pie',
      '  "A" : 40',
      '  "B" : 20',
      '  "A" : 10',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('lines.md', text);
    const found = diags.filter((d) => d.ruleId === 'pie-duplicate-label');
    expect(found).toHaveLength(1);
    // The duplicate is on file line 11; the first `"A"` on file line 9.
    expect(found[0].line).toBe(11);
    expect(found[0].message).toContain('first on line 9');
  });

  it('cites file lines for a ZenUML late alias and inside an embedded diagram', async () => {
    // An embedded diagram is checked as a block of its own, whose body
    // starts below the host's `mermaid <id> {` line; both its finding's
    // position and the line its message names are the file's. The
    // `PIE_DUPLICATE_SLICE` mermaid also returns there is left out, as
    // `pie-duplicate-label` reports that line.
    const text = [
      '# Title',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> chart',
      '  mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
      '```',
      '',
      '```mermaid',
      'zenuml',
      '  A->B: hi',
      '  B as Bob',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('embedded.md', text);
    expect(
      diags.map((d) => [d.ruleId, d.line, /line (\d+)/.exec(d.message)?.[1]]),
    ).toEqual([
      ['pie-duplicate-label', 9, '8'],
      ['zenuml-late-alias', 16, '15'],
    ]);
  });

  it('cites the file line a trailing timeline `:` runs on into', async () => {
    const text = [
      '# Title',
      '',
      '```mermaid',
      'timeline',
      '  2019 : Prototype built :',
      '  2021 : Public launch',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('timeline.md', text);
    expect(
      diags
        .filter((d) => d.ruleId === 'timeline-empty-event')
        .map((d) => [d.line, /line (\d+)/.exec(d.message)?.[1]]),
    ).toEqual([[5, '6']]);
  });

  it('cites the file line of the flow an agentflow node shares its id with', async () => {
    const text = [
      '# Title',
      '',
      '```mermaid',
      'agentflow',
      '  flow x["Team"]',
      '    a["A"]',
      '  end',
      '  x["Node"] --> a',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('agentflow.md', text);
    expect(
      diags
        .filter((d) => d.ruleId === 'agentflow-node-shares-flow-id')
        .map((d) => [d.line, /line (\d+)/.exec(d.message)?.[1]]),
    ).toEqual([[8, '5']]);
  });

  it('cites the file lines unclosed-acc-descr names', async () => {
    const text = [
      '# Title',
      '',
      '```mermaid',
      'stateDiagram-v2',
      '  accDescr { Order flow',
      '  state X {',
      '    A --> B',
      '  }',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('state.md', text);
    expect(
      diags
        .filter((d) => d.ruleId === 'unclosed-acc-descr')
        .map((d) => [
          d.line,
          [...d.message.matchAll(/line (\d+)/g)].map((m) => m[1]),
        ]),
    ).toEqual([[5, ['8', '6', '6']]]);
  });

  it('cites the file lines the ZenUML participant rules name', async () => {
    const text = [
      '# Title',
      '',
      '```mermaid',
      'zenuml',
      '  group G1 { A B }',
      '  group G2 { B as Bob }',
      '  B as Bert',
      '  A->B: hi',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('zenuml.md', text);
    expect(
      diags
        .filter((d) => d.ruleId.startsWith('zenuml-'))
        .map((d) => [d.ruleId, d.line, /line (\d+)/.exec(d.message)?.[1]]),
    ).toEqual([
      ['zenuml-participant-in-two-groups', 6, '5'],
      ['zenuml-redeclared-participant', 7, '6'],
    ]);
  });

  it("reports only mermaid's error for a block nested five deep", async () => {
    const depth = (n: number) => {
      const lines = ['flowchart LR'];
      for (let k = 1; k <= n; k++) {
        lines.push(`${'  '.repeat(k)}mermaid b${k} {`);
        if (k < n) lines.push(`${'  '.repeat(k + 1)}flowchart LR`);
      }
      const pie = '  '.repeat(n + 1);
      lines.push(`${pie}pie`, `${pie}  "x" : 1`, `${pie}  "x" : 2`);
      for (let k = n; k >= 1; k--) lines.push(`${'  '.repeat(k)}}`);
      return lines.join('\n');
    };
    const four = await lintMarkdown('four.mmd', depth(4));
    expect(four.map((d) => [d.ruleId, d.line])).toEqual([
      ['pie-duplicate-label', 11],
    ]);
    const five = await lintMarkdown('five.mmd', depth(5));
    expect(five).toHaveLength(1);
    expect(five[0].severity).toBe('error');
    expect(five[0].message).toContain('nested more than 4 deep');
  });

  it('cites the file line for an ishikawa duplicate sibling', async () => {
    // The offset table below cannot catch `fileLine` handed the wrong variable
    // — a wrong line still shifts by the offset — so the citing ishikawa rule
    // gets a fixed-number case, as `pie-duplicate-label` does above.
    const text = [
      '# Title',
      '',
      'Prose.',
      '',
      '```mermaid',
      'ishikawa-beta',
      '  Problem',
      '    Method',
      '      Same',
      '      Same',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('fishbone.md', text);
    const found = diags.filter(
      (d) => d.ruleId === 'ishikawa-duplicate-sibling',
    );
    expect(found).toHaveLength(1);
    // The repeat is on file line 10; the first `Same` on file line 9.
    expect(found[0].line).toBe(10);
    expect(found[0].message).toContain('first on line 9');
  });

  it('cites the file line for a railroad duplicate rule', async () => {
    const text = [
      '# Grammar',
      '',
      '```mermaid',
      'railroad-ebnf-beta',
      '  a = "x" ;',
      '  b = "y" ;',
      '  a = "z" ;',
      '```',
    ].join('\n');
    // Off by default on mermaid 13, which reports the defect itself.
    const diags = await lintMarkdown(
      'grammar.md',
      text,
      {},
      resolveRules({ rules: { 'railroad-duplicate-rule': 'warn' } }),
    );
    const found = diags.filter((d) => d.ruleId === 'railroad-duplicate-rule');
    expect(found).toHaveLength(1);
    // The repeat is on file line 7; the first `a` on file line 5.
    expect(found[0].line).toBe(7);
    expect(found[0].message).toContain('first on line 5');
  });

  it('cites the same line as a standalone `.mmd`, where body is file', async () => {
    const text = ['pie', '  "A" : 40', '  "B" : 20', '  "A" : 10'].join('\n');
    const [block] = extractMermaidBlocks('lines.mmd', text);
    const diags = (await blockToDiagnostics(block)).filter(
      (d) => d.ruleId === 'pie-duplicate-label',
    );
    expect(diags).toHaveLength(1);
    expect(diags[0].line).toBe(4);
    expect(diags[0].message).toContain('first on line 2');
  });

  it('cites its own reported line for the second of a two-line citation', async () => {
    // `duplicate-ids` names both declarations. The second is the line the
    // diagnostic itself points at, so the two numbers must agree.
    const text = [
      '# Doc',
      '',
      '```mermaid',
      'flowchart LR',
      '  A[Start] --> B',
      '  A[Begin] --> C',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('doc.md', text);
    const found = diags.filter((d) => d.ruleId === 'duplicate-ids');
    expect(found).toHaveLength(1);
    expect(found[0].line).toBe(6);
    expect(found[0].message).toContain('(line 5)');
    expect(found[0].message).toContain('(line 6)');
  });

  it('cites file lines from both kanban rules that name one', async () => {
    // The kanban rules run on `.mmd` fixtures in semantic.test.ts, where body
    // and file lines coincide; only a fence can tell whether `fileLine` was
    // applied — and applied to the right variable, which the source scan there
    // cannot check.
    const text = [
      '# Board',
      '',
      'Prose.',
      '',
      '```mermaid',
      'kanban',
      '  Todo',
      '    t1[A]',
      '  Todo',
      '    t1[B]',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('board.md', text);

    const column = diags.filter((d) => d.ruleId === 'kanban-duplicate-column');
    expect(column).toHaveLength(1);
    expect(column[0].line).toBe(9);
    expect(column[0].message).toContain('line 7');

    const task = diags.filter((d) => d.ruleId === 'kanban-duplicate-task-id');
    expect(task).toHaveLength(1);
    expect(task[0].line).toBe(10);
    expect(task[0].message).toContain('line 8');
  });

  it('cites a file line from venn-duplicate-set', async () => {
    // Same reason as the kanban case above: `venn-duplicate-set` is the one
    // venn rule that names a line, and only a fence separates body lines from
    // file lines.
    const text = [
      '# Sets',
      '',
      'Prose.',
      '',
      '```mermaid',
      'venn-beta',
      '  set A',
      '  set B',
      '  set A',
      '```',
    ].join('\n');
    // Off by default on mermaid 13, which reports the defect itself.
    const diags = await lintMarkdown(
      'sets.md',
      text,
      {},
      resolveRules({ rules: { 'venn-duplicate-set': 'warn' } }),
    );

    const found = diags.filter((d) => d.ruleId === 'venn-duplicate-set');
    expect(found).toHaveLength(1);
    expect(found[0].line).toBe(9);
    expect(found[0].message).toContain('line 7');
  });

  it('cites a file line from venn-duplicate-union', async () => {
    // The second venn rule that names a line, and the same trap: `fileLine`
    // maps the citation while `Diagnostic.line` is mapped for it.
    const text = [
      '# Sets',
      '',
      'Prose.',
      '',
      '```mermaid',
      'venn-beta',
      '  set A',
      '  set B',
      '  union A, B',
      '  union B, A',
      '```',
    ].join('\n');
    // Off by default on mermaid 13, which reports the defect itself.
    const diags = await lintMarkdown(
      'sets.md',
      text,
      {},
      resolveRules({ rules: { 'venn-duplicate-union': 'warn' } }),
    );

    const found = diags.filter((d) => d.ruleId === 'venn-duplicate-union');
    expect(found).toHaveLength(1);
    expect(found[0].line).toBe(10);
    expect(found[0].message).toContain('line 9');
  });

  it('cites a file line from treeview-duplicate-sibling', async () => {
    // Same reason as the kanban case above: the treeView rules run on `.mmd`
    // fixtures where body and file lines coincide, so only a fence can tell
    // whether `fileLine` was applied to the right variable.
    const text = [
      '# Tree',
      '',
      'Prose.',
      '',
      '```mermaid',
      'treeView-beta',
      '  "root"',
      '    "same"',
      '    "same"',
      '```',
    ].join('\n');
    const diags = await lintMarkdown('tree.md', text);

    const found = diags.filter(
      (d) => d.ruleId === 'treeview-duplicate-sibling',
    );
    expect(found).toHaveLength(1);
    expect(found[0].line).toBe(9);
    expect(found[0].message).toContain('line 8');
  });

  it('omits the citation for a same-row duplicate, fenced or not', async () => {
    // `radar-duplicate-axis` drops the clause when the first sighting is the
    // row it is already reporting. That comparison is body-vs-body; mapping
    // either side makes it false inside a fence and resurrects the noise
    // clause. The offset-invariance table below cannot see this — it only
    // compares citations that are emitted.
    const body = 'radar-beta\n  axis a, a, b\n  curve x{1, 2, 3}';
    const [bareBlock] = extractMermaidBlocks('x.mmd', body);
    const bare = (await blockToDiagnostics(bareBlock)).filter(
      (d) => d.ruleId === 'radar-duplicate-axis',
    );
    expect(bare).toHaveLength(1);
    expect(bare[0].message).not.toContain('first on line');

    const fenced = (
      await lintMarkdown(
        'x.md',
        ['# Doc', '', 'Prose.', '```mermaid', body, '```'].join('\n'),
      )
    ).filter((d) => d.ruleId === 'radar-duplicate-axis');
    expect(fenced).toHaveLength(1);
    expect(fenced[0].message).not.toContain('first on line');
  });

  it('keeps suppression on body lines while citing file lines', async () => {
    // The two coordinate spaces coexist: suppression matches the directive
    // against body lines, the citation names a file line. A "fix" that
    // unified them by making findings absolute would break this.
    const body = ['pie', '  "A" : 40', '  "A" : 10'];
    const fence = (lines: string[]) =>
      ['# Doc', '', '```mermaid', ...lines, '```'].join('\n');

    const without = await lintMarkdown('doc.md', fence(body));
    const found = without.filter((d) => d.ruleId === 'pie-duplicate-label');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('first on line 5');

    const withDirective = await lintMarkdown(
      'doc.md',
      fence([
        body[0],
        body[1],
        '  %% mermaid-lint-disable-next-line pie-duplicate-label: intentional',
        body[2],
      ]),
    );
    expect(withDirective.some((d) => d.ruleId === 'pie-duplicate-label')).toBe(
      false,
    );

    // Both spaces in one finding: a directive naming a different rule leaves
    // pie-duplicate-label firing, and it must still be matched on body lines
    // (so the directive misses it) while citing file lines.
    const otherRule = await lintMarkdown(
      'doc.md',
      fence([
        body[0],
        body[1],
        '  %% mermaid-lint-disable-next-line duplicate-ids: unrelated',
        body[2],
      ]),
    );
    const still = otherRule.filter((d) => d.ruleId === 'pie-duplicate-label');
    expect(still).toHaveLength(1);
    expect(still[0].line).toBe(7);
    expect(still[0].message).toContain('first on line 5');
  });
});

// One minimal body per rule whose message names a line number. Keep in step
// with the citation count asserted in semantic.test.ts.
const CITING_RULES: ReadonlyArray<readonly [string, string]> = [
  [
    'xychart-series-length-mismatch',
    'xychart-beta\n  line [1, 2, 3]\n  bar [1, 2]',
  ],
  [
    'radar-duplicate-axis',
    'radar-beta\n  axis a, b\n  axis a, c\n  curve x{1, 2, 3, 4}',
  ],
  ['treemap-duplicate-sibling', 'treemap-beta\n"Root"\n  "A": 5\n  "A": 10'],
  [
    'wardley-duplicate-component',
    'wardley-beta\n  component User [0.9, 0.5]\n  component User [0.3, 0.2]',
  ],
  ['sankey-duplicate-link', 'sankey-beta\nA,B,5\nA,B,3'],
  ['duplicate-ids', 'flowchart LR\n  A[Start] --> B\n  A[Begin] --> C'],
  [
    'no-duplicate-node-declarations',
    'flowchart LR\n  A[Same] --> B\n  A[Same] --> C',
  ],
  ['no-duplicate-edges', 'flowchart LR\n  A --> B\n  A --> B'],
  [
    'requirement-duplicate-name',
    'requirementDiagram\n  requirement foo {\n  id: 1\n  text: a\n  }\n  requirement foo {\n  id: 2\n  text: b\n  }',
  ],
  [
    'requirement-duplicate-id',
    'requirementDiagram\n  requirement foo {\n  id: 1\n  text: a\n  }\n  requirement bar {\n  id: 1\n  text: b\n  }',
  ],
  [
    'sequence-duplicate-participant',
    'sequenceDiagram\n  participant A\n  participant A',
  ],
  ['class-duplicate-class', 'classDiagram\n  class Foo\n  class Foo'],
  [
    'no-duplicate-methods',
    'classDiagram\n  class Foo {\n    +run()\n    +run()\n  }',
  ],
  ['pie-duplicate-label', 'pie\n  "A" : 40\n  "A" : 10'],
  [
    'state-duplicate-state',
    'stateDiagram-v2\n  state "X" as s1\n  state "Y" as s1',
  ],
  ['state-duplicate-transition', 'stateDiagram-v2\n  A --> B\n  A --> B'],
  [
    'er-duplicate-attribute',
    'erDiagram\n  CAR {\n    string name\n    string name\n  }',
  ],
  [
    'er-duplicate-entity',
    'erDiagram\n  CAR {\n    string name\n  }\n  CAR {\n    string colour\n  }',
  ],
  [
    'gantt-duplicate-task-id',
    'gantt\n  title T\n  section S\n  A :a1, 2024-01-01, 1d\n  B :a1, 2024-01-02, 1d',
  ],
  ['mindmap-duplicate-sibling', 'mindmap\n  root\n    Child\n    Child'],
  [
    'gitgraph-duplicate-commit-id',
    'gitGraph\n  commit id: "a"\n  commit id: "a"',
  ],
  [
    'gitgraph-duplicate-tag',
    'gitGraph\n  commit tag: "v1"\n  commit tag: "v1"',
  ],
  [
    'architecture-duplicate-edge',
    'architecture-beta\n  group g\n  service a(disk) in g\n  service b(disk) in g\n  a:R --> L:b\n  a:R --> L:b',
  ],
  [
    'quadrant-duplicate-point',
    'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.1, 0.2]\n  A: [0.3, 0.4]',
  ],
  [
    'quadrant-duplicate-quadrant',
    'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  quadrant-1 X\n  quadrant-1 Y',
  ],
  ['c4-duplicate-id', 'C4Context\n  Person(a, "A")\n  Person(a, "B")'],
  [
    'radar-min-above-max',
    'radar-beta\n  axis a, b, c\n  curve c1{1, 2, 3}\n  max 1\n  min 5',
  ],
  ['setting-replaced', 'pie\n  title T1\n  "a" : 1\n  title T2'],
  [
    'gantt-date-format-replaced',
    'gantt\n  dateFormat DD-MM-YYYY\n  A : 01-02-2024, 1d\n  dateFormat YYYY-MM-DD',
  ],
  [
    'node-in-two-containers',
    'flowchart TD\n  subgraph a\n    A\n  end\n  subgraph b\n    A\n  end',
  ],
  [
    'ishikawa-duplicate-sibling',
    'ishikawa-beta\n  P\n    M\n      Same\n      Same',
  ],
];

describe('line citations shift with the fence offset', () => {
  // The rule suite in semantic.test.ts runs on `.mmd` fixtures, where body and
  // file lines coincide — so an identity mapping passes there, and the source
  // scan in that file only proves `fileLine` was *called*. This is the
  // behavioral check: run each citing rule's body standalone and again fenced
  // at a known offset, and require every number it prints — its own position
  // and each one quoted in its message — to move by exactly that offset.
  //
  // Catches a citation that is unmapped, double-mapped, or phrased outside the
  // source scan's "line ${...}" pattern, across all citing rules at once.
  // Deliberately does NOT catch `fileLine` handed the wrong line variable
  // (a wrong line still shifts by the offset) — only a fixed expected number
  // does that, as in "cites the file line, not the body line" above. Nor does
  // it see a citation that is wrongly *suppressed*; see the same-row radar
  // case above.
  const OFFSET = 4; // fence opener on file line 4, so body N is file N + 4

  /** The rule's own line, followed by every line number in its message. */
  const numbers = (d: Diagnostic): number[] => [
    d.line,
    ...[...d.message.matchAll(/line (\d+)/g)].map((m) => Number(m[1])),
  ];

  it.each(CITING_RULES)('%s', async (ruleId, body) => {
    const [bareBlock] = extractMermaidBlocks('x.mmd', body);
    const bare = (await blockToDiagnostics(bareBlock)).filter(
      (d) => d.ruleId === ruleId,
    );
    // Non-vacuity: a fixture that stopped triggering its rule would otherwise
    // make this pass by comparing two empty lists.
    expect(bare.length).toBeGreaterThan(0);
    // Every rule here names a line, so a message with no number means the
    // citation was dropped or reworded past `numbers`.
    expect(numbers(bare[0]).length).toBeGreaterThan(1);

    const fenced = (
      await lintMarkdown(
        'x.md',
        ['# Doc', '', 'Prose.', '```mermaid', body, '```'].join('\n'),
      )
    ).filter((d) => d.ruleId === ruleId);

    expect(fenced).toHaveLength(bare.length);
    expect(numbers(fenced[0])).toEqual(numbers(bare[0]).map((n) => n + OFFSET));
  });
});

describe('parser prose cites file lines, not body lines (mermaid 12)', () => {
  // mermaid 12 only: mermaid 13 errors carry no `raw`, and the one kind of
  // citation its messages hold is handled in validate13.ts.
  // Covers the fence offset reaching the parser's own prose, across every
  // message shape mermaid emits. Why the mapping lives on the finished string
  // rather than at an interpolation site: see `mapParserMessageLines`.
  //
  // The prose under test is `raw`, not `message`: `message` is the translated
  // text, which cites no line at all and so has nothing to map. `raw` is the
  // one field still carrying mermaid's own citations, so it is the one that
  // has to cross the body→file hop.
  const OFFSET = 3; // fence opener on file line 3, so body N is file N + 3
  const fence = (body: string) =>
    ['# Doc', '', '```mermaid', body, '```'].join('\n');

  const syntaxDiag = async (
    path: string,
    text: string,
  ): Promise<Diagnostic> => {
    const errors = (await lintMarkdown12(path, text)).filter(
      (d) => d.ruleId === 'mermaid',
    );
    expect(errors).toHaveLength(1);
    return errors[0];
  };

  const syntaxRaw = async (path: string, text: string): Promise<string> => {
    const { raw } = await syntaxDiag(path, text);
    // Non-vacuity: every fixture here is a parser failure, so a missing `raw`
    // is a regression, not a shape to skip past with `?? ''`.
    expect(raw).toBeDefined();
    return raw as string;
  };

  const linesIn = (message: string): number[] =>
    [...message.matchAll(/on line (\d+)/g)].map((m) => Number(m[1]));

  it('cites the file line, not the body line', async () => {
    // Body line 3 holds the bad arrow; the fence opener is file line 3, so the
    // defect is on file line 6. A fixed number, not a shift — a shift alone
    // cannot tell a mapped citation from a double-mapped one.
    const raw = await syntaxRaw(
      'doc.md',
      fence('flowchart TD\n  A --> B\n  B -> C'),
    );
    expect(raw).toContain('Parse error on line 6:');
    expect(raw).not.toContain('on line 3:');
  });

  it('maps raw citations to file lines but leaves the suggestion alone', async () => {
    // The load-bearing pairing: one diagnostic, one field mapped and one not.
    // Body line 2 is file line 5, so a `raw` still reading 2 means the mapping
    // was dropped — and a `suggestion` reading anything but the author's own
    // corrected line means the citation regex was let loose on quoted source.
    const d = await syntaxDiag(
      'x.md',
      fence('sequenceDiagram\n  Alice->>Bob hello'),
    );
    expect(d.line).toBe(5);
    expect(d.message).toBe('sequence message is missing a colon');
    expect(d.raw).toContain('Parse error on line 5:');
    expect(d.raw).not.toContain('on line 2:');
    expect(d.suggestion).toBe('  Alice->>Bob: hello');
    expect(d.fixable).toBe(true);
  });

  it('leaves a suggestion that reads exactly like a citation untouched', async () => {
    // The hazard `ValidationError.suggestion` documents, made real: a
    // participant named `Parse error on line 2` puts a perfect jison citation —
    // line-leading, whitespace-prefixed, digits and all — at the head of the
    // author's own line. `mapParserMessageLines` would rewrite that 2 to a 5
    // and hand back source the author never wrote, so the only defense is
    // never running it over this field at all.
    //
    // The same diagnostic's `raw` opens with a real citation of the same shape
    // and *does* get mapped, which is what makes this a test of the
    // field-by-field rule rather than of the regex's anchoring.
    const d = await syntaxDiag(
      'x.md',
      fence('sequenceDiagram\n  Parse error on line 2->>Bob hello'),
    );
    expect(d.suggestion).toBe('  Parse error on line 2->>Bob: hello');
    expect(d.raw).toContain('Parse error on line 5:');
  });

  // One body per message shape mermaid emits with a line number in it. The
  // shapes come from two parser families (jison and Langium) that word their
  // errors differently, so a mapping keyed to only one of them silently misses
  // the rest.
  const SHAPES: ReadonlyArray<readonly [string, string]> = [
    ['jison parse error', 'flowchart TD\n  A --> B\n  B -> C'],
    ['jison lexical error', 'quadrantChart\n  title Q\n  bogus ^^^ here'],
    ['langium lexer error', 'pie\n  "A" : 40\n  bogus line here'],
    ['langium parse error', 'gitGraph\n  commit\n  brunch foo'],
  ];

  it.each(SHAPES)('shifts every number in a %s', async (_shape, body) => {
    const bare = await syntaxRaw('x.mmd', body);
    // Non-vacuity: a fixture that stopped producing a numbered message would
    // otherwise pass by comparing two empty lists.
    expect(linesIn(bare).length).toBeGreaterThan(0);

    const fenced = await syntaxRaw('x.md', fence(body));
    expect(linesIn(fenced)).toEqual(linesIn(bare).map((n) => n + OFFSET));
  });

  it('maps every citation when one message carries several', async () => {
    // Langium joins its lexer-error and parser-error groups with a space, so
    // the second citation lands mid-line rather than at the start of one.
    // Mapping only the line-leading citation would leave a single message
    // quoting two different coordinate systems with nothing to tell them apart.
    const raw = await syntaxRaw('x.md', fence('gitGraph\nX\n@@@@'));
    const cited = linesIn(raw);
    expect(cited.length).toBeGreaterThan(1);
    // Body lines 1..3 are file lines 4..6; nothing may still read as 1..3.
    for (const n of cited) expect(n).toBeGreaterThan(OFFSET);
  });

  it('leaves a standalone .mmd message untouched', async () => {
    // The offset is zero for a whole-file block, so mapping must be an
    // identity here rather than shifting by the block's own line.
    const raw = await syntaxRaw('x.mmd', 'flowchart TD\n  A --> B\n  B -> C');
    expect(raw).toContain('Parse error on line 3:');
  });

  it('leaves a non-numeric line reference alone', async () => {
    // radar-beta reports `on line ?, column ?` when it cannot locate the error.
    const raw = await syntaxRaw(
      'x.md',
      fence('radar-beta\n  axis a, b\n  curve x{1, 2'),
    );
    expect(raw).toContain('on line ?');
  });

  it('does not rewrite a line number inside the echoed diagram source', async () => {
    // jison echoes a snippet of the user's own source into the message. A
    // number that appears there is the user's text, not a parser citation, and
    // shifting it would corrupt the echo.
    const raw = await syntaxRaw(
      'x.md',
      fence('flowchart TD\n  X["Lexical error on line 7"]\n  B -> C'),
    );
    // jison truncates the echo, so match only the tail it is guaranteed to keep.
    expect(raw).toContain('on line 7"');
  });

  it('does not rewrite line numbers in a body echoed verbatim', async () => {
    // An unrecognized diagram type makes mermaid quote the whole body back and
    // cite no line at all, so there is nothing to map and everything to break.
    const body = 'notADiagram\n  Parse error on line 9: whatever';
    const raw = await syntaxRaw('x.md', fence(body));
    expect(raw).toContain('No diagram type detected');
    expect(raw).toContain('Parse error on line 9:');
  });

  it('maps treeView module citations to file lines and agrees with diagnostic line', async () => {
    const md = [
      '# Title',
      '',
      'Some prose here.',
      '',
      'More prose.',
      '',
      '```mermaid',
      'treeView-beta',
      '  root',
      '  ├── a',
      '  └── b',
      '```',
    ].join('\n');
    const d = await syntaxDiag('tree.md', md);
    // Fence opener is on file line 7; defect is on body line 2 ("  root") -> file line 9.
    expect(d.line).toBe(9);
    expect(d.raw).toContain('Line 9: Unexpected indentation');
    expect(d.raw).not.toContain('Line 2:');
    expect(d.message).toContain('Line 9: Unexpected indentation');
    expect(d.message).not.toContain('Line 2:');
  });

  it('maps treeView empty node citations to file lines', async () => {
    const md = [
      '# Title',
      '',
      '```mermaid',
      'treeView-beta',
      'root',
      '├── a',
      '└── ',
      '```',
    ].join('\n');
    const d = await syntaxDiag('tree-empty.md', md);
    // Fence opener is on file line 3; defect is on body line 4 -> file line 7.
    expect(d.line).toBe(7);
    expect(d.raw).toContain('Line 7: Empty node');
    expect(d.raw).not.toContain('Line 4:');
    expect(d.message).toContain('Line 7: Empty node');
    expect(d.message).not.toContain('Line 4:');
  });

  it('maps usecase-beta trailing citations to file lines', async () => {
    const md = [
      '# Title',
      '',
      '```mermaid',
      'usecase-beta',
      '  actor A',
      '  @@@@',
      '```',
    ].join('\n');
    const d = await syntaxDiag('usecase.md', md);
    // Fence opener is on file line 3; defect is on body line 3 -> file line 6.
    expect(d.line).toBe(6);
    expect(d.column).toBe(3);
    expect(d.raw).toContain(' at line 6, column 3 [');
    // The parser's wording is translated, and the translation cites no line.
    expect(d.message).toBe('expected the end of the diagram, found `@`');
  });

  it('maps both citations in a usecase-beta declaration conflict', async () => {
    const md = [
      '# Title',
      '',
      '```mermaid',
      'usecase-beta',
      '  actor User("A")',
      '  actor User("B")',
      '```',
    ].join('\n');
    const d = await syntaxDiag('usecase.md', md);
    // The repeat (body line 3) is the defect, not the first declaration.
    expect(d.line).toBe(6);
    expect(d.column).toBe(9);
    // A post-parse check's own prose passes through, both citations mapped.
    expect(d.message).toBe(
      "ID 'User' has conflicting labels at line 6, column 9 [39,43); previous declaration at line 5, column 9 [21,25)",
    );
  });

  it('maps the eventmodeling duplicate-frame citation to a file line', async () => {
    const md = [
      '# Title',
      '',
      '```mermaid',
      'eventmodeling',
      '  %% the first screen',
      '  tf 1 ui A',
      '  tf 1 ui B',
      '```',
    ].join('\n');
    const d = await syntaxDiag('em.md', md);
    // Fence opener is on file line 3; the repeat is on body line 4 -> file line 7.
    expect(d.line).toBe(7);
    expect(d.message).toBe('Duplicate event modeling frame ID "1" on line 7');
    expect(d.raw).toBe(d.message);
  });

  it('carries no raw or suggestion on a structural defect', async () => {
    // An unclosed fence never reaches a parser, so there is no mermaid prose to
    // map and no corrected line to offer. Both fields must stay absent rather
    // than surfacing a stale or empty string.
    const d = await syntaxDiag('x.md', '# Doc\n\n```mermaid\nflowchart TD\n');
    expect(d.raw).toBeUndefined();
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });
});

describe('diagram-level errors land inside the diagram', () => {
  // mindmap's "only one root" is not a parse error: the diagram parses, and the
  // module's own check rejects what it built. mermaid attaches no position, so
  // the diagnostic used to collapse onto the fence. Core recovers the line by
  // re-parsing prefixes of the body — see `bisectedLine`. Both surfaces are
  // covered because the body→file hop differs between them.
  const BODY = 'mindmap\n  root((A))\n  root((B))\n  root((C))';

  const syntaxErrors = async (path: string, text: string) =>
    (await lintMarkdown(path, text)).filter((d) => d.ruleId === 'mermaid');

  it('blames the second root inside a fenced block', async () => {
    const text = ['# Doc', '', '```mermaid', BODY, '```'].join('\n');
    const errors = await syntaxErrors('doc.md', text);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('only one root');
    // Body line 3 holds the second root; the fence opener is file line 3, so
    // the defect is file line 6 — and no longer the opener it fell back to.
    expect(errors[0].line).toBe(6);
  });

  it('blames the second root in a standalone .mmd file', async () => {
    const errors = await syntaxErrors('x.mmd', BODY);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(3);
    expect(errors[0].column).toBe(3);
  });
});

describe('suppression', () => {
  const md = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\n\`\`\`\n`;

  it('suppresses a semantic finding with -disable-next-line', async () => {
    const withoutDirective = await lintMarkdown(
      'a.md',
      md('flowchart LR\n  A[x] --> B\n  A[y] --> C'),
    );
    expect(withoutDirective.some((d) => d.ruleId === 'duplicate-ids')).toBe(
      true,
    );

    const withDirective = await lintMarkdown(
      'a.md',
      md(
        'flowchart LR\n  A[x] --> B\n%% mermaid-lint-disable-next-line duplicate-ids: upstream\n  A[y] --> C',
      ),
    );
    expect(withDirective.some((d) => d.ruleId === 'duplicate-ids')).toBe(false);
  });

  it('suppresses every rule in the diagram with -disable-diagram all', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram all: vendored\ngraph LR\n  A[x] --> B\n  A[y] --> C',
      ),
    );
    // Asserting on the full list (not just `warning`-severity diagnostics)
    // matters here: `graph LR` triggers the warn-severity `prefer-flowchart`,
    // but the duplicate `A` id triggers the *error*-severity `duplicate-ids`.
    // A filter that only looked at warnings could pass even if `all` failed
    // to suppress error-severity findings.
    expect(diags).toEqual([]);
  });

  it('does not suppress syntax errors via `all`', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram all: vendored\nflowchart LR\n  A -->',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(true);
  });

  it('suppresses a syntax error when `mermaid` is named at diagram scope', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram mermaid: parser lags\nflowchart LR\n  A -->',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(false);
  });

  it('never suppresses an unclosed fence, even with -disable-file mermaid', async () => {
    // Structural errors describe the document, not the diagram. An unclosed
    // fence has no parseable body, so no `%%` directive can reach it — making
    // -disable-file the only lever, and a blunt enough one to hide broken
    // Markdown forever. See `ValidationError.structural`.
    const text =
      '<!-- mermaid-lint-disable-file mermaid: vendored -->\n\n' +
      '# Doc\n\n```mermaid\nflowchart LR\n  A --> B\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(true);
    // ...and because it suppressed nothing, it is also reported stale. That
    // reads oddly next to the error it tried to silence, but it is the honest
    // answer: this directive can never suppress a structural error, so saying
    // so is what tells the user to delete it rather than keep expecting it to
    // work. Asserted explicitly so the pairing is a decision, not an accident.
    expect(diags.filter((d) => d.ruleId === 'suppression-unused')).toHaveLength(
      1,
    );
  });

  it('reports an unclosed non-mermaid fence that hides mermaid fences', async () => {
    // One error at the fence that never closes (line 3), not one per hidden
    // diagram, and nothing from inside it: the self-loop below is code now.
    const text =
      '# Doc\n\n```text\nsome output\n\n' +
      '```mermaid\nflowchart LR\n  a --> a\n```\n';
    const diags = await lintMarkdown('a.md', text, { strict: true });
    expect(diags).toHaveLength(1);
    expect(diags[0]).toMatchObject({
      line: 3,
      column: 1,
      ruleId: 'mermaid',
      severity: 'error',
    });
    expect(diags[0].message).toContain('is not closed before');
    expect(diags[0].raw).toBeUndefined();
  });

  it('never suppresses that fence either, even with -disable-file mermaid', async () => {
    const text =
      '<!-- mermaid-lint-disable-file mermaid: vendored -->\n\n' +
      '```text\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(true);
  });

  it('never suppresses an empty block, even with -disable-file mermaid', async () => {
    const text =
      '<!-- mermaid-lint-disable-file mermaid: vendored -->\n\n' +
      '```mermaid\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(true);
    expect(diags.filter((d) => d.ruleId === 'suppression-unused')).toHaveLength(
      1,
    );
  });

  it('still suppresses a real parse error at file scope', async () => {
    // Guards the inverse of the two above: exempting structural errors must
    // not have exempted genuine diagram-parse failures too.
    const text = `<!-- mermaid-lint-disable-file mermaid: parser lags -->\n\n${md('flowchart LR\n  A -->')}`;
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(false);
  });

  it('applies a document-level directive to every block', async () => {
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored docs -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(false);
  });

  it('reports an unknown rule id in a directive', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram duplicat-ids: typo\nflowchart LR\n  A --> B',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'suppression-unknown-rule')).toBe(
      true,
    );
  });

  it('reports a directive with no reason as malformed', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram duplicate-ids\nflowchart LR\n  A --> B',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'suppression-malformed')).toBe(true);
  });

  it('reports a directive that suppressed nothing', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram no-self-loop: stale\nflowchart LR\n  A --> B',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(true);
  });

  it('reports directive diagnostics at the directive line', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        'flowchart LR\n%% mermaid-lint-disable-diagram duplicat-ids: typo\n  A --> B',
      ),
    );
    const finding = diags.find((d) => d.ruleId === 'suppression-unknown-rule');
    // Fence opener is line 3, so body line 2 is document line 5.
    expect(finding?.line).toBe(5);
  });

  it('reports a broken file directive once for the whole document, at the HTML comment line', async () => {
    const text =
      '# Doc\n\n' +
      '<!-- mermaid-lint-disable-file duplicat-ids: typo -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
      '```mermaid\nflowchart LR\n  C --> D\n```\n\n' +
      '```mermaid\nflowchart LR\n  E --> F\n```\n\n' +
      '```mermaid\nflowchart LR\n  G --> H\n```\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter(
      (d) => d.ruleId === 'suppression-unknown-rule',
    );
    expect(findings).toHaveLength(1);
    // `# Doc` is line 1, a blank line 2, so the HTML comment is line 3 - not
    // any block's fence-opener line.
    expect(findings[0].line).toBe(3);
  });

  it('lets a meta-rule directive suppress another directive naming an unknown rule, without becoming unused itself', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram suppression-unknown-rule: shush\n' +
          'flowchart LR\n' +
          '%% mermaid-lint-disable-diagram duplicat-ids: typo\n' +
          '  A --> B',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'suppression-unknown-rule')).toBe(
      false,
    );
    // Naming the meta-rule and having it actually fire must not itself be
    // flagged as a suppression directive that suppressed nothing.
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('does not let a malformed directive suppress the diagnostic reporting its own malformedness', async () => {
    // This directive both is malformed (no reason) and names the very
    // meta-rule that would report that. It must still be reported: a
    // problem-carrying directive is inert to `isSuppressed`.
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-diagram suppression-malformed\nflowchart LR\n  A --> B',
      ),
    );
    expect(diags.some((d) => d.ruleId === 'suppression-malformed')).toBe(true);
  });

  it('does not treat a file directive inside a fenced code block as live', async () => {
    // Documentation showing the directive syntax, e.g. this project's own
    // docs/semantic-rules.md, must not become a live suppression.
    const text =
      '# Doc\n\n' +
      '```markdown\n<!-- mermaid-lint-disable-file duplicate-ids: example -->\n```\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(true);
    expect(diags.some((d) => d.ruleId?.startsWith('suppression-'))).toBe(false);
  });

  it('does not treat a file directive inside an inline code span as live', async () => {
    const text =
      '# Doc\n\n' +
      '| Directive | Scope |\n' +
      '|---|---|\n' +
      '| `<!-- mermaid-lint-disable-file <rules>: <reason> -->` | every diagram |\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(true);
    expect(diags.some((d) => d.ruleId?.startsWith('suppression-'))).toBe(false);
  });

  it('still honors a real file directive outside any fence or code span', async () => {
    const text =
      '# Doc\n\n' +
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(false);
  });

  it('reports a bare `%% mermaid-lint-disable` as one suppression-malformed diagnostic, not two', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md('%% mermaid-lint-disable\nflowchart LR\n  A --> B'),
    );
    const malformed = diags.filter((d) => d.ruleId === 'suppression-malformed');
    expect(malformed).toHaveLength(1);
  });

  it('reports `-disable-file` used as a %% body comment as wrong-scope, not silently ignored', async () => {
    const diags = await lintMarkdown(
      'a.md',
      md(
        '%% mermaid-lint-disable-file duplicate-ids: reason\nflowchart LR\n  A --> B',
      ),
    );
    const finding = diags.find((d) => d.ruleId === 'suppression-malformed');
    expect(finding?.message).toContain('mermaid-lint-disable-file');
    expect(finding?.message).toContain('HTML comment');
  });

  it('reports a line-scope keyword used as an HTML comment as wrong-scope, not silently ignored', async () => {
    const text =
      '# Doc\n\n' +
      '<!-- mermaid-lint-disable-next-line duplicate-ids: reason -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    const finding = diags.find((d) => d.ruleId === 'suppression-malformed');
    expect(finding?.message).toContain('mermaid-lint-disable-next-line');
    expect(finding?.message).toContain('%%');
    // The wrong-scope HTML comment doesn't suppress the duplicate id either.
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(true);
  });

  it('reports a stale file directive once for the whole document, at the HTML comment line', async () => {
    const text =
      '# Doc\n\n' +
      '<!-- mermaid-lint-disable-file duplicate-ids: no longer needed -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
      '```mermaid\nflowchart LR\n  C --> D\n```\n\n' +
      '```mermaid\nflowchart LR\n  E --> F\n```\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings).toHaveLength(1);
    // `# Doc` is line 1, blank line 2, so the HTML comment is line 3 - not any
    // block's fence-opener line.
    expect(findings[0].line).toBe(3);
    expect(findings[0].column).toBe(1);
    expect(findings[0].message).toContain('in this document');
  });

  it('does not report a file directive that suppressed something', async () => {
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('does not report a file directive that fired in only one of several blocks', async () => {
    // The whole point of unioning per-block usage: from block 1's index alone
    // this directive looks unused.
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: vendored -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
      '```mermaid\nflowchart LR\n  C --> D\n```\n\n' +
      '```mermaid\nflowchart LR\n  E[x] --> F\n  E[y] --> G\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'duplicate-ids')).toBe(false);
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('reports a file directive in a document with no mermaid blocks at all', async () => {
    const text =
      '# Doc\n\n<!-- mermaid-lint-disable-file all: leftover -->\n\nprose only\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(3);
  });

  it('does not report a file directive that suppressed another file directive problem', async () => {
    const text =
      '<!-- mermaid-lint-disable-file suppression-unknown-rule: shush -->\n' +
      '<!-- mermaid-lint-disable-file duplicat-ids: typo -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'suppression-unknown-rule')).toBe(
      false,
    );
    // The meta-rule directive fired, so it is not itself stale. The typo'd
    // directive carries a problem and is inert, so it is never "unused".
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('reports a file-scope `all` directive when the only finding is a syntax error', async () => {
    // `all` deliberately excludes `mermaid` (see RULE_IDS_EXCLUDED_FROM_ALL),
    // so over a document whose only problem is a parse error it really did
    // suppress nothing. Suppressing that error takes naming `mermaid`.
    const text =
      '<!-- mermaid-lint-disable-file all: vendored -->\n\n' +
      '```mermaid\nflowchart LR\n  A -->|broken\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'mermaid')).toBe(true);
    expect(diags.filter((d) => d.ruleId === 'suppression-unused')).toHaveLength(
      1,
    );
  });

  it('marks both of two identical file directives used when the rule fires', async () => {
    // `isSuppressed` deliberately has no early break, so every matching
    // directive is marked used — otherwise the second copy would look stale
    // purely because the first one matched first.
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: r1 -->\n' +
      '<!-- mermaid-lint-disable-file duplicate-ids: r2 -->\n\n' +
      '```mermaid\nflowchart LR\n  A[x] --> B\n  A[y] --> C\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags).toEqual([]);
  });

  it('reports both of two identical file directives when the rule never fires', async () => {
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: r1 -->\n' +
      '<!-- mermaid-lint-disable-file duplicate-ids: r2 -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings.map((d) => d.line)).toEqual([1, 2]);
  });

  it('reports a file directive naming a rule that is off by default', async () => {
    // The known false-positive mode: `no-orphan-nodes` is `off`, so it is
    // never queried and the directive looks stale even though the diagram has
    // an orphan. The hedged wording exists for exactly this.
    const text =
      '<!-- mermaid-lint-disable-file no-orphan-nodes: shush -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n  Z\n```\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain('may be off');
  });

  it('does not also report a wrong-scope HTML comment as unused', async () => {
    // It already carries a `wrong-scope` problem, which makes it inert — a
    // directive is reported as broken or as stale, never as both.
    const text =
      '<!-- mermaid-lint-disable-next-line duplicate-ids: r -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n';
    const diags = await lintMarkdown('a.md', text);
    expect(diags.some((d) => d.ruleId === 'suppression-malformed')).toBe(true);
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('reports a stale file directive at the right line in a CRLF document', async () => {
    const text =
      '# Doc\r\n\r\n' +
      '<!-- mermaid-lint-disable-file duplicate-ids: stale -->\r\n\r\n' +
      '```mermaid\r\nflowchart LR\r\n  A --> B\r\n```\r\n';
    const diags = await lintMarkdown('a.md', text);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(3);
  });

  it('returns no diagnostics for a document with neither blocks nor HTML comments', async () => {
    // Covers the false branch of the `<!--` fast path that guards the
    // no-blocks `parseFileDirectives` fallback.
    expect(
      await lintMarkdown('a.md', '# just prose\n\nnothing here\n'),
    ).toEqual([]);
  });

  it('returns no diagnostics for a non-directive HTML comment with no blocks', async () => {
    expect(
      await lintMarkdown('a.md', '# Doc\n\n<!-- TODO: something -->\n'),
    ).toEqual([]);
  });

  it('does not report a file directive as unused for a .mmd file', async () => {
    // `.mmd` is a whole-file diagram, not Markdown - HTML comments in it are
    // diagram content, never directives.
    const diags = await lintMarkdown(
      'a.mmd',
      '<!-- mermaid-lint-disable-file duplicate-ids: n/a -->\nflowchart LR\n  A --> B',
    );
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });
});

describe('blockToDiagnostics and file-scope directives', () => {
  it('never reports a stale file directive, however many blocks it is called for', async () => {
    // Per-block callers can't answer "unused document-wide" - a directive that
    // fires in block 3 looks unused from block 1 - so blockToDiagnostics stays
    // silent rather than reporting it once per block. See its doc comment.
    const text =
      '<!-- mermaid-lint-disable-file duplicate-ids: stale -->\n\n' +
      '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
      '```mermaid\nflowchart LR\n  C --> D\n```\n';
    const blocks = extractMermaidBlocks('a.md', text);
    expect(blocks).toHaveLength(2);
    const diags = (
      await Promise.all(blocks.map((b) => blockToDiagnostics(b)))
    ).flat();
    expect(diags.some((d) => d.ruleId === 'suppression-unused')).toBe(false);
  });

  it('still reports a stale body-scope directive per block', async () => {
    const text =
      '```mermaid\n%% mermaid-lint-disable-diagram no-self-loop: stale\nflowchart LR\n  A --> B\n```\n';
    const [block] = extractMermaidBlocks('a.md', text);
    const diags = await blockToDiagnostics(block);
    const findings = diags.filter((d) => d.ruleId === 'suppression-unused');
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toContain('nothing here');
  });
});

describe('dogfooding: this repo lints clean', () => {
  it('README.md has no suppression-* diagnostics', async () => {
    const text = readFileSync(resolve(repoRoot, 'README.md'), 'utf8');
    const diags = await lintMarkdown('README.md', text);
    const suppressionDiags = diags.filter((d) =>
      d.ruleId.startsWith('suppression-'),
    );
    expect(suppressionDiags).toEqual([]);
  });

  it('docs/semantic-rules.md has no suppression-* diagnostics', async () => {
    const text = readFileSync(
      resolve(repoRoot, 'docs/semantic-rules.md'),
      'utf8',
    );
    const diags = await lintMarkdown('docs/semantic-rules.md', text);
    const suppressionDiags = diags.filter((d) =>
      d.ruleId.startsWith('suppression-'),
    );
    expect(suppressionDiags).toEqual([]);
  });
});

describe('lintDocument', () => {
  const staleText =
    '# Doc\n\n' +
    '<!-- mermaid-lint-disable-file duplicate-ids: no longer needed -->\n\n' +
    '```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
    '```mermaid\nflowchart LR\n  C --> D\n```\n\n' +
    '```mermaid\nflowchart LR\n  E --> F\n```\n';
  const proseText =
    '# Doc\n\n<!-- mermaid-lint-disable-file all: leftover -->\n\nprose only\n';
  const mmdText = 'flowchart LR\n  A --> B\n';

  it('separates a stale file directive into document', async () => {
    const result = await lintDocument('a.md', staleText);
    expect(result.blocks).toHaveLength(3);
    for (const b of result.blocks) {
      expect(b.diagnostics.some((d) => d.ruleId === 'suppression-unused')).toBe(
        false,
      );
    }
    expect(result.document).toHaveLength(1);
    expect(result.document[0].ruleId).toBe('suppression-unused');
    expect(result.document[0].line).toBe(3);
    expect(result.document[0].column).toBe(1);
  });

  it('returns a document finding for a diagram-less file', async () => {
    const result = await lintDocument('a.md', proseText);
    expect(result.blocks).toEqual([]);
    expect(result.document).toHaveLength(1);
    expect(result.document[0].ruleId).toBe('suppression-unused');
    expect(result.document[0].line).toBe(3);
  });

  it('has no document findings for .mmd', async () => {
    const result = await lintDocument('a.mmd', mmdText);
    expect(result.blocks).toHaveLength(1);
    expect(result.document).toEqual([]);
  });

  it('matches lintMarkdown', async () => {
    for (const [path, text] of [
      ['a.md', staleText],
      ['a.md', proseText],
      ['a.mmd', mmdText],
    ]) {
      const r = await lintDocument(path, text);
      expect(await lintMarkdown(path, text)).toEqual([
        ...r.blocks.flatMap((b) => b.diagnostics),
        ...r.document,
      ]);
    }
  });
});

describe('a .mmd file is parsed as written, final line breaks included', () => {
  const syntaxErrors = async (path: string, text: string) =>
    (await lintMarkdown(path, text, { semantic: false })).filter(
      (d) => d.ruleId === SYNTAX_RULE_ID,
    );

  // mermaid.js accepts each of these and rejects the same text without its
  // final line break: a header with nothing under it, and a `%%` comment or
  // directive mermaid leaves in the text, which only a line break ends.
  it.each([
    ['a bare header', 'ishikawa\n'],
    ['a bare header, CRLF', 'ishikawa\r\n'],
    ['a bare header and a blank line', 'ishikawa\n\n'],
    ['a bare header and a blank line, CRLF', 'ishikawa\r\n\r\n'],
    ['a comment on the header line', 'cynefin-beta %% C4Component\n'],
    ['a bare header under frontmatter', '---\ntitle: 7\n---\nishikawa\n'],
    ['a directive ending the last line', 'packet\n0:"A"%%{! C4Dynamic}%%\n'],
  ])('accepts %s', async (_name, text) => {
    expect(await syntaxErrors('a.mmd', text)).toEqual([]);
  });

  it('still rejects a file that has no final line break', async () => {
    const errors = await syntaxErrors('a.mmd', 'ishikawa');
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(1);
  });

  // mermaid's own `run()` trims a diagram's text before parsing it, so a
  // fence body is judged without the line break that precedes the closer.
  it.each([
    ['LF', '```mermaid\nishikawa\n```\n'],
    ['CRLF', '```mermaid\r\nishikawa\r\n```\r\n'],
  ])('leaves a fence as it was (%s)', async (_name, text) => {
    const errors = await syntaxErrors('a.md', text);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(2);
  });

  // The final line break puts mermaid 12's end of input on the empty line
  // below the diagram, which is not a line of the file. mermaid 13 blames the
  // unclosed opener instead, so the question does not come up there.
  const END_OF_INPUT = [
    ['LF', 'flowchart TD\nsubgraph x\nA\n'],
    ['CRLF', 'flowchart TD\r\nsubgraph x\r\nA\r\n'],
    ['blank lines at the end', 'flowchart TD\nsubgraph x\nA\n\n\n'],
    ['no final line break', 'flowchart TD\nsubgraph x\nA'],
  ] as const;

  it.each(END_OF_INPUT)(
    'keeps an end-of-input error on the last line on mermaid 12 (%s)',
    async (_n, text) => {
      const syntaxErrors12 = async (path: string, source: string) =>
        (await lintMarkdown12(path, source, { semantic: false })).filter(
          (d) => d.ruleId === SYNTAX_RULE_ID,
        );
      const errors = await syntaxErrors12('a.mmd', text);
      expect(errors).toHaveLength(1);
      expect(errors[0].line).toBe(3);
      expect(errors[0].raw).toContain('Parse error on line 3:');
      const fenced = await syntaxErrors12(
        'a.md',
        `\`\`\`mermaid\n${text.trimEnd()}\n\`\`\`\n`,
      );
      expect(fenced.map((d) => d.line)).toEqual([4]);
    },
  );

  it.each(END_OF_INPUT)(
    'reports an unclosed block at its opener, in a file and in a fence (%s)',
    async (_n, text) => {
      const errors = await syntaxErrors('a.mmd', text);
      expect(errors).toHaveLength(1);
      expect(errors[0].line).toBe(2);
      const fenced = await syntaxErrors(
        'a.md',
        `\`\`\`mermaid\n${text.trimEnd()}\n\`\`\`\n`,
      );
      expect(fenced.map((d) => d.line)).toEqual([3]);
    },
  );
});

describe('lintMarkdown with a project mermaid', () => {
  it("reports the project mermaid's rejection at the body line, in file coordinates", async () => {
    const baseDir = await makeMermaidProject({
      version: '12.9.0',
      accept: 'NEVER',
    });
    const md = '# Title\n\n```mermaid\ngraph TD\n  A-->B\n```\n';
    const diags = await lintMarkdown('a.md', md, {
      mermaid: { from: 'project', baseDir },
    });
    // `graph` also draws a semantic `prefer-flowchart` warning.
    const syntax = diags.filter((d) => d.ruleId === 'mermaid');
    expect(syntax).toHaveLength(1);
    expect(syntax[0].severity).toBe('error');
    // The stub cites line 1 of the body, which is file line 4.
    expect(syntax[0].line).toBe(4);
  });
});

describe("mermaid 13's warnings (mermaid/<CODE>)", () => {
  const body =
    'flowchart LR\n  cart[Cart] --> checkout[Checkout]\n  style pay fill:#cfc\n';
  const fenced = (b: string) => `# Title\n\n\`\`\`mermaid\n${b}\`\`\`\n`;
  const warnings = (diags: Diagnostic[]) =>
    diags.filter((d) => d.ruleId.startsWith('mermaid/'));

  it("reports a warning inside a fenced block on the file's line", async () => {
    const [d, ...rest] = warnings(await lintMarkdown('a.md', fenced(body)));
    expect(rest).toEqual([]);
    // The fence opens on line 3; the `style` line is body line 3.
    expect(d).toMatchObject({
      line: 6,
      column: 9,
      severity: 'warning',
      ruleId: 'mermaid/STYLE_UNKNOWN_NODE',
    });
    expect(d.message).not.toContain('STYLE_UNKNOWN_NODE');
  });

  it('is silenced by a suppression directive', async () => {
    const suppressed = body.replace(
      '  style',
      '  %% mermaid-lint-disable-next-line mermaid-warnings: styled later\n  style',
    );
    expect(await lintMarkdown('a.md', fenced(suppressed))).toEqual([]);
  });

  it('is silenced by "mermaid-warnings": "off"', async () => {
    const rules = resolveRules({ rules: { 'mermaid-warnings': 'off' } });
    expect(await lintMarkdown('a.md', fenced(body), {}, rules)).toEqual([]);
  });

  it('fails the run under strict only', async () => {
    const diags = await lintMarkdown('a.md', fenced(body));
    expect(warnings(diags)).toHaveLength(1);
    expect(selectFailures(diags)).toEqual([]);
    expect(selectFailures(diags, true)).toEqual(warnings(diags));
  });
});

describe('the type of a block whose frontmatter is not first', () => {
  const text = '%% note\n---\ntitle: T\n---\nflowchart LR\n  A --> B\n';

  it('is the type below the frontmatter on mermaid 13, which draws it', async () => {
    const { blocks } = await lintDocument('a.mmd', text);
    expect(blocks.map((b) => b.block.type)).toEqual(['flowchart']);
  });

  it('stays `---` on mermaid 12, which does not draw it', async () => {
    const { blocks } = await lintDocument('a.mmd', text, {
      mermaid: MERMAID_12,
    });
    expect(blocks.map((b) => b.block.type)).toEqual(['---']);
  });
});
