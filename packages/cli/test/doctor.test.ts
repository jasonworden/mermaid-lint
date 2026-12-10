import { stripVTControlCharacters } from 'node:util';
import { lintDocument, resolveRules } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import {
  type DoctorReport,
  buildReport,
  formatJson,
  formatText,
  funFacts,
} from '../src/doctor.js';
import {
  type Tally,
  addFile,
  createTally,
  fileDirectivesOf,
} from '../src/stats.js';

const rules = resolveRules({});

async function tallyOf(files: Record<string, string>): Promise<Tally> {
  const t = createTally();
  for (const [path, text] of Object.entries(files)) {
    const result = await lintDocument(path, text, {}, rules);
    addFile(t, path, result, fileDirectivesOf(path, text, result.blocks));
  }
  return t;
}

const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;
const flow = fence('flowchart LR\n  A --> B');
const seq = fence('sequenceDiagram\n  A->>B: hi');
const fileDirective = (rule: string) =>
  `<!-- mermaid-lint-disable-file ${rule}: x -->\n\n`;

const report = (t: Tally, staleKnown = true) =>
  buildReport(t, { version: '9.9.9', staleKnown });
const text = (r: DoctorReport) => stripVTControlCharacters(formatText(r));

describe('buildReport', () => {
  const staleFile = { 'a.md': `${fileDirective('duplicate-ids')}${flow}` };

  it('sets stale null when not known', async () => {
    const r = report(await tallyOf(staleFile), false);
    expect(r.suppressions).toEqual({ total: 1, stale: null });
  });

  it('keeps stale count when known', async () => {
    const r = report(await tallyOf(staleFile));
    expect(r.suppressions).toEqual({ total: 1, stale: 1 });
  });

  it('totals errors and warnings by rule', async () => {
    const r = report(
      await tallyOf({
        'a.md': fence('flowchart LR\n  A --> A'),
        'b.md': fence('flowchart LR\n  A -->|broken'),
      }),
    );
    expect(r.errors).toEqual({ total: 1, byRule: { mermaid: 1 } });
    expect(r.warnings).toEqual({ total: 1, byRule: { 'no-self-loop': 1 } });
  });
});

describe('funFacts', () => {
  it('counts diagram types only when there are at least two', async () => {
    expect(funFacts(await tallyOf({ 'a.md': flow + seq }))).toContain(
      '2 diagram types in use',
    );
    const one = funFacts(await tallyOf({ 'a.md': flow, 'b.md': flow }));
    expect(one.some((f) => f.endsWith('diagram types in use'))).toBe(false);
  });

  it('names the alphabetically first lonely type and the file that holds it', async () => {
    const facts = funFacts(
      await tallyOf({
        'a.md': seq,
        'b.md': fence('classDiagram\n  class A'),
        'c.md': flow + flow,
      }),
    );
    expect(facts).toContain('one lonely classDiagram in b.md');
    expect(facts.filter((f) => f.startsWith('one lonely'))).toHaveLength(1);
  });

  it('has no lonely fact when every type appears more than once', async () => {
    const facts = funFacts(await tallyOf({ 'a.md': flow + flow }));
    expect(facts.some((f) => f.startsWith('one lonely'))).toBe(false);
  });

  it('names the file with the most diagrams when it holds at least two', async () => {
    expect(
      funFacts(await tallyOf({ 'a.md': flow, 'b.md': flow + flow + flow })),
    ).toContain('b.md holds the most diagrams (3)');
    // Ties go to the alphabetically first path, whatever the scan order.
    expect(
      funFacts(await tallyOf({ 'z.md': flow + flow, 'm.md': flow + flow })),
    ).toContain('m.md holds the most diagrams (2)');
    const single = funFacts(await tallyOf({ 'a.md': flow, 'b.md': flow }));
    expect(single.some((f) => f.includes('holds the most diagrams'))).toBe(
      false,
    );
  });

  it('names the most-suppressed rule, ties by rule id', async () => {
    expect(
      funFacts(
        await tallyOf({
          'a.md': `${fileDirective('no-self-loop')}${flow}`,
          'b.md': `${fileDirective('no-self-loop')}${flow}`,
          'c.md': `${fileDirective('duplicate-ids')}${flow}`,
        }),
      ),
    ).toContain('most-suppressed rule: no-self-loop (2 directives)');
    expect(
      funFacts(
        await tallyOf({
          'a.md': `${fileDirective('no-self-loop')}${flow}`,
          'b.md': `${fileDirective('duplicate-ids')}${flow}`,
        }),
      ),
    ).toContain('most-suppressed rule: duplicate-ids (1 directive)');
    expect(
      funFacts(await tallyOf({ 'a.md': flow })).some((f) =>
        f.startsWith('most-suppressed'),
      ),
    ).toBe(false);
  });

  it('lists every applicable fact in order, at most four', async () => {
    const facts = funFacts(
      await tallyOf({
        'a.md': `${fileDirective('no-self-loop')}${flow}${flow}`,
        'b.md': seq,
      }),
    );
    expect(facts).toEqual([
      '2 diagram types in use',
      'one lonely sequenceDiagram in b.md',
      'a.md holds the most diagrams (2)',
      'most-suppressed rule: no-self-loop (1 directive)',
    ]);
  });

  it('is empty for an empty tally', () => {
    expect(funFacts(createTally())).toEqual([]);
  });
});

