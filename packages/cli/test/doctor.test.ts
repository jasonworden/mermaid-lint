import { stripVTControlCharacters } from 'node:util';
import {
  lintDocument,
  resolveRules,
  validateWithMermaidJS,
} from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import {
  type DoctorReport,
  buildReport,
  codeSpan,
  factText,
  formatBadge,
  formatJson,
  formatMarkdown,
  formatMermaid,
  formatText,
  funFacts as funFactParts,
} from '../src/doctor.js';
import { summarizeDocument } from '../src/lint-file.js';
import { type Tally, addFile, createTally } from '../src/stats.js';

const rules = resolveRules({});

async function tallyOf(files: Record<string, string>): Promise<Tally> {
  const t = createTally();
  for (const [path, text] of Object.entries(files)) {
    const result = await lintDocument(path, text, {}, rules);
    addFile(t, path, summarizeDocument(path, text, result));
  }
  return t;
}

const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;
const flow = fence('flowchart LR\n  A --> B');
const seq = fence('sequenceDiagram\n  A->>B: hi');
const fileDirective = (rule: string) =>
  `<!-- mermaid-lint-disable-file ${rule}: x -->\n\n`;

const funFacts = (t: Tally) => funFactParts(t).map(factText);
const report = (t: Tally, staleKnown = true) =>
  buildReport(t, {
    version: '9.9.9',
    mermaid: { version: '12.4.1', source: 'bundled', tested: '12.4.1' },
    staleKnown,
  });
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

  it('ignores unknown rule ids when naming the most-suppressed rule', async () => {
    const facts = funFacts(
      await tallyOf({
        'a.md': `${fileDirective('duplicat-ids')}${flow}`,
        'b.md': `${fileDirective('duplicat-ids')}${flow}`,
        'c.md': `${fileDirective('no-self-loop')}${flow}`,
      }),
    );
    expect(facts).toContain('most-suppressed rule: no-self-loop (1 directive)');
    expect(facts.some((f) => f.includes('duplicat-ids'))).toBe(false);
  });

  it('counts the syntax rule id mermaid as a known rule', async () => {
    const facts = funFacts(
      await tallyOf({
        'a.md': `<!-- mermaid-lint-disable-file mermaid: intentionally broken -->\n\n${fence('flowchart LR\n  A -->|broken')}`,
      }),
    );
    expect(facts).toContain('most-suppressed rule: mermaid (1 directive)');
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
        'mermaid 12.4.1 (bundled, tested with 12.4.1)',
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

  it('ranks integer-like type names by count, not by object key order', () => {
    const r = report(createTally());
    r.diagrams = 7;
    r.types = { '123': 1, b: 3, a: 3 };
    const lines = text(r)
      .split('\n')
      .filter((l) => /^ {2}\S+ +█/.test(l))
      .map((l) => l.trim().split(/\s+/)[0]);
    expect(lines).toEqual(['a', 'b', '123']);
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
      '🩺 0 diagrams in 0 files (0 files scanned)\nmermaid 12.4.1 (bundled, tested with 12.4.1)\n',
    );
  });
});

