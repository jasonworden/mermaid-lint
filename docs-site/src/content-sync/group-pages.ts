import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_RULE_IDS,
  RULE_GROUPS,
  type RuleGroup,
  type RuleId,
  explainRule,
  getDiagramTypeInfo,
} from '@mermaid-lint/core';
import type { GeneratedPage } from './rule-pages.js';

/** The Diagram types page, as the site serves it. */
const DIAGRAM_TYPES_PAGE = '/docs/diagram-types/';

/** The Markdown the types table is read from, relative to the repo root. */
export const DIAGRAM_TYPES_SOURCE = 'docs/diagram-types.md';

/**
 * The groups that are not a diagram type: their rules apply across types, so
 * they have no row in the Diagram types table.
 */
export const CROSS_CUTTING_GROUPS: readonly string[] = [
  'general',
  'embedded',
  'accessibility',
  'mermaid',
  'suppressions',
];

/** One row of the Diagram types table. */
export interface DiagramTypeRow {
  /** The Type cell's link text, e.g. `Gantt chart`. */
  name: string;
  /** The Type cell's link: mermaid's syntax page for the type. */
  syntaxUrl: string;
  /** Every keyword in the Keyword cell, e.g. `flowchart` and `graph`. */
  keywords: string[];
  /** The Status cell without its note link, e.g. `Stable`. */
  status: string;
  /** The anchor of the type's note below the table, e.g. `kanban`. */
  note?: string;
  /** The Rules cell, as written. */
  rules: string;
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * The rows of the first table in `docs/diagram-types.md`, in order. Throws
 * when the table's columns are not the ones this reads, so a reworded header
 * fails the build rather than emptying the group pages.
 */
export function parseDiagramTypes(markdown: string): DiagramTypeRow[] {
  const lines = markdown.split('\n').filter((l) => l.trim().startsWith('|'));
  const header = cells(lines[0] ?? '');
  const expected = ['Type', 'Keyword', 'Status', 'Rules'];
  if (header.join('|') !== expected.join('|')) {
    throw new Error(
      `${DIAGRAM_TYPES_SOURCE}: expected the columns ${expected.join(', ')}, found ${header.join(', ')}`,
    );
  }
  return lines.slice(2).map((line) => {
    const [type, keyword, status, rules] = cells(line);
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(type);
    if (!link) {
      throw new Error(`${DIAGRAM_TYPES_SOURCE}: no syntax link in "${type}"`);
    }
    const note = /\[note\]\(#([\w-]+)\)/.exec(status)?.[1];
    return {
      name: link[1],
      syntaxUrl: link[2],
      keywords: [...keyword.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      status: status.split(',')[0].trim(),
      ...(note === undefined ? {} : { note }),
      rules,
    };
  });
}

/** Reads and parses the Diagram types table from a repo checkout. */
export function readDiagramTypes(repoRoot: string): DiagramTypeRow[] {
  return parseDiagramTypes(
    readFileSync(join(repoRoot, DIAGRAM_TYPES_SOURCE), 'utf8'),
  );
}

/**
 * The row for a group: the one whose Type is the group's title. A group that
 * is a diagram type has exactly one; a cross-cutting group has none.
 */
export function groupRow(
  group: RuleGroup,
  rows: readonly DiagramTypeRow[],
): DiagramTypeRow | undefined {
  const matches = rows.filter((row) => row.name === group.title);
  if (CROSS_CUTTING_GROUPS.includes(group.id)) {
    if (matches.length > 0) {
      throw new Error(
        `group "${group.id}" is cross-cutting but has a Diagram types row`,
      );
    }
    return undefined;
  }
  if (matches.length !== 1) {
    throw new Error(
      `group "${group.id}" needs exactly one Diagram types row named "${group.title}", found ${matches.length}`,
    );
  }
  return matches[0];
}

/** The page of a group, as the site serves it. */
export function groupUrl(group: RuleGroup): string {
  return `/rules/${group.id}/`;
}

/** The canonical type of a keyword, or of a `railroad-*` pattern. */
function canonicalType(keyword: string): string | undefined {
  const exact = keyword.endsWith('-*')
    ? `${keyword.slice(0, -2)}-beta`
    : keyword;
  return getDiagramTypeInfo(exact)?.type;
}

/**
 * The canonical types a rule's `docsScope` names. A part that starts with
 * `all` covers every type and names none here, and `all but a / b` names
 * none at all: the types after it are the ones it leaves out.
 */
export function scopeTypes(ruleId: RuleId): Set<string> {
  const types = new Set<string>();
  const scope: string = explainRule(ruleId).docsScope;
  if (scope.startsWith('all but ')) return types;
  for (const part of scope.split(' / ')) {
    if (part.startsWith('all')) continue;
    const type = canonicalType(part.trim());
    if (type !== undefined) types.add(type);
  }
  return types;
}

/**
 * Rules from other groups whose `docsScope` names one of the row's types,
 * such as `duplicate-ids` (Flowchart) for a class diagram.
 */
export function alsoChecking(
  group: RuleGroup,
  row: DiagramTypeRow,
): { ruleId: RuleId; group: RuleGroup }[] {
  const types = new Set(row.keywords.map(canonicalType));
  return ALL_RULE_IDS.flatMap((ruleId) => {
    if (group.ruleIds.includes(ruleId)) return [];
    const scope = scopeTypes(ruleId);
    if (![...types].some((t) => t !== undefined && scope.has(t))) return [];
    const owner = RULE_GROUPS.find((g) => g.ruleIds.includes(ruleId));
    return owner ? [{ ruleId, group: owner }] : [];
  });
}

/** A rule's default severity, as its own page's table shows it. */
function defaultCell(ruleId: RuleId): string {
  const { defaultSeverity, offByDefaultOn } = explainRule(ruleId);
  const offOn13 = defaultSeverity !== 'off' && offByDefaultOn?.includes(13);
  return offOn13
    ? `\`off\` (\`${defaultSeverity}\` on mermaid 12)`
    : `\`${defaultSeverity}\``;
}

/** A table cell's text: no line breaks or bare pipes. */
function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function ruleTable(ruleIds: readonly RuleId[]): string {
  const rows = ruleIds.map((ruleId) => {
    const { description, docsScope } = explainRule(ruleId);
    return `| [\`${ruleId}\`](/rules/${ruleId}/) | ${defaultCell(ruleId)} | ${cell(docsScope)} | ${cell(description)}. |`;
  });
  return `| Rule | Default | Applies to | What it reports |\n|---|---|---|---|\n${rows.join('\n')}`;
}

/** The row's type in running text, e.g. `sequence diagrams`. */
function plural(row: DiagramTypeRow): string {
  const label = getDiagramTypeInfo(row.keywords[0])?.label;
  if (label === undefined) {
    throw new Error(`no DIAGRAM_TYPE_INFO entry for \`${row.keywords[0]}\``);
  }
  return `${label}s`;
}

function rulesCount(n: number): string {
  return n === 1 ? '1 rule' : `${n} rules`;
}

/** The page for one rule group, at `rules/<group id>`. */
export function groupPage(
  group: RuleGroup,
  rows: readonly DiagramTypeRow[],
): GeneratedPage {
  const row = groupRow(group, rows);
  const parts = ['[← All rules](/rules/#rule-reference)'];
  if (row) {
    const keywords = row.keywords.map((k) => `\`${k}\``).join(' / ');
    const notes = row.note ? `[Notes](${DIAGRAM_TYPES_PAGE}#${row.note})` : '—';
    parts.push(
      `| Keyword | Status | Notes | Syntax |\n|---|---|---|---|\n| ${keywords} | ${row.status} | ${notes} | [mermaid.js.org](${row.syntaxUrl}) |`,
      `mermaid-lint checks every [diagram type](${DIAGRAM_TYPES_PAGE})'s syntax with mermaid's own parser. ${group.ruleIds.length === 1 ? 'This rule also flags' : `These ${rulesCount(group.ruleIds.length)} also flag`} ${plural(row)} that parse but draw wrong:`,
    );
  } else {
    parts.push(
      `${group.ruleIds.length === 1 ? 'This rule is' : `These ${rulesCount(group.ruleIds.length)} are`} not tied to one [diagram type](${DIAGRAM_TYPES_PAGE}):`,
    );
  }
  parts.push(ruleTable(group.ruleIds));
  if (row) {
    const others = alsoChecking(group, row);
    if (others.length > 0) {
      const list = others
        .map(
          ({ ruleId, group: owner }) =>
            `- [\`${ruleId}\`](/rules/${ruleId}/), in [${owner.title}](${groupUrl(owner)})`,
        )
        .join('\n');
      parts.push(
        `## Rules from other groups\n\nThese rules belong to another group, and check ${plural(row)} too:\n\n${list}`,
      );
    }
    parts.push(
      'The rules not tied to one diagram type are in [General](/rules/general/) and [Accessibility](/rules/accessibility/), and the [suppression directives](/rules/suppressions/) work in every diagram.',
    );
  }
  const count = rulesCount(group.ruleIds.length);
  return {
    slug: `rules/${group.id}`,
    title: group.title,
    description: row
      ? `The ${count} mermaid-lint has for ${plural(row)}, beyond syntax.`
      : `The ${count} in mermaid-lint's ${group.title} group.`,
    source: `packages/core/src/rule-examples/${group.id}.ts`,
    body: `${parts.join('\n\n')}\n`,
  };
}

/**
 * One page per rule group, in `RULE_GROUPS` order. Throws when a group's id
 * is also a rule's, since both pages would be `rules/<id>`.
 */
export function groupPages(repoRoot: string): GeneratedPage[] {
  const rows = readDiagramTypes(repoRoot);
  return RULE_GROUPS.map((group) => {
    if ((ALL_RULE_IDS as readonly string[]).includes(group.id)) {
      throw new Error(`group id "${group.id}" is also a rule id`);
    }
    return groupPage(group, rows);
  });
}
