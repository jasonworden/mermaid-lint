// The mermaid 13 backend, the default: against the mermaid 13 core bundles,
// reached both as the bundled copy and as a project's own. It pins what 13
// reports, so a bump that changes the error shape fails here.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { host } from '../src/host.js';
import { lintMarkdown } from '../src/markdown-adapter.js';
import { BUNDLED } from '../src/mermaid-types.js';
import {
  RULE_DEFAULTS,
  type RuleId,
  explainRule,
  resolveRules,
} from '../src/rules.js';
import { validateWithMermaidJS } from '../src/validate.js';
import {
  MERMAID_WARNING_OVERLAPS,
  lineStarts,
  mayEmbed,
  positionAt,
  validateWithMermaid13,
} from '../src/validate13.js';
import { lintMarkdown as lintMarkdown12 } from './helpers/legacy.js';
import { makeMermaid13Project } from './helpers/mermaid-project.js';

let mermaid: { from: 'project'; baseDir: string };
beforeAll(async () => {
  mermaid = { from: 'project', baseDir: await makeMermaid13Project() };
});

const fenced = (body: string) => `# Title\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
const syntax = async (path: string, text: string) =>
  (await lintMarkdown(path, text, { mermaid })).filter(
    (d) => d.ruleId === 'mermaid',
  );

describe('validating with a project mermaid 13', () => {
  it('accepts a valid diagram', async () => {
    expect(await syntax('a.mmd', 'flowchart TD\n  A --> B\n')).toEqual([]);
  });

  it('reports an unclosed bracket at its opener, in file coordinates', async () => {
    const [d, ...rest] = await syntax(
      'a.md',
      fenced('flowchart TD\n  A[open --> B\n'),
    );
    expect(rest).toEqual([]);
    expect(d).toMatchObject({ severity: 'error', line: 5, column: 4 });
    expect(d.message).toBe(
      'Unclosed node label: the `[` has no closing `]`. Add `]` to close it.',
    );
    expect(d.raw).toBeUndefined();
    // The corrected line is read off the text; `--fix` does not write it.
    expect(d.suggestion).toBe('  A[open] --> B');
    expect(d.fixable).toBeUndefined();
  });

  it('counts lines in the source as written, past front matter and comments', async () => {
    const [d] = await syntax(
      'a.mmd',
      '---\ntitle: x\n---\n%% a comment\nsequenceDiagram\n  A->>B hi\n',
    );
    expect(d).toMatchObject({ line: 6, column: 11 });
  });

  it('keeps an end-of-text error on the last line of a .mmd file', async () => {
    const [d] = await syntax('a.mmd', 'stateDiagram-v2\n  [*] -->\n\n');
    expect(d.line).toBe(2);
  });

  it('names an unknown diagram type, on its keyword', async () => {
    const [d] = await syntax('a.md', fenced('bogus\n  x\n'));
    expect(d).toMatchObject({ line: 4, column: 1 });
    expect(d.message).toBe('unknown diagram type `bogus`');
  });

  it('still runs the semantic rules and honors suppression', async () => {
    const lint = (text: string) =>
      lintMarkdown('a.mmd', text, { mermaid }, resolveRules(true));
    const body = 'flowchart TD\n  A --> A\n';
    expect((await lint(body)).map((d) => d.ruleId)).toContain('no-self-loop');
    expect(
      await lint(
        'flowchart TD\n  %% mermaid-lint-disable-diagram mermaid: on purpose\n  A[open --> B\n',
      ),
    ).toEqual([]);
  });

  it('answers validateWithMermaidJS too', async () => {
    const result = await validateWithMermaidJS('pie\n "a" : x\n', { mermaid });
    expect(result).toEqual({
      ok: false,
      error: {
        message: 'Unexpected character `x`.',
        line: 2,
        col: 8,
        code: 'UNEXPECTED_CHARACTER',
        endLine: 2,
        endCol: 9,
      },
    });
  });
});

describe('validating with the bundled mermaid, which is a 13', () => {
  const bundled = async (path: string, text: string) =>
    (await lintMarkdown(path, text)).filter((d) => d.ruleId === 'mermaid');

  it('gives the verdict a project mermaid 13 gives', async () => {
    for (const text of [
      'flowchart TD\n  A --> B\n',
      'flowchart TD\n  A[open --> B\n',
      'sequenceDiagram\n  A->>B hi\n',
      'bogus\n  x\n',
    ]) {
      expect(await bundled('a.mmd', text)).toEqual(await syntax('a.mmd', text));
    }
  });

  it('answers validateWithMermaidJS with no source named', async () => {
    expect(await validateWithMermaidJS('pie\n "a" : x\n')).toEqual({
      ok: false,
      error: {
        message: 'Unexpected character `x`.',
        line: 2,
        col: 8,
        code: 'UNEXPECTED_CHARACTER',
        endLine: 2,
        endCol: 9,
      },
    });
  });
});

describe('what --fix would write, on mermaid 13', () => {
  const bundled = async (path: string, text: string) =>
    (await lintMarkdown(path, text)).filter((d) => d.ruleId === 'mermaid');

  it('marks a one-dash arrow fixable and suggests the fixed line', async () => {
    const [d] = await bundled('a.md', fenced('flowchart LR\n  A -> B\n'));
    expect(d).toMatchObject({
      line: 5,
      fixable: true,
      suggestion: '  A --> B',
    });
    // The message stays mermaid's own.
    expect(d.message).toMatch(/^Expected a line break/);
  });

  it('marks a missing sequence colon fixable', async () => {
    const [d] = await bundled(
      'a.mmd',
      'sequenceDiagram\n  Alice->>Bob hello\n',
    );
    expect(d).toMatchObject({
      line: 2,
      fixable: true,
      suggestion: '  Alice->>Bob: hello',
    });
  });

  it("never rewrites a number in the suggestion, which is the author's text", async () => {
    const [d] = await bundled(
      'a.md',
      fenced('sequenceDiagram\n  A->>B at line 2\n'),
    );
    expect(d.suggestion).toBe('  A->>B: at line 2');
  });

  it('marks nothing fixable when the fixer leaves the line alone', async () => {
    const [d] = await bundled('a.mmd', 'flowchart LR\n  A[open --> B\n');
    // The suggestion here is a hint read off the text, not the fixer's line.
    expect(d.suggestion).toBe('  A[open] --> B');
    expect(d.fixable).toBeUndefined();
  });

  it('adds neither field where neither the fixer nor a hint has a line', async () => {
    const [d] = await bundled('a.mmd', 'pie\n  "A" 40\n');
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });

  it("marks only a syntax fix: a rule's fix follows that rule's setting", async () => {
    // `keyword-case-ignored` would rewrite this line, but only where that
    // rule is on, which the syntax error cannot know: its own finding
    // carries that fix.
    const [d] = await bundled('a.mmd', 'xychart Horizontal ]\n  bar [1]\n');
    expect(d.line).toBe(1);
    expect(d.suggestion).toBeUndefined();
    expect(d.fixable).toBeUndefined();
  });

  it('is not fixable when the fix is on another line than the error', async () => {
    // The error is the unclosed label on line 2; the fixer would only touch
    // the arrow on line 3, which mermaid 13 never got to.
    const [d] = await bundled(
      'a.mmd',
      'flowchart LR\n  A[open --> B\n  C -> D\n',
    );
    expect(d.line).toBe(2);
    expect(d.suggestion).toBe('  A[open] --> B');
    expect(d.fixable).toBeUndefined();
  });
});

describe("mermaid 13's own message", () => {
  type Parser = Parameters<typeof validateWithMermaid13>[0];
  const throwing = (err: unknown) =>
    ({ parse: () => Promise.reject(err) }) as unknown as Parser;
  const body = 'flowchart TD\n  A --> B\n';

  it('takes shortMessage first', async () => {
    const err = Object.assign(new Error('Error at line 2: long\n2 | x'), {
      shortMessage: 'Short.',
      diagnostics: [{ message: 'From the diagnostic.' }],
      line: 2,
      column: 3,
    });
    expect(await validateWithMermaid13(throwing(err), body)).toEqual({
      ok: false,
      error: { message: 'Short.', line: 2, col: 3 },
    });
  });

  it("then the first diagnostic's message", async () => {
    const err = Object.assign(new Error('Error at line 2: long\n2 | x'), {
      diagnostics: [{ message: 'From the diagnostic.' }],
    });
    expect(await validateWithMermaid13(throwing(err), body)).toEqual({
      ok: false,
      error: { message: 'From the diagnostic.' },
    });
  });

  it("then the first line of the error's own message", async () => {
    const err = new Error('The first line.\n2 | x\n  | ^');
    expect(await validateWithMermaid13(throwing(err), body)).toEqual({
      ok: false,
      error: { message: 'The first line.' },
    });
  });

  it('is one line, even where mermaid quotes a line break', async () => {
    const result = await validateWithMermaidJS('flowchart LR\n  A --\n');
    expect(result.ok).toBe(false);
    const { message } = (result as { error: { message: string } }).error;
    expect(message).not.toMatch(/[\r\n]/);
    expect(message).toBe(
      'Unclosed edge label: the ` -- ` has no closing arrow such as `-->`. Add arrow such as `-->` to close it.',
    );
  });

  // 13.0.0 keeps line numbers out of its messages, so nothing maps them. If a
  // release starts citing lines again, this fails.
  describe('cites no line, on any invalid parity fixture', () => {
    const parity = join(import.meta.dirname, 'fixtures', 'parity');
    const root = join(parity, 'invalid');
    // The invalid fixtures mermaid 13 accepts (parity13.test.ts holds the
    // list to what mermaid does); every other one must be rejected, so a
    // fixture that starts to parse fails here instead of passing vacuously.
    const { acceptsInvalid } = JSON.parse(
      readFileSync(join(parity, 'mermaid-13.json'), 'utf8'),
    ) as { acceptsInvalid: string[] };
    for (const file of readdirSync(root)) {
      const accepted = acceptsInvalid.includes(file);
      it(`${file} (${accepted ? 'accepted' : 'rejected'})`, async () => {
        const result = await validateWithMermaidJS(
          readFileSync(join(root, file), 'utf8'),
        );
        expect(result.ok).toBe(accepted);
        if (!result.ok) expect(result.error.message).not.toMatch(/\bline \d+/i);
      });
    }
  });
});

describe('an end-of-text error below the last line of the diagram', () => {
  const tail = 'flowchart TD\n  A --> B\n  B -->\n%% done\n';

  it('mermaid 13 places it on a trailing comment line', async () => {
    const { mermaid } = await host().loadMermaid(BUNDLED);
    await expect(mermaid.parse(tail, {})).rejects.toMatchObject({
      line: 4,
      column: 8,
    });
  });

  it('is reported on the last line that is not a comment, in a .mmd file', async () => {
    const [d, ...rest] = await syntax('a.mmd', tail);
    expect(rest).toEqual([]);
    expect(d).toMatchObject({ line: 3, column: 8 });
  });

  it('is reported there in a fenced block too', async () => {
    const [d] = await syntax('a.md', fenced(`${tail}\n\n`));
    expect(d).toMatchObject({ line: 6, column: 8 });
  });

  it('skips blank lines as well as comments', async () => {
    const [d] = await syntax(
      'a.mmd',
      'flowchart TD\n  A --> B\n  B -->\n\n%% one\n\n%% two\n',
    );
    expect(d).toMatchObject({ line: 3, column: 8 });
  });
});

describe("mermaid 13's warnings", () => {
  const styleTypo =
    'flowchart LR\n  cart[Cart] --> checkout[Checkout]\n  style pay fill:#cfc\n';

  it('returns the warnings of a diagram that parses, at their place in the body', async () => {
    const { mermaid } = await host().loadMermaid(BUNDLED);
    expect(await validateWithMermaid13(mermaid, styleTypo)).toEqual({
      ok: true,
      warnings: [
        {
          code: 'STYLE_UNKNOWN_NODE',
          message:
            'Style applied to unknown node "pay". This may indicate a typo. The node will be created automatically.',
          line: 3,
          col: 9,
        },
      ],
    });
  });

  it('leaves out a warning with no position', async () => {
    const { mermaid } = await host().loadMermaid(BUNDLED);
    const body = '---\nconfig:\n  bogusKey: 1\n---\nflowchart LR\n  A --> B\n';
    const parsed = (await mermaid.parse(body, {})) as {
      warnings: { code: string; range?: unknown }[];
    };
    // mermaid warns about the key, with no `range`.
    expect(parsed.warnings).toMatchObject([{ code: 'CONFIG_UNKNOWN_KEY' }]);
    expect(parsed.warnings[0].range).toBeUndefined();
    expect(await validateWithMermaid13(mermaid, body)).toEqual({
      ok: true,
      warnings: [],
    });
  });

  it('reports one as a finding whose id is mermaid/ and its code', async () => {
    const diagnostics = await lintMarkdown('a.mmd', styleTypo);
    expect(diagnostics).toEqual([
      {
        line: 3,
        column: 9,
        message:
          'Style applied to unknown node "pay". This may indicate a typo. The node will be created automatically.',
        ruleId: 'mermaid/STYLE_UNKNOWN_NODE',
        severity: 'warning',
      },
    ]);
  });

  it('reports nothing on the legacy mermaid 12 pipeline', async () => {
    expect(
      (await lintMarkdown12('a.mmd', styleTypo)).filter((d) =>
        d.ruleId.startsWith('mermaid/'),
      ),
    ).toEqual([]);
  });

  // mermaid 13.0.0's `parse` returns no warning of an embedded diagram,
  // where `renderSync` returns them at their place in the host (pinned in
  // mermaid-behavior.test.ts). So the async path parses each inner diagram
  // itself, and both paths report the same.
  it('turns an offset into the line and column counting lines before it would', () => {
    const text = 'a\r\nbc\n\nd';
    const starts = lineStarts(text);
    for (let offset = 0; offset <= text.length + 2; offset++) {
      const before = text.slice(0, offset);
      expect(positionAt(starts, offset), String(offset)).toEqual({
        line: before.split('\n').length,
        col: offset - (before.lastIndexOf('\n') + 1) + 1,
      });
    }
  });

  it('places many warnings in a long text without rescanning it', async () => {
    // A stub returning 20,000 ranged warnings on a 200,000-line text: once
    // a slice of the text per warning, linear in both, it is now one pass.
    const body = `pie\n${'  "x" : 1\n'.repeat(200_000)}`;
    const warnings = Array.from({ length: 20_000 }, (_, i) => ({
      code: 'W',
      message: 'w',
      range: { start: body.length - 1 - i * 50, end: body.length - i * 50 },
    }));
    const stub = { parse: async () => ({ warnings }) };
    const start = performance.now();
    const verdict = await validateWithMermaid13(stub, body);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(verdict.ok && verdict.warnings[0]).toMatchObject({
      line: 200_001,
      col: 10,
    });
  });

  it('keeps a valid diagram valid when collecting embedded warnings fails', async () => {
    const stub = {
      parse: async () => ({ warnings: [] }),
      prepare: async () => {
        throw new Error('prepare failed');
      },
    };
    expect(
      await validateWithMermaid13(
        stub,
        'flowchart LR\n  mermaid a {\n    pie\n  }\n',
      ),
    ).toEqual({ ok: true, warnings: [] });
  });

  it('maps an embedded warning past a `%%` comment line mermaid drops', async () => {
    const { mermaid } = await host().loadMermaid(BUNDLED);
    const body =
      'flowchart LR\n  mermaid chart {\n    pie\n      %% a note\n      "x" : 1\n      "x" : 2\n  }\n';
    const verdict = await validateWithMermaid13(mermaid, body);
    expect(verdict.ok && verdict.warnings).toMatchObject([
      { code: 'PIE_DUPLICATE_SLICE', line: 6 },
    ]);
  });

  it('looks for an embedded opener in linear time', () => {
    // Parsed by hand: a regex with overlapping quantifiers would take
    // seconds on these lines.
    const spaces = ' '.repeat(50_000);
    const start = performance.now();
    expect(mayEmbed(`mermaid ${spaces}`)).toBe(false);
    expect(mayEmbed(`${'a;'.repeat(25_000)}mermaid${spaces}x`)).toBe(false);
    expect(mayEmbed(`x; ${spaces}mermaid a {`)).toBe(true);
    expect(mayEmbed('  mermaid a {')).toBe(true);
    expect(mayEmbed('  mermaid --> b')).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("returns an embedded diagram's warnings at their place in the host, nested ones too", async () => {
    const { mermaid } = await host().loadMermaid(BUNDLED);
    const body = [
      'flowchart LR',
      '  mermaid outer {',
      '    flowchart TB',
      '      style ghost fill:#cfc',
      '      mermaid chart {',
      '        pie',
      '          "x" : 1',
      '          "x" : 2',
      '      }',
      '  }',
      '  mermaid folded {',
      '    pie',
      '      "y" : 1',
      '      "y" : 2',
      '  }',
      '  folded@{ view: collapsed }',
      '',
    ].join('\n');
    const verdict = await validateWithMermaid13(mermaid, body);
    expect(verdict.ok && verdict.warnings).toMatchObject([
      { code: 'STYLE_UNKNOWN_NODE', line: 4, col: 13 },
      { code: 'PIE_DUPLICATE_SLICE', line: 8, col: 11 },
    ]);
    // A folded block is drawn as its node alone, and warns about nothing.
    const rendered = (
      mermaid as unknown as {
        renderSync(text: string): { warnings: { code: string }[] };
      }
    ).renderSync(body);
    expect(rendered.warnings.map((w) => w.code).sort()).toEqual([
      'PIE_DUPLICATE_SLICE',
      'STYLE_UNKNOWN_NODE',
    ]);
  });
});

// One test per entry: the warning names a defect one of mermaid-lint's own
// rules reports, on the same line, so it is dropped where that rule reports
// the line and reported while the rule is off. An entry's diagram is its
// rule's example, unless that example draws another of the rule's codes (or
// none), in which case it is listed here.
const OVERLAP_DIAGRAMS: Readonly<Record<string, string>> = {
  REQUIREMENT_SHARED_NAME:
    'requirementDiagram\n  requirement checkout {\n    id: 1\n    text: t\n  }\n  element checkout {\n    type: simulation\n  }',
  WARDLEY_EVOLVE_PIPELINE_COMPONENT:
    'wardley-beta\n  component Kettle [0.5, 0.6]\n  pipeline Kettle {\n    component Electric [0.63]\n  }\n  evolve Electric 0.8',
  WARDLEY_UNKNOWN_TARGET:
    'wardley-beta\n  component User [0.9, 0.5]\n  evolve Ghost 0.8',
};

const withRule = (ruleId: RuleId, severity: 'off' | 'warn') =>
  resolveRules({ rules: { [ruleId]: severity } });

describe('MERMAID_WARNING_OVERLAPS', () => {
  const codeOf = (key: string) => key.split(' ')[0];
  it('lists a diagram only for an entry', () => {
    for (const key of Object.keys(OVERLAP_DIAGRAMS)) {
      expect(MERMAID_WARNING_OVERLAPS, key).toHaveProperty([key]);
    }
  });
  for (const [key, ruleId] of Object.entries(MERMAID_WARNING_OVERLAPS)) {
    it(`${key} → ${ruleId}`, async () => {
      const diagram =
        OVERLAP_DIAGRAMS[key] ?? explainRule(ruleId).examples.incorrect;
      const lint = async (severity: 'off' | 'warn') =>
        (
          await lintMarkdown(
            'a.mmd',
            `${diagram}\n`,
            {},
            withRule(ruleId, severity),
          )
        ).filter((d) => d.ruleId.startsWith('mermaid/') || d.ruleId === ruleId);
      const on = await lint('warn');
      const off = await lint('off');
      expect(off.map((d) => d.ruleId)).toEqual([`mermaid/${codeOf(key)}`]);
      // The rule reports the line mermaid's warning lands on, so the warning
      // is dropped.
      expect(on.map((d) => [d.line, d.ruleId])).toContainEqual([
        off[0].line,
        ruleId,
      ]);
      expect(on.filter((d) => d.ruleId.startsWith('mermaid/'))).toEqual([]);
    });
  }
});

describe('a code that stands in for a rule whose default is error', () => {
  const EMPTY_VENN = 'venn-beta\n  title T\n';
  const found = async (rules?: Record<string, string>) =>
    (
      await lintMarkdown(
        'a.mmd',
        EMPTY_VENN,
        {},
        resolveRules({ rules: { 'no-experimental': 'off', ...rules } }),
      )
    )
      .filter((d) => d.ruleId !== 'require-acc-title')
      .map((d) => [d.ruleId, d.severity]);

  it('is an error by default, as the rule was', async () => {
    expect(await found()).toEqual([['mermaid/VENN_EMPTY', 'error']]);
  });

  it('takes the severity set for the code', async () => {
    expect(await found({ 'mermaid/VENN_EMPTY': 'warn' })).toEqual([
      ['mermaid/VENN_EMPTY', 'warning'],
    ]);
  });

  it('is silent with mermaid-warnings off', async () => {
    expect(await found({ 'mermaid-warnings': 'off' })).toEqual([]);
  });

  it('leaves a code for a warn rule a warning', async () => {
    const d = await lintMarkdown(
      'a.mmd',
      'venn-beta\n  set A\n  set B\n  set A\n',
      {},
      resolveRules({ rules: { 'no-experimental': 'off' } }),
    );
    expect(
      d
        .filter((x) => x.ruleId.startsWith('mermaid/'))
        .map((x) => [x.ruleId, x.severity]),
    ).toEqual([['mermaid/VENN_DUPLICATE', 'warning']]);
  });
});

describe("a warning's related entries", () => {
  const mermaidFindings = async (body: string) =>
    (await lintMarkdown('a.mmd', body))
      .filter((d) => d.ruleId.startsWith('mermaid/'))
      .map((d) => [d.line, d.ruleId]);

  it('reports the other occurrences of a code that lists them', async () => {
    expect(
      await mermaidFindings('sankey-beta\n\nA,B,abc\nB,C,10\nC,D,xyz\n'),
    ).toEqual([
      [3, 'mermaid/SANKEY_INVALID_VALUE'],
      [5, 'mermaid/SANKEY_INVALID_VALUE'],
    ]);
  });

  // Each listed code, with two and three defects in more than one order.
  // These codes overlap no rule of ours, so the coverage fixture, keyed by
  // rule, has no place for them.
  it.each([
    ['block, two spans', 'block\n  a:0\n  b\n  c:0\n', [2, 4]],
    [
      'block, columns and spans in nested blocks',
      'block\n  block:g:0\n    x:0\n    columns 0\n  end\n  c:0\n',
      [2, 3, 4, 6],
    ],
    [
      'block, a span before a nested columns',
      'block\n  a:0\n  block:g\n    columns 0\n    x:0\n  end\n  c:0\n',
      [2, 4, 5, 7],
    ],
    [
      'eventmodeling, a gwt then a note',
      'eventmodeling\ntf 01 evt A\ngwt 08 given evt A then evt A\nnote 07 {\n  x\n}\n',
      [3, 4],
    ],
    [
      'eventmodeling, a note, a gwt and a note around a frame',
      'eventmodeling\nnote 07 {\n  x\n}\ntf 01 evt A\ngwt 09 given evt A then evt A\nnote 01 {\n  ok\n}\nnote 05 {\n  z\n}\n',
      [2, 6, 10],
    ],
    [
      'treemap, two values',
      'treemap\n"Root"\n  "a": 1.2.3\n  "b": 2\n  "c": 1_000\n',
      [3, 5],
    ],
    [
      'treemap, three values across sections',
      'treemap\n"A"\n  "S1"\n    "x": 1.2.3\n"B"\n  "y": .\n  "S2"\n    "z": 1_0\n',
      [4, 6, 8],
    ],
  ] as const)('reports each occurrence: %s', async (_name, body, lines) => {
    const findings = await mermaidFindings(body);
    expect(findings.map(([line]) => line)).toEqual(lines);
    expect(new Set(findings.map(([, id]) => id)).size).toBe(1);
  });

  it('reports each clamped ishikawa cause, with the baseline cause as context', async () => {
    const diagnostics = (
      await lintMarkdown('a.mmd', 'ishikawa\nE\n    A\n  B\n  C\n   D\n')
    ).filter((d) => d.ruleId === 'mermaid/ISHIKAWA_INDENT_CLAMPED');
    expect(
      diagnostics.map(({ line, message, related }) => ({
        line,
        message,
        related,
      })),
    ).toEqual([
      {
        line: 4,
        message:
          '`B` is indented less than the first cause, so it is a top-level cause.',
        related: [
          {
            line: 3,
            column: 5,
            message: 'First cause (`A`) sets the baseline indentation.',
          },
        ],
      },
      {
        line: 5,
        message:
          '`C` is indented less than the first cause, so it is a top-level cause.',
        related: undefined,
      },
      {
        line: 6,
        message:
          '`D` is indented less than the first cause, so it is a top-level cause.',
        related: undefined,
      },
    ]);
  });

  it('reads a later place as context for a code left out of the list', async () => {
    // TREEMAP_TRAILING_BLANK is raised once per blank and lists the row the
    // blank indents, on the next line: context, not a second defect.
    const diagnostics = (
      await lintMarkdown(
        'a.mmd',
        'treemap\n"Root"\n"r" \n"s": 1\n"t" \n"u": 2\n',
      )
    ).filter((d) => d.ruleId === 'mermaid/TREEMAP_TRAILING_BLANK');
    expect(diagnostics.map(({ line, related }) => [line, related])).toEqual([
      [3, [{ line: 4, column: 1, message: 'The row it indents.' }]],
      [5, [{ line: 6, column: 1, message: 'The row it indents.' }]],
    ]);
  });

  it('reports a code that is not checked once, though it lists a later place', async () => {
    // RADAR_EMPTY_RANGE is raised at `max 2` and lists the `min 2` option
    // after it, which is context and not a second defect.
    expect(
      await mermaidFindings(
        'radar-beta\n  axis A, B, C\n  curve one{1, 2, 3}\n  max 2\n  min 2\n',
      ),
    ).toEqual([[4, 'mermaid/RADAR_EMPTY_RANGE']]);
  });
});

describe('a mapped warning whose key names a keyword', () => {
  it('matches the keyword in any case, so a repeat is reported once', async () => {
    for (const [body, ruleId] of [
      ['venn-beta\n  SET A\n  SET B\n  SET A\n', 'venn-duplicate-set'],
      [
        'venn-beta\n  set A\n  set B\n  UNION A,B\n  Union A,B\n',
        'venn-duplicate-union',
      ],
    ]) {
      // Both rules are off by default on mermaid 13, which reports the
      // repeat itself; turned on, each wins its line.
      const found = (
        await lintMarkdown(
          'a.mmd',
          body,
          {},
          resolveRules({ rules: { [ruleId]: 'warn' } }),
        )
      ).filter((d) => d.ruleId.startsWith('mermaid/') || d.ruleId === ruleId);
      expect(
        found.map((d) => d.ruleId),
        body,
      ).toEqual([ruleId]);
    }
  });
});

describe('a mapped warning on a line its rule does not report', () => {
  const warningsOf = async (body: string, rules = resolveRules()) =>
    (await lintMarkdown('a.mmd', body, {}, rules)).filter(
      (d) =>
        d.ruleId.startsWith('mermaid/') ||
        ['sankey-non-positive-value', 'venn-non-positive-size'].includes(
          d.ruleId,
        ),
    );

  it('reports a venn size too large to lay out, which venn-non-positive-size does not flag', async () => {
    const body = `venn-beta\n  set A: ${'9'.repeat(155)}\n  set B\n`;
    expect((await warningsOf(body)).map((d) => [d.line, d.ruleId])).toEqual([
      [2, 'mermaid/VENN_INVALID_SIZE'],
    ]);
  });

  it('reports a negative sankey value once, as mermaid/SANKEY_INVALID_VALUE', async () => {
    // On mermaid 13 sankey-non-positive-value reports a zero alone.
    const body = 'sankey-beta\nA,B,10\nB,C,-5\nC,D,0\n';
    expect((await warningsOf(body)).map((d) => [d.line, d.ruleId])).toEqual([
      [3, 'mermaid/SANKEY_INVALID_VALUE'],
      [4, 'sankey-non-positive-value'],
    ]);
  });

  it('reports a zero and a negative venn size on one line, each once', async () => {
    // No entry maps VENN_INVALID_SIZE to venn-non-positive-size, so the
    // rule's finding for the zero does not drop mermaid's for the negative.
    const body = 'venn-beta\n  set A: 0 set B: -1\n  set C: 5\n';
    expect((await warningsOf(body)).map((d) => [d.line, d.message])).toEqual([
      [2, expect.stringContaining('venn set `A` has a non-positive size (0)')],
      [2, expect.stringContaining('-1')],
    ]);
  });

  it('reports a sankey value that is not a number, which no rule flags', async () => {
    const body = 'sankey-beta\nA,B,10\nB,C,abc\n';
    expect(
      (await warningsOf(body)).map((d) => [d.line, d.ruleId, d.message]),
    ).toEqual([
      [
        3,
        'mermaid/SANKEY_INVALID_VALUE',
        'The value "abc" of the link from "B" to "C" is not a number: it counts as 0.',
      ],
    ]);
  });

  it("reports mermaid's warning under a directive naming the rule alone", async () => {
    const body =
      'sankey-beta\nA,B,10\n%% mermaid-lint-disable-next-line sankey-non-positive-value: a refund\nB,C,-5\n';
    expect((await warningsOf(body)).map((d) => [d.line, d.ruleId])).toEqual([
      [4, 'mermaid/SANKEY_INVALID_VALUE'],
    ]);
  });

  it('suppresses both with a directive naming mermaid-warnings too, or all', async () => {
    for (const ids of [
      ' sankey-non-positive-value, mermaid-warnings: a refund',
      ' all: a refund',
    ]) {
      const body = `sankey-beta\nA,B,10\n%% mermaid-lint-disable-next-line${ids}\nB,C,-5\n`;
      expect(await warningsOf(body), ids).toEqual([]);
    }
  });
});
