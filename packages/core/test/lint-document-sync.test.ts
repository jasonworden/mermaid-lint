// lintDocumentSync, the synchronous twin of lintDocument for a preloaded
// mermaid 13. Every case runs both and holds them equal, so the sync path can
// only drift from the async one by failing here.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type DocumentLintResult,
  type LintOptions,
  type Mermaid13Handle,
  type MermaidSource,
  type ResolvedRules,
  lintDocument,
  lintDocumentSync,
  preloadMermaid13,
  resolveRules,
} from '../index.js';
import { host, setHost } from '../src/host.js';
import {
  makeMermaid13Project,
  makeStubMermaid13Project,
} from './helpers/mermaid-project.js';

let source: MermaidSource;
let handle: Mermaid13Handle;

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  source = { from: 'project', baseDir: await makeMermaid13Project() };
  handle = await preloadMermaid13(source);
}, 60_000);

/** The sync result, after asserting it equals the async one. */
async function both(
  path: string,
  text: string,
  options?: Omit<LintOptions, 'mermaid'>,
  rules?: ResolvedRules,
  via: { source: MermaidSource; handle: Mermaid13Handle } = { source, handle },
): Promise<DocumentLintResult> {
  const sync = lintDocumentSync(path, text, via.handle, options, rules);
  const async = await lintDocument(
    path,
    text,
    { ...options, mermaid: via.source },
    rules,
  );
  expect(sync).toEqual(async);
  return sync;
}

const all = (r: DocumentLintResult) => [
  ...r.blocks.flatMap((b) => b.diagnostics),
  ...r.document,
];

const BROKEN = 'flowchart TD\n  A[open --> B\n';