describe('formatJson', () => {
  it('round-trips to the report', async () => {
    const r = report(await tallyOf({ 'a.md': flow + seq }));
    expect(formatJson(r).endsWith('}\n')).toBe(true);
    expect(JSON.parse(formatJson(r))).toEqual({
      ...r,
      facts: r.facts.map(factText),
    });
  });

  it('writes facts as plain strings', async () => {
    const r = report(await tallyOf({ 'a.md': flow + flow, 'b.md': seq }));
    expect(JSON.parse(formatJson(r)).facts).toEqual([
      '2 diagram types in use',
      'one lonely sequenceDiagram in b.md',
      'a.md holds the most diagrams (2)',
    ]);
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

describe('formatMermaid', () => {
  it('lists types by count, then name', async () => {
    const r = report(await tallyOf({ 'a.md': seq + flow + flow }));
    expect(formatMermaid(r)).toBe(
      [
        'pie showData',
        '    title Diagram types',
        '    "flowchart" : 2',
        '    "sequenceDiagram" : 1',
        '',
      ].join('\n'),
    );
  });

  it('sorts integer-like type names by count, not by object key order', () => {
    const r = report(createTally());
    r.types = { '2': 1, b: 3, a: 3 };
    expect(formatMermaid(r)).toBe(
      [
        'pie showData',
        '    title Diagram types',
        '    "a" : 3',
        '    "b" : 3',
        '    "2" : 1',
        '',
      ].join('\n'),
    );
  });

  it('validates with mermaid, including the --- and unknown types', async () => {
    const r = report(
      await tallyOf({
        'a.md': [
          flow,
          seq,
          fence('---\ntitle: x\nflowchart LR\n  A --> B'),
          fence(''),
        ].join(''),
      }),
    );
    expect(Object.keys(r.types)).toEqual(
      expect.arrayContaining([
        'flowchart',
        'sequenceDiagram',
        '---',
        'unknown',
      ]),
    );
    expect(await validateWithMermaidJS(formatMermaid(r))).toEqual({ ok: true });
  });

  it('uses a placeholder slice that validates when there are no diagrams', async () => {
    const out = formatMermaid(report(createTally()));
    expect(out).toBe(
      'pie showData\n    title Diagram types\n    "no diagrams" : 0\n',
    );
    expect(await validateWithMermaidJS(out)).toEqual({ ok: true });
  });

  it('writes a double quote as an entity, which mermaid accepts', async () => {
    const r = report(createTally());
    r.types = { 'a"b': 1 };
    const out = formatMermaid(r);
    expect(out).toContain('"a#quot;b" : 1');
    expect(await validateWithMermaidJS(out)).toEqual({ ok: true });
  });
});

describe('formatBadge', () => {
  const badge = (r: DoctorReport) => JSON.parse(formatBadge(r));
  const base = (diagrams: number, errors: number, warnings: number) => {
    const t = createTally();
    t.diagrams = diagrams;
    if (errors) t.errorsByRule = { mermaid: errors };
    if (warnings) t.warningsByRule = { 'no-self-loop': warnings };
    return report(t);
  };

  it('is red with the error count when there are errors', () => {
    expect(badge(base(3, 2, 5))).toEqual({
      schemaVersion: 1,
      label: 'mermaid',
      message: '3 diagrams · 2 errors',
      color: 'red',
    });
  });

  it('is yellow with the warning count when there are only warnings', () => {
    expect(badge(base(3, 0, 4))).toEqual({
      schemaVersion: 1,
      label: 'mermaid',
      message: '3 diagrams · 4 warnings',
      color: 'yellow',
    });
  });

  it('is bright green when clean', () => {
    expect(badge(base(3, 0, 0))).toEqual({
      schemaVersion: 1,
      label: 'mermaid',
      message: '3 diagrams ✓',
      color: 'brightgreen',
    });
  });

  it('uses singular forms for a count of 1', () => {
    expect(badge(base(1, 1, 0)).message).toBe('1 diagram · 1 error');
    expect(badge(base(1, 0, 1)).message).toBe('1 diagram · 1 warning');
    expect(badge(base(1, 0, 0)).message).toBe('1 diagram ✓');
  });

  it('ends with a newline', () => {
    expect(formatBadge(base(0, 0, 0)).endsWith('}\n')).toBe(true);
  });
});

describe('formatMarkdown', () => {
  const fullFiles = () => ({
    'a.md': `${fileDirective('duplicate-ids')}${fence('flowchart LR\n  A --> A\n  B --> B')}${flow}`,
    'b.md': fence('sequenceDiagram\n  A->>B hi'),
    'c.md': 'prose only\n',
  });

  it('lays out the full report', async () => {
    const r = report(await tallyOf(fullFiles()));
    expect(formatMarkdown(r)).toBe(
      [
        '## 🩺 Mermaid diagrams',
        '',
        '3 diagrams in 2 files (3 files scanned)',
        '',
        '```mermaid',
        formatMermaid(r).trimEnd(),
        '```',
        '',
        '| Type | Count |',
        '| --- | ---: |',
        '| `flowchart` | 2 |',
        '| `sequenceDiagram` | 1 |',
        '',
        '| Rule | Severity | Count |',
        '| --- | --- | ---: |',
        '| `no-self-loop` | warning | 2 |',
        '| `mermaid` | error | 1 |',
        '| `suppression-unused` | warning | 1 |',
        '',
        '| Largest diagram |',
        '| --- |',
        '| `a.md`:3 — `flowchart`, 3 lines |',
        '',
        '| Suppressions | Stale |',
        '| ---: | ---: |',
        '| 1 | 1 |',
        '',
        '### Fun facts',
        '',
        '- 2 diagram types in use',
        '- one lonely `sequenceDiagram` in `b.md`',
        '- `a.md` holds the most diagrams (2)',
        '- most-suppressed rule: `duplicate-ids` (1 directive)',
        '',
      ].join('\n'),
    );
  });

  it('embeds formatMermaid verbatim in the fence', async () => {
    const r = report(await tallyOf({ 'a.md': flow + seq }));
    expect(formatMarkdown(r)).toContain(
      `\`\`\`mermaid\n${formatMermaid(r)}\`\`\`\n`,
    );
  });

  it('omits the rule table when there are no findings', async () => {
    const out = formatMarkdown(report(await tallyOf({ 'a.md': flow })));
    expect(out).not.toContain('| Rule |');
  });

  it('keeps only the ten highest-count rules across both severities', () => {
    const t = createTally();
    t.errorsByRule = { e: 20 };
    t.warningsByRule = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `w${String(i).padStart(2, '0')}`,
        i + 1,
      ]),
    );
    const rows = formatMarkdown(report(t))
      .split('\n')
      .filter((l) => /^\| \S+ \| (error|warning) \|/.test(l));
    expect(rows).toHaveLength(10);
    expect(rows[0]).toBe('| `e` | error | 20 |');
    expect(rows[9]).toBe('| `w03` | warning | 4 |');
  });

  it('shows — for an unknown stale count', async () => {
    const t = await tallyOf({
      'a.md': `${fileDirective('duplicate-ids')}${flow}`,
    });
    expect(formatMarkdown(report(t, false))).toContain('| 1 | — |');
  });

  it('omits the largest, suppressions and fun facts sections when empty', () => {
    const out = formatMarkdown(report(createTally()));
    expect(out).toBe(
      [
        '## 🩺 Mermaid diagrams',
        '',
        '0 diagrams in 0 files (0 files scanned)',
        '',
        '```mermaid',
        'pie showData',
        '    title Diagram types',
        '    "no diagrams" : 0',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('escapes pipes in table cells, inside code spans too', () => {
    const r = report(createTally());
    r.diagrams = 1;
    r.types = { 'a|b': 1 };
    r.largest = { path: 'x|y.md', line: 1, type: 'a|b', lines: 1 };
    const out = formatMarkdown(r);
    expect(out).toContain('| `a\\|b` | 1 |');
    expect(out).toContain('| `x\\|y.md`:1 — `a\\|b`, 1 line |');
  });
});

describe('codeSpan', () => {
  it('wraps plain text in single backticks', () => {
    expect(codeSpan('docs/Readme.md')).toBe('`docs/Readme.md`');
  });

  it('uses a backtick run longer than any inside the value', () => {
    expect(codeSpan('a`b')).toBe('``a`b``');
    expect(codeSpan('a``b`c')).toBe('```a``b`c```');
  });

  it('pads with a space when the value starts or ends with a backtick or space', () => {
    expect(codeSpan('`a')).toBe('`` `a ``');
    expect(codeSpan('a`')).toBe('`` a` ``');
    expect(codeSpan(' a ')).toBe('`  a  `');
    expect(codeSpan('')).toBe('`  `');
  });

  it('turns newlines and other control characters into spaces', () => {
    expect(codeSpan('a\r\nb\tc\u0000d')).toBe('`a  b c d`');
  });

  it('escapes pipes only for table cells', () => {
    expect(codeSpan('a|b')).toBe('`a|b`');
    expect(codeSpan('a|b', { table: true })).toBe('`a\\|b`');
  });

  it('keeps an odd run of backslashes before a pipe in a table cell', () => {
    // `a\\|b` would be an escaped backslash then a cell boundary to
    // micromark and marked; three backslashes escape the pipe everywhere.
    expect(codeSpan('a\\|b', { table: true })).toBe('`a\\\\\\|b`');
    expect(codeSpan('a\\\\|b', { table: true })).toBe('`a\\\\\\\\\\|b`');
  });
});

/** Removes every CommonMark code span: a run of n backticks up to the next run of exactly n. */
const withoutCodeSpans = (s: string) =>
  s.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, '');

describe('formatMarkdown with hostile repo text', () => {
  const hostilePath = 'x![i](http://e.vil/p.png)\n# pwn.md';
  const hostileValues = [
    '[x](http://e.vil)',
    '@octocat',
    'www.evil.com',
    '&#64;x',
    'http://e.vil/p.png',
    'a`b',
    '<b>',
  ];
  const hostile = () => {
    const r = report(createTally());
    r.diagrams = hostileValues.length;
    r.types = Object.fromEntries(hostileValues.map((v) => [v, 1]));
    r.largest = { path: hostilePath, line: 1, type: '@octocat', lines: 2 };
    r.errors = {
      total: hostileValues.length,
      byRule: Object.fromEntries(hostileValues.map((v) => [v, 1])),
    };
    r.facts = [
      [
        'one lonely ',
        { value: 'www.evil.com' },
        ' in ',
        { value: hostilePath },
      ],
      [{ value: '@octocat' }, ' holds the most diagrams (2)'],
      ['most-suppressed rule: ', { value: '&#64;x' }, ' (1 directive)'],
    ];
    return r;
  };
  // The fenced chart is an inert code block; check everything outside it.
  const outsideFence = (out: string) =>
    out.replace(/```mermaid[\s\S]*?```/, '');

  it('puts every repo-derived value inside a code span', () => {
    const out = outsideFence(formatMarkdown(hostile()));
    const bare = withoutCodeSpans(out);
    for (const v of hostileValues) expect(out).toContain(v);
    for (const v of [...hostileValues, 'e.vil', '@', '&#', 'www.', 'http']) {
      expect(bare).not.toContain(v);
    }
    expect(bare).not.toContain('](');
  });

  it('leaves no heading or extra row from a newline in a path', () => {
    const out = formatMarkdown(hostile());
    const lines = out.split('\n');
    expect(lines.some((l) => l.startsWith('# '))).toBe(false);
    expect(out).toContain(
      '| `x![i](http://e.vil/p.png) # pwn.md`:1 — `@octocat`, 2 lines |',
    );
    expect(out).toContain(
      '- one lonely `www.evil.com` in `x![i](http://e.vil/p.png) # pwn.md`',
    );
    expect(out).toContain('| ``a`b`` | 1 |');
  });

  it('keeps the mermaid fence body equal to formatMermaid', () => {
    const r = hostile();
    expect(formatMarkdown(r)).toContain(
      `\`\`\`mermaid\n${formatMermaid(r)}\`\`\`\n`,
    );
  });
});
