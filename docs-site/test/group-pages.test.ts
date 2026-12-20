import { fileURLToPath } from 'node:url';
import { ALL_RULE_IDS, RULE_GROUPS } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import {
  CROSS_CUTTING_GROUPS,
  alsoChecking,
  groupPage,
  groupPages,
  groupRow,
  parseDiagramTypes,
  readDiagramTypes,
} from '../src/content-sync/group-pages';
import { rulePage } from '../src/content-sync/rule-pages';

const root = fileURLToPath(new URL('../../', import.meta.url));
const rows = readDiagramTypes(root);
const group = (id: string) => {
  const found = RULE_GROUPS.find((g) => g.id === id);
  if (!found) throw new Error(`no group ${id}`);
  return found;
};

describe('rule group pages', () => {
  it('generates one page per group, at rules/<group id>, titled as the group', () => {
    const pages = groupPages(root);
    expect(pages.map((p) => p.slug)).toEqual(
      RULE_GROUPS.map((g) => `rules/${g.id}`),
    );
    expect(pages.map((p) => p.title)).toEqual(RULE_GROUPS.map((g) => g.title));
    for (const page of pages) {
      expect(page.description).not.toContain('`');
      expect(
        page.body.startsWith('[← All rules](/rules/#rule-reference)\n'),
      ).toBe(true);
    }
  });

  it('never shares a slug with a rule page', () => {
    for (const g of RULE_GROUPS) {
      expect(ALL_RULE_IDS as readonly string[]).not.toContain(g.id);
    }
  });

  it('links every rule of the group to its page', () => {
    for (const page of groupPages(root)) {
      const g = group(page.slug.slice('rules/'.length));
      for (const ruleId of g.ruleIds) {
        expect(page.body, `${g.id}: ${ruleId}`).toContain(
          `| [\`${ruleId}\`](/rules/${ruleId}/) |`,
        );
      }
    }
  });

  it("finds each diagram type's row by the group's title", () => {
    for (const g of RULE_GROUPS) {
      const row = groupRow(g, rows);
      if (CROSS_CUTTING_GROUPS.includes(g.id)) expect(row).toBeUndefined();
      else expect(row?.name, g.id).toBe(g.title);
    }
  });

  it("shows a type's keyword, status, note and syntax page", () => {
    const { body } = groupPage(group('kanban'), rows);
    expect(body).toContain(
      '| `kanban` | Stable | [Notes](/docs/diagram-types/#kanban) | [mermaid.js.org](https://mermaid.js.org/syntax/kanban.html) |',
    );
    expect(body).toContain('These 4 rules also flag Kanban boards');
    const flowchart = groupPage(group('flowchart'), rows).body;
    expect(flowchart).toContain('| `flowchart` / `graph` | Stable | — |');
  });

  it('lists rules from other groups whose scope names the type', () => {
    const others = alsoChecking(
      group('class'),
      groupRow(group('class'), rows) as NonNullable<
        ReturnType<typeof groupRow>
      >,
    ).map((o) => o.ruleId);
    expect(others).toContain('direction-text-drops-line');
    expect(others).not.toContain('class-duplicate-class');
    // A scope of `all` names no type here.
    expect(others).not.toContain('no-experimental');
    expect(groupPage(group('class'), rows).body).toContain(
      '- [`direction-text-drops-line`](/rules/direction-text-drops-line/), in [General](/rules/general/)',
    );
    // `all but ... / timeline / ...` leaves timeline out.
    const timeline = alsoChecking(
      group('timeline'),
      groupRow(group('timeline'), rows) as NonNullable<
        ReturnType<typeof groupRow>
      >,
    ).map((o) => o.ruleId);
    expect(timeline).not.toContain('require-acc-title');
  });

  it('says a cross-cutting group is not one diagram type', () => {
    const { body } = groupPage(group('suppressions'), rows);
    expect(body).toContain('These 3 rules are not tied to one [diagram type]');
    expect(body).not.toContain('| Keyword |');
  });

  it("links each rule page's group cell to the group page", async () => {
    const { body } = await rulePage('gantt-empty-section');
    expect(body).toContain('| [Gantt chart](/rules/gantt/) |');
  });

  it('fails on a Diagram types table without the columns it reads', () => {
    expect(() =>
      parseDiagramTypes('| Type | Keyword | Status |\n|---|---|---|\n'),
    ).toThrow(/expected the columns/);
  });
});