describe('formatText', () => {
  it('lays out the full report', async () => {
    const t = await tallyOf({
      'a.md': `${fileDirective('duplicate-ids')}${fence('flowchart LR\n  A --> A\n  B --> B')}${flow}`,
      'b.md': fence('sequenceDiagram\n  A->>B hi'),
      'c.md': 'prose only\n',
    });
    expect(text(report(t))).toBe(
      [
        '🩺 3 diagrams in 2 files (3 files scanned)',
        '',
        'types',
        '  flowchart        ████████████████ 2',
        '  sequenceDiagram  ████████         1',
        '',
        'largest       a.md:3 — flowchart, 3 lines',
        'errors        1   mermaid ×1',
        'warnings      3   no-self-loop ×2, suppression-unused ×1',
        'suppressions  1 (1 stale)',
        '',
        'fun facts',
        '  • 2 diagram types in use',
        '  • one lonely sequenceDiagram in b.md',
        '  • a.md holds the most diagrams (2)',
        '  • most-suppressed rule: duplicate-ids (1 directive)',
        '',
      ].join('\n'),
    );
  });

  it('summarizes diagrams and files, with one bar per type', async () => {
    const out = text(report(await tallyOf({ 'a.md': flow + seq })));
    expect(out).toContain('🩺 2 diagrams in 1 file (1 file scanned)');
    expect(out).toContain('  flowchart        ████████████████ 1\n');
    expect(out).toContain('  sequenceDiagram  ████████████████ 1\n');
  });

  it('gives a nonzero count at least one bar', async () => {
    const many = Array.from({ length: 40 }, () => flow).join('');
    const out = text(report(await tallyOf({ 'a.md': many + seq })));
    expect(out).toContain('  sequenceDiagram  █                1\n');
  });

  it('omits errors and warnings when there are none', async () => {
    const out = text(report(await tallyOf({ 'a.md': flow })));
    expect(out).not.toMatch(/^errors/m);
    expect(out).not.toMatch(/^warnings/m);
    expect(out).not.toMatch(/^suppressions/m);
    expect(out).not.toMatch(/^unreadable/m);
  });

  it('lists the top three rules of a severity, then an ellipsis', () => {
    const t = createTally();
    t.warningsByRule = { a: 1, b: 4, c: 2, d: 3 };
    expect(text(report(t))).toContain('warnings      10  b ×4, d ×3, c ×2, …');
  });

  it('prints (N stale) only when stale is known', async () => {
    const t = await tallyOf({
      'a.md': `${fileDirective('duplicate-ids')}${flow}`,
    });
    expect(text(report(t))).toContain('suppressions  1 (1 stale)\n');
    expect(text(report(t, false))).toContain('suppressions  1\n');
  });

  it('shows unreadable files', () => {
    const t = createTally();
    t.filesUnreadable = 2;
    expect(text(report(t))).toContain('unreadable    2\n');
  });

  it('has only the summary line for an empty tally', () => {
    expect(text(report(createTally()))).toBe(
      '🩺 0 diagrams in 0 files (0 files scanned)\n',
    );
  });
});

describe('formatJson', () => {
  it('round-trips to the report', async () => {
    const r = report(await tallyOf({ 'a.md': flow + seq }));
    expect(formatJson(r).endsWith('}\n')).toBe(true);
    expect(JSON.parse(formatJson(r))).toEqual(r);
  });

  it('has largest null for zero diagrams', async () => {
    const r = report(await tallyOf({ 'a.md': 'prose\n' }));
    expect(JSON.parse(formatJson(r))).toMatchObject({
      version: '9.9.9',
      files: { scanned: 1, withDiagrams: 0, unreadable: 0 },
      diagrams: 0,
      types: {},
      largest: null,
      errors: { total: 0, byRule: {} },
      warnings: { total: 0, byRule: {} },
      suppressions: { total: 0, stale: 0 },
      facts: [],
    });
  });
});
