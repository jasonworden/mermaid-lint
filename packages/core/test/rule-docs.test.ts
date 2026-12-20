import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_TYPE_INFO,
  type DiagramTypeInfo,
  getDiagramTypeInfo,
} from '../src/diagram-types.js';
import {
  ALL_RULE_IDS,
  REMOVED_RULES,
  RULE_GROUPS,
  RULE_METADATA,
  type RuleGroup,
  type RuleId,
  type RuleMetadata,
  ruleDocsUrl,
} from '../src/rules.js';

const repoRoot = resolve(import.meta.dirname, '../../..');

type MarkdownRow = Record<string, string>;

function readRepoFile(path: string): string {
  return readFileSync(resolve(repoRoot, path), 'utf8');
}

function extractSection(markdown: string, heading: string): string {
  const start = markdown.indexOf(heading);
  expect(start, `Expected to find heading "${heading}"`).toBeGreaterThanOrEqual(
    0,
  );

  const afterHeading = markdown.slice(start + heading.length);
  const nextHeading = afterHeading.search(/\n#{1,2} /);
  return nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading);
}

function parseFirstTable(markdown: string, label: string): MarkdownRow[] {
  const lines = markdown
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'));

  expect(
    lines.length,
    `Expected ${label} to contain a Markdown table`,
  ).toBeGreaterThanOrEqual(2);

  const headers = splitTableRow(lines[0]);
  const separator = splitTableRow(lines[1]);
  expect(
    separator.every((cell) => /^:?-{3,}:?$/.test(cell)),
    `Expected ${label} table to have a separator row`,
  ).toBe(true);

  return lines.slice(2).map((line) => {
    const cells = splitTableRow(line);
    expect(
      cells.length,
      `Expected ${label} row to have ${headers.length} cells: ${line}`,
    ).toBe(headers.length);
    return Object.fromEntries(
      headers.map((header, index) => [header, cells[index]]),
    );
  });
}

function splitTableRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function keywordValues(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

/** The page of a rule group on the docs site, which docs-site generates. */
function groupDocsUrl(group: RuleGroup): string {
  return `https://mermaidlint.com/rules/${group.id}/`;
}

/**
 * The groups that are not one diagram type, so have no row in
 * docs/diagram-types.md. docs-site's group-pages.ts keeps the same list.
 */
const CROSS_CUTTING_GROUPS = [
  'general',
  'embedded',
  'accessibility',
  'mermaid',
  'suppressions',
];

/** The canonical type of a keyword, or of a `railroad-*` scope pattern. */
function canonicalType(keyword: string): string | undefined {
  const exact = keyword.endsWith('-*')
    ? `${keyword.slice(0, -2)}-beta`
    : keyword;
  return getDiagramTypeInfo(exact)?.type;
}

describe('semantic rule documentation coverage', () => {
  it('keeps docs/semantic-rules.md in sync with rule metadata', () => {
    const docs = readRepoFile('docs/semantic-rules.md');
    const rows = parseFirstTable(
      extractSection(docs, '## Rule Reference'),
      'docs/semantic-rules.md Rule Reference',
    );
    // One row per group, in RULE_GROUPS order, each linking to its page.
    expect(rows.map((row) => row['Diagram type'])).toEqual(
      RULE_GROUPS.map((group) => `[${group.title}](${groupDocsUrl(group)})`),
    );

    rows.forEach((row, index) => {
      const group = RULE_GROUPS[index];
      // Each rule is a code span linking to its own page, followed by its
      // default severity when that is not `warn`.
      const expected = group.ruleIds
        .map((ruleId) => {
          const { defaultSeverity }: RuleMetadata = RULE_METADATA[ruleId];
          const mark =
            defaultSeverity === 'warn' ? '' : ` (\`${defaultSeverity}\`)`;
          return `[\`${ruleId}\`](${ruleDocsUrl(ruleId)})${mark}`;
        })
        .join(', ');
      expect(row.Rules, group.title).toBe(expected);
    });

    const listed = rows.flatMap((row) =>
      [...row.Rules.matchAll(/\[`([^`]+)`\]/g)].map((match) => match[1]),
    );
    expect([...listed].sort()).toEqual([...ALL_RULE_IDS].sort());
  });

  it('keeps docs/diagram-types.md listing every diagram type mermaid has', () => {
    const docs = readRepoFile('docs/diagram-types.md');
    const rows = parseFirstTable(docs, 'docs/diagram-types.md');
    const statuses = ['Stable', 'Experimental', 'Syntax only'];
    const documented = new Set<string>();

    for (const row of rows) {
      const keywords = keywordValues(row.Keyword);
      expect(keywords.length, `${row.Type} has a keyword`).toBeGreaterThan(0);
      expect(
        statuses.some((status) => row.Status.startsWith(status)),
        `${row.Type} status "${row.Status}"`,
      ).toBe(true);
      // A *Syntax only* row (the types mermaid 13 added, which mermaid-lint
      // has no rules for) is neither: `json` and `yaml` also have a `-beta`
      // spelling. Every other row is Experimental exactly when every keyword
      // is a `-beta` one.
      if (!row.Status.startsWith('Syntax only')) {
        const experimental = keywords.every((k) => k.endsWith('-beta'));
        expect(row.Status, `${row.Type} status`).toMatch(
          experimental ? /^Experimental/ : /^Stable/,
        );
      }
      for (const keyword of keywords) {
        const info = getDiagramTypeInfo(keyword);
        expect(info, `${keyword} has a DIAGRAM_TYPE_INFO entry`).toBeDefined();
        documented.add((info as DiagramTypeInfo).type);
      }
    }

    const types = [...new Set(DIAGRAM_TYPE_INFO.map((info) => info.type))];
    expect([...documented].sort()).toEqual(types.sort());
  });
  it('lists every removed rule under Removed rules, and only those', () => {
    const docs = readRepoFile('docs/semantic-rules.md');
    const rows = parseFirstTable(
      extractSection(docs, '## Removed rules'),
      'docs/semantic-rules.md Removed rules',
    );
    // One row per REMOVED_RULES entry, in its order, and no row without one.
    expect(rows.map((row) => row.Rule)).toEqual(
      Object.keys(REMOVED_RULES).map((id) => `\`${id}\``),
    );
    for (const row of rows) {
      const id = row.Rule.slice(1, -1);
      const removed = REMOVED_RULES[id];
      expect(row['Removed in'], id).toBe(removed.since);
      // The registry's reason, as a sentence.
      expect(row.Why, id).toBe(
        `${removed.reason[0].toUpperCase()}${removed.reason.slice(1)}.`,
      );
      if (removed.replacedBy === undefined) {
        expect(row['What reports it now'], id).not.toContain('`');
      } else {
        expect(row['What reports it now'], id).toBe(
          `\`${removed.replacedBy}\``,
        );
      }
      // A removed rule has no row in the Rule Reference.
      expect(extractSection(docs, '## Rule Reference'), id).not.toContain(
        `\`${id}\``,
      );
    }
  });

  it('names each type as its rule group does, and links each row to its rules', () => {
    const rows = parseFirstTable(
      readRepoFile('docs/diagram-types.md'),
      'docs/diagram-types.md',
    );
    const typeName = (row: MarkdownRow) =>
      /^\[([^\]]+)\]/.exec(row.Type)?.[1] ?? row.Type;

    for (const group of RULE_GROUPS) {
      const named = rows.filter((row) => typeName(row) === group.title);
      if (CROSS_CUTTING_GROUPS.includes(group.id)) {
        expect(named, `${group.id} is cross-cutting`).toHaveLength(0);
        continue;
      }
      // A diagram type's group has the type's row, under the same name.
      expect(named, `a row named "${group.title}"`).toHaveLength(1);
      const n = group.ruleIds.length;
      expect(named[0].Rules, group.title).toBe(
        `[${n} rule${n === 1 ? '' : 's'}](${groupDocsUrl(group)})`,
      );
    }

    const titles = new Set(RULE_GROUPS.map((group) => group.title));
    for (const row of rows.filter((r) => !titles.has(typeName(r)))) {
      // A type with no group of its own says so, or links to a group whose
      // rules check it (the flowchart rules check agentflow and swimlane).
      if (row.Rules === '—') continue;
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(row.Rules);
      expect(link, `${typeName(row)} Rules cell "${row.Rules}"`).not.toBeNull();
      const [, label, url] = link as RegExpExecArray;
      const group = RULE_GROUPS.find((g) => groupDocsUrl(g) === url);
      expect(group, `${typeName(row)} links to a group page`).toBeDefined();
      expect(label).toBe((group as RuleGroup).title);
      const types = new Set(
        keywordValues(row.Keyword).map((k) => getDiagramTypeInfo(k)?.type),
      );
      // `all but a / b` lists the types the rule leaves out.
      const checks = (group as RuleGroup).ruleIds.some((ruleId) => {
        const scope: string = RULE_METADATA[ruleId].docsScope;
        return (
          !scope.startsWith('all but ') &&
          scope
            .split(' / ')
            .some((part) => types.has(canonicalType(part.trim())))
        );
      });
      expect(
        checks,
        `${label} has a rule whose scope names ${typeName(row)}`,
      ).toBe(true);
    }
  });
});
