import type { Block } from '../../extract.js';
import { parseCsvCells } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

interface SankeyLink {
  source: string;
  target: string;
  value: number;
  /** Whether the value cell is empty or whitespace, which `Number` reads as 0. */
  blank: boolean;
  line: number;
}

function isSankey(block: Block): boolean {
  return block.type === 'sankey-beta';
}

function parseSankeyLinks(lines: string[]): SankeyLink[] {
  const links: SankeyLink[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('%%')) continue;
    const parts = parseCsvCells(raw);
    if (parts === null || parts.length !== 3) continue;

    const source = parts[0].trim();
    const target = parts[1].trim();
    const cell = parts[2].trim();
    const value = Number(cell);
    if (source === '' || target === '' || !Number.isFinite(value)) continue;

    links.push({ source, target, value, blank: cell === '', line: i + 1 });
  }
  return links;
}

/**
 * Whether `link`'s value is a defect this rule reports. mermaid warns about
 * a negative value and a blank one itself (`SANKEY_INVALID_VALUE`) and draws
 * a `0` silently, so the rule
 * reports a value `Number` reads as zero alone (`-0`, `0.0`, `0e0`, a quoted
 * `"0"`, or a decimal too small to hold), each probed on mermaid 13.0.0.
 */
function reportedValue(link: SankeyLink): boolean {
  return link.value === 0 && !link.blank;
}

export const sankeyNonPositiveValue: Rule = {
  id: 'sankey-non-positive-value',
  appliesTo: isSankey,
  evaluate: ({ lines }) =>
    parseSankeyLinks(lines)
      .filter((link) => reportedValue(link))
      .map((link) => ({
        message: `sankey link \`${link.source}\` → \`${link.target}\` has a non-positive value (${link.value}); sankey flows should be greater than 0.`,
        line: link.line,
      })),
};

export const sankeyDuplicateLink: Rule = {
  id: 'sankey-duplicate-link',
  appliesTo: isSankey,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>();
    const findings: RuleFinding[] = [];

    for (const link of parseSankeyLinks(lines)) {
      const key = `${link.source}\u0000${link.target}`;
      const first = seen.get(key);
      if (first === undefined) {
        seen.set(key, link.line);
        continue;
      }
      findings.push({
        message: `sankey link \`${link.source} -> ${link.target}\` is declared more than once (first on line ${fileLine(first)}); repeated source/target rows are usually copy-paste duplicates.`,
        line: link.line,
      });
    }

    return findings;
  },
};

/**
 * A link whose source or target is only blanks. mermaid rejects an empty
 * field, but takes this one as a node and draws it with no name.
 */
export const sankeyEmptyNode: Rule = {
  id: 'sankey-empty-node',
  appliesTo: isSankey,
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = headerLine; i < lines.length; i++) {
      if (lines[i].trimStart().startsWith('%%')) continue;
      const cells = parseCsvCells(lines[i]);
      if (cells === null || cells.length !== 3) continue;
      const blank = (cell: string) => cell !== '' && cell.trim() === '';
      const end = blank(cells[0]) ? 'source' : blank(cells[1]) ? 'target' : '';
      if (end === '') continue;
      findings.push({
        message: `this sankey link has no ${end}: the field holds only blanks, so mermaid draws a node with no name. Name the ${end}.`,
        line: i + 1,
      });
    }
    return findings;
  },
};