describe('lintDocumentSync', () => {
  it('reports nothing for a valid .mmd', async () => {
    const r = await both('a.mmd', 'flowchart TD\n  A --> B\n');
    expect(r.blocks).toHaveLength(1);
    expect(all(r)).toEqual([]);
  });

  it('reports a broken .mmd at its line and column', async () => {
    const r = await both('a.mmd', BROKEN);
    expect(all(r)).toHaveLength(1);
    expect(all(r)[0]).toMatchObject({
      line: 2,
      column: 4,
      ruleId: 'mermaid',
      severity: 'error',
    });
  });

  it('maps a fenced error to its document line', async () => {
    const text = `# Doc\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
    const r = await both('doc.md', text);
    expect(all(r)).toHaveLength(1);
    expect(all(r)[0]).toMatchObject({ line: 5, ruleId: 'mermaid' });
  });

  it('reads backtick, tilde and list-item fences; blockquoted ones not at all', async () => {
    const text = [
      '```mermaid',
      'flowchart TD',
      '  A[open --> B',
      '```',
      '',
      '~~~mermaid',
      'flowchart TD',
      '  A[open --> B',
      '~~~',
      '',
      '> ```mermaid',
      '> flowchart TD',
      '>   A[open --> B',
      '> ```',
      '',
      '- item',
      '',
      '  ```mermaid',
      '  flowchart TD',
      '    A[open --> B',
      '  ```',
      '',
    ].join('\n');
    const r = await both('doc.md', text);
    // core's extractor reads no fence inside a blockquote (see extract.test.ts).
    expect(r.blocks.map((b) => b.block.line)).toEqual([1, 6, 18]);
    expect(
      r.blocks.map((b) => b.diagnostics.map((d) => [d.line, d.ruleId])),
    ).toEqual([[[3, 'mermaid']], [[8, 'mermaid']], [[20, 'mermaid']]]);
  });

  it('reports semantic findings', async () => {
    const r = await both(
      'a.mmd',
      'flowchart TD\n  A --> A\n',
      undefined,
      resolveRules({ semantic: true }),
    );
    expect(all(r).map((d) => d.ruleId)).toContain('no-self-loop');
  });

  // A mermaid 13 warning is dropped only where the rule it maps to reports
  // the same line (MERMAID_WARNING_OVERLAPS); both paths decide it alike.
  it("reports mermaid's warnings where no rule reports their line", async () => {
    const venn = `venn-beta\n  set A: ${'9'.repeat(155)}\n  set B\n`;
    expect(
      all(await both('a.mmd', venn)).map((d) => [d.line, d.ruleId]),
    ).toEqual([
      [1, 'no-experimental'],
      [2, 'mermaid/VENN_INVALID_SIZE'],
    ]);
    // Off by default on mermaid 13, which reports the repeat itself.
    const repeated = 'venn-beta\n  set A\n  set B\n  set A\n';
    expect(
      all(await both('a.mmd', repeated)).map((d) => [d.line, d.ruleId]),
    ).toEqual([
      [1, 'no-experimental'],
      [4, 'mermaid/VENN_DUPLICATE'],
    ]);
    const turnedOn = resolveRules({ rules: { 'venn-duplicate-set': 'warn' } });
    expect(
      all(await both('a.mmd', repeated, undefined, turnedOn)).map((d) => [
        d.line,
        d.ruleId,
      ]),
    ).toEqual([
      [1, 'no-experimental'],
      [4, 'venn-duplicate-set'],
    ]);
    const suppressed =
      'venn-beta\n  set A\n  set B\n  %% mermaid-lint-disable-next-line venn-duplicate-set: on purpose\n  set A\n';
    expect(
      all(await both('a.mmd', suppressed, undefined, turnedOn)).map((d) => [
        d.line,
        d.ruleId,
      ]),
    ).toEqual([
      [1, 'no-experimental'],
      [5, 'mermaid/VENN_DUPLICATE'],
    ]);
  });

  it('honors a diagram directive on a syntax error', async () => {
    const r = await both(
      'a.mmd',
      `%% mermaid-lint-disable-diagram mermaid: on purpose\n${BROKEN}`,
    );
    expect(all(r)).toEqual([]);
  });

  it('honors a file directive on a syntax error', async () => {
    const r = await both(
      'doc.md',
      `<!-- mermaid-lint-disable-file mermaid: reason -->\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`,
    );
    expect(all(r)).toEqual([]);
  });

  it('reports an unused file directive once, in document', async () => {
    const r = await both(
      'doc.md',
      '<!-- mermaid-lint-disable-file no-self-loop: reason -->\n\n```mermaid\nflowchart TD\n  A --> B\n```\n',
    );
    expect(r.blocks[0].diagnostics).toEqual([]);
    expect(r.document).toHaveLength(1);
    expect(r.document[0]).toMatchObject({
      line: 1,
      ruleId: 'suppression-unused',
    });
  });

  it('reports an unclosed fence as the structural error', async () => {
    const r = await both('doc.md', '# Doc\n\n```mermaid\nflowchart TD\n');
    expect(all(r)).toHaveLength(1);
    expect(all(r)[0]).toMatchObject({
      line: 3,
      message: 'unclosed ```mermaid fence (no closing ``` found)',
    });
  });

  it('honors the fences option', async () => {
    const r = await both('doc.md', `~~~mermaid\n${BROKEN}~~~\n`, {
      fences: ['backtick'],
    });
    expect(r).toEqual({ blocks: [], document: [] });
  });

  for (const text of ['', '\n\n']) {
    it(`reports an empty .mmd (${JSON.stringify(text)})`, async () => {
      const r = await both('a.mmd', text);
      expect(all(r)).toHaveLength(1);
      expect(all(r)[0]).toMatchObject({
        line: 1,
        message: 'empty mermaid block',
      });
    });
  }

  it('places a CRLF error where its LF twin does', async () => {
    const lf = `# Doc\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
    const crlf = await both('doc.md', lf.replace(/\n/g, '\r\n'));
    const twin = await both('doc.md', lf);
    const at = (r: DocumentLintResult) => all(r).map((d) => [d.line, d.column]);
    expect(at(crlf)).toEqual(at(twin));
    expect(at(crlf)).toEqual([[5, 4]]);
  });

  it('neither runs merman nor loads a mermaid', () => {
    const original = host();
    const refuse = () => {
      throw new Error('the sync path reached the host');
    };
    setHost({ ...original, validateWithMerman: refuse, loadMermaid: refuse });
    try {
      const r = lintDocumentSync('a.mmd', BROKEN, handle);
      expect(all(r).map((d) => d.line)).toEqual([2]);
    } finally {
      setHost(original);
    }
  });

  // `preloadMermaid13` loads mermaid's embedded-diagram pass, so the sync
  // path checks a `mermaid <id> { ... }` block instead of reporting it "not
  // checked". The inner diagram gets its own type's rules at the host's lines;
  // `renderSync` returns the inner diagram's warnings itself (the async path
  // parses each inner diagram to collect them); a folded block is skipped.
  it('checks an embedded diagram as lintDocument does, in .mmd and Markdown', async () => {
    const body = [
      'flowchart LR',
      '  A --> chart',
      '  mermaid chart {',
      '    pie',
      '      "x" : 1',
      '      "x" : 2',
      '  }',
      '  mermaid outer {',
      '    flowchart TB',
      '      style ghost fill:#cfc',
      '  }',
      '  mermaid folded {',
      '    pie',
      '      "y" : 1',
      '      "y" : 2',
      '  }',
      '  folded@{ view: collapsed }',
      '',
    ].join('\n');
    const found = (r: DocumentLintResult) =>
      all(r).map((d) => [d.line, d.ruleId]);
    expect(found(await both('a.mmd', body))).toEqual([
      [6, 'pie-duplicate-label'],
      [10, 'mermaid/STYLE_UNKNOWN_NODE'],
    ]);
    const md = `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
    const r = await both('doc.md', md);
    expect(found(r)).toEqual([
      [9, 'pie-duplicate-label'],
      [13, 'mermaid/STYLE_UNKNOWN_NODE'],
    ]);
    expect(all(r).some((d) => d.message.includes('not checked'))).toBe(false);
  });

  // `frontmatter-must-be-first` is off by default on mermaid 13 (13 reads the
  // frontmatter and draws the diagram), so on 13 neither path reports it. A
  // stub 13 that rejects the `---` line, as 12 does, holds both paths to the
  // syntax error alone.
  it('reports only the syntax error for misplaced frontmatter a mermaid 13 rejects', async () => {
    const stub = await makeStubMermaid13Project(`function check(text) {
  if (text.includes('%% a note'))
    throw Object.assign(new Error('frontmatter must open the diagram'), {
      line: 2,
      column: 1,
    });
}
export function createMermaid() {
  return {
    async parse(text) { check(text); },
    renderSync: check,
    async preload() {},
    getRegisteredDiagramsMetadata: () => [],
  };
}
`);
    const stubSource: MermaidSource = { from: 'project', baseDir: stub };
    const via = {
      source: stubSource,
      handle: await preloadMermaid13(stubSource),
    };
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
    const r = await both('doc.md', text, undefined, undefined, via);
    expect(all(r).map((d) => [d.line, d.ruleId])).toEqual([[5, 'mermaid']]);

    // The real mermaid 13 accepts it, and the rule is off by default there.
    const real = await both('doc.md', text);
    expect(all(real)).toEqual([]);
  });
});

// Each mermaid 13 warning is reported under its own id, `mermaid/<CODE>`,
// once per occurrence (the warning and each later `related` entry), and both
// paths agree (`both` asserts it) in .mmd and in Markdown.
describe('mermaid 13 warnings, one finding per occurrence', () => {
  const ours = (...off: string[]) =>
    resolveRules({
      rules: Object.fromEntries(
        ['require-acc-title', 'no-experimental', ...off].map((id) => [
          id,
          'off',
        ]),
      ),
    });
  const found = (r: DocumentLintResult) =>
    all(r).map((d) => [d.line, d.column, d.ruleId, d.message]);
  const fenced = (body: string) => `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;

  /** The findings in .mmd, after holding Markdown to them three lines down. */
  async function inBoth(body: string, rules: ResolvedRules) {
    const mmd = found(await both('a.mmd', body, undefined, rules));
    const md = found(await both('doc.md', fenced(body), undefined, rules));
    // A rule's message may cite a file line; mermaid's never does.
    const comparable = (rows: typeof mmd, shift: number) =>
      rows.map(([line, col, id, message]) => [
        (line as number) + shift,
        col,
        id,
        String(id).startsWith('mermaid/') ? message : '',
      ]);
    expect(comparable(md, 0)).toEqual(comparable(mmd, 3));
    return mmd;
  }

  it('reports a sankey value that is not a number and a negative one as mermaid, each under its own message, and a zero as the rule', async () => {
    expect(
      await inBoth('sankey-beta\n\nA,B,abc\nB,C,-2\nC,D,0\n', ours()),
    ).toEqual([
      [5, 1, 'sankey-non-positive-value', expect.stringContaining('(0)')],
      [
        3,
        5,
        'mermaid/SANKEY_INVALID_VALUE',
        'The value "abc" of the link from "A" to "B" is not a number: it counts as 0.',
      ],
      [4, 5, 'mermaid/SANKEY_INVALID_VALUE', expect.stringContaining('-2')],
    ]);
  });

  it('drops both venn repeats where the venn rules report them, and reports the set repeat with its rule off', async () => {
    const body =
      'venn-beta\n  set A\n  set B\n  union A,B\n  union A,B\n  set A\n';
    // Both rules are off by default on mermaid 13: mermaid reports each.
    expect(
      (await inBoth(body, ours())).map(([line, , id]) => [line, id]),
    ).toEqual([
      [5, 'mermaid/VENN_DUPLICATE'],
      [6, 'mermaid/VENN_DUPLICATE'],
    ]);
    const on = (...ids: string[]) =>
      resolveRules({
        rules: {
          'require-acc-title': 'off',
          'no-experimental': 'off',
          ...Object.fromEntries(ids.map((id) => [id, 'warn'])),
        },
      });
    expect(
      (
        await inBoth(body, on('venn-duplicate-set', 'venn-duplicate-union'))
      ).map(([line, , id]) => [line, id]),
    ).toEqual([
      [6, 'venn-duplicate-set'],
      [5, 'venn-duplicate-union'],
    ]);
    expect(
      (await inBoth(body, on('venn-duplicate-union'))).map(
        ([line, col, id, message]) => [line, col, id, message],
      ),
    ).toEqual([
      [5, 1, 'venn-duplicate-union', expect.any(String)],
      [6, 3, 'mermaid/VENN_DUPLICATE', 'Also repeated: `set A`.'],
    ]);
  });

  it('reports every dropped wardley link, each on its line', async () => {
    const body =
      'wardley-beta\ntitle T\ncomponent A [0.5, 0.5]\nA -> Ghost\nA -> Phantom\n';
    expect(await inBoth(body, ours('wardley-undefined-component'))).toEqual([
      [
        4,
        1,
        'mermaid/WARDLEY_LINK_DROPPED',
        'The link `A -> Ghost` is not drawn: `Ghost` names no anchor or component.',
      ],
      [
        5,
        1,
        'mermaid/WARDLEY_LINK_DROPPED',
        'The link `A -> Phantom` is not drawn either: `Phantom` names no anchor or component.',
      ],
    ]);
  });

  it('leaves out context: where a repeated name was first declared, even after the warning', async () => {
    // One warning at line 4; `related` lists the occurrence at line 5, then
    // the first declarations at lines 2 and 3.
    const body = 'venn-beta\n  set A\n  set B\n  set A\n  set B\n';
    expect(
      (await inBoth(body, ours('venn-duplicate-set'))).map(
        ([line, , id, message]) => [line, id, message],
      ),
    ).toEqual([
      [4, 'mermaid/VENN_DUPLICATE', expect.stringContaining('more than once')],
      [5, 'mermaid/VENN_DUPLICATE', 'Also repeated: `set B`.'],
    ]);
    const requirements =
      'requirementDiagram\n  requirement a {\n    id: 1\n  }\n  requirement a {\n    id: 2\n  }\n  requirement b {\n    id: 3\n  }\n  requirement b {\n    id: 4\n  }\n';
    expect(
      (await inBoth(requirements, ours('requirement-duplicate-name'))).map(
        ([line, , id, message]) => [line, id, message],
      ),
    ).toEqual([
      [
        5,
        'mermaid/REQUIREMENT_DUPLICATE',
        'The requirement "a" is defined again: the earlier definition is kept, and this one is left out.',
      ],
      [
        11,
        'mermaid/REQUIREMENT_DUPLICATE',
        'The requirement "b" is defined again: the earlier definition is kept, and this one is left out.',
      ],
    ]);
  });

  it('reports a code mermaid raises per repeat once per repeat, and never twice at one place', async () => {
    const git =
      'gitGraph\n  commit id: "a"\n  commit id: "a"\n  commit id: "a"\n';
    expect(
      (await inBoth(git, ours('gitgraph-duplicate-commit-id'))).map(
        ([line, , id]) => [line, id],
      ),
    ).toEqual([
      [3, 'mermaid/GIT_DUPLICATE_ID'],
      [4, 'mermaid/GIT_DUPLICATE_ID'],
    ]);
    // `related` restates the warning at its own range: reported once.
    const requirement =
      'requirementDiagram\n  requirement a {\n    id: 1\n  }\n  requirement a {\n    id: 2\n  }\n';
    expect(
      (await inBoth(requirement, ours('requirement-duplicate-name'))).map(
        ([line, , id]) => [line, id],
      ),
    ).toEqual([[5, 'mermaid/REQUIREMENT_DUPLICATE']]);
  });

  it('turns a related message into a sentence of its own', async () => {
    const wardley =
      'wardley-beta\ntitle T\ncomponent A [0.5, 0.5]\nA -> Ghost\nA -> Phantom\n';
    expect(
      (await inBoth(wardley, ours('wardley-undefined-component'))).map(
        ([line, , id, message]) => [line, id, message],
      ),
    ).toEqual([
      [
        4,
        'mermaid/WARDLEY_LINK_DROPPED',
        expect.stringMatching(/^The link `A -> Ghost`/),
      ],
      [
        5,
        'mermaid/WARDLEY_LINK_DROPPED',
        'The link `A -> Phantom` is not drawn either: `Phantom` names no anchor or component.',
      ],
    ]);
  });

  it("reports an embedded diagram's occurrences at their place in the host", async () => {
    const body =
      'flowchart LR\n  mermaid chart {\n    sankey-beta\n\n    A,B,abc\n    B,C,xyz\n  }\n';
    expect(
      (await inBoth(body, ours())).map(([line, col, id]) => [line, col, id]),
    ).toEqual([
      [5, 9, 'mermaid/SANKEY_INVALID_VALUE'],
      [6, 9, 'mermaid/SANKEY_INVALID_VALUE'],
    ]);
  });

  describe('severity', () => {
    const style = 'flowchart LR\n  A --> B\n  style ghost fill:#cfc\n';
    const pie = 'pie\n  "a" : 1\n  "a" : 2\n';
    const severities = async (body: string, rules: Record<string, string>) =>
      all(
        await both(
          'a.mmd',
          body,
          undefined,
          resolveRules({
            rules: { 'pie-duplicate-label': 'off', ...rules } as never,
          }),
        ),
      ).map((d) => [d.ruleId, d.severity]);

    it("takes mermaid-warnings' severity when the code has none", async () => {
      expect(await severities(style, { 'mermaid-warnings': 'error' })).toEqual([
        ['mermaid/STYLE_UNKNOWN_NODE', 'error'],
      ]);
      expect(await severities(style, { 'mermaid-warnings': 'off' })).toEqual(
        [],
      );
    });

    it("takes the code's own severity over mermaid-warnings', either way", async () => {
      expect(
        await severities(style, {
          'mermaid-warnings': 'off',
          'mermaid/STYLE_UNKNOWN_NODE': 'warn',
        }),
      ).toEqual([['mermaid/STYLE_UNKNOWN_NODE', 'warning']]);
      expect(
        await severities(style, { 'mermaid/STYLE_UNKNOWN_NODE': 'off' }),
      ).toEqual([]);
      expect(
        await severities(style, { 'mermaid/STYLE_UNKNOWN_NODE': 'error' }),
      ).toEqual([['mermaid/STYLE_UNKNOWN_NODE', 'error']]);
    });

    it('leaves the other codes at the group severity', async () => {
      expect(
        await severities(pie, { 'mermaid/STYLE_UNKNOWN_NODE': 'off' }),
      ).toEqual([['mermaid/PIE_DUPLICATE_SLICE', 'warning']]);
    });

    it('turns every code off with semantic: false', async () => {
      const r = await both(
        'a.mmd',
        style,
        undefined,
        resolveRules({
          semantic: false,
          rules: { 'mermaid/STYLE_UNKNOWN_NODE': 'error' },
        }),
      );
      expect(all(r)).toEqual([]);
    });
  });

  describe('suppression', () => {
    const body = (directive: string) =>
      `flowchart LR\n  A --> B\n  %% ${directive}\n  style ghost fill:#cfc\n`;
    const ids = async (text: string) => {
      const mmd = all(await both('a.mmd', text)).map((d) => d.ruleId);
      const md = all(await both('doc.md', fenced(text))).map((d) => d.ruleId);
      expect(md).toEqual(mmd);
      return mmd;
    };

    it('silences a code named by its id, by mermaid-warnings, or by all', async () => {
      for (const named of [
        'mermaid/STYLE_UNKNOWN_NODE',
        'mermaid-warnings',
        'all',
      ]) {
        expect(
          await ids(
            body(`mermaid-lint-disable-next-line ${named}: styled later`),
          ),
          named,
        ).toEqual([]);
      }
    });

    it('leaves a code alone when another code is named, and reports that directive unused', async () => {
      expect(
        await ids(
          body(
            'mermaid-lint-disable-next-line mermaid/PIE_DUPLICATE_SLICE: not this one',
          ),
        ),
      ).toEqual(['mermaid/STYLE_UNKNOWN_NODE', 'suppression-unused']);
    });

    it('accepts any well-formed code, and reports a malformed one as unknown', async () => {
      expect(
        await ids(
          body('mermaid-lint-disable-next-line mermaid/foo: lower case'),
        ),
      ).toEqual(['mermaid/STYLE_UNKNOWN_NODE', 'suppression-unknown-rule']);
    });

    it("ends a code's range where an enable names it or its group", async () => {
      const text = (enable: string) =>
        [
          'flowchart LR',
          '  A --> B',
          '  %% mermaid-lint-disable mermaid-warnings: styled later',
          '  style ghost fill:#cfc',
          `  %% mermaid-lint-enable ${enable}`,
          '  style phantom fill:#cfc',
          '',
        ].join('\n');
      for (const enable of ['mermaid-warnings', 'mermaid/STYLE_UNKNOWN_NODE']) {
        const r = await both('a.mmd', text(enable));
        expect(
          all(r).map((d) => [d.line, d.ruleId]),
          enable,
        ).toEqual([[6, 'mermaid/STYLE_UNKNOWN_NODE']]);
      }
    });
  });
});
