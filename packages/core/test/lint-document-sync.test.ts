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
      [2, 'mermaid-warnings'],
    ]);
    const negative = 'sankey-beta\nA,B,10\nB,C,-5\n';
    expect(
      all(await both('a.mmd', negative)).map((d) => [d.line, d.ruleId]),
    ).toEqual([
      [1, 'no-experimental'],
      [3, 'sankey-non-positive-value'],
    ]);
    const suppressed =
      'sankey-beta\nA,B,10\n%% mermaid-lint-disable-next-line sankey-non-positive-value: a refund\nB,C,-5\n';
    expect(
      all(await both('a.mmd', suppressed)).map((d) => [d.line, d.ruleId]),
    ).toEqual([
      [1, 'no-experimental'],
      [4, 'mermaid-warnings'],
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
      [10, 'mermaid-warnings'],
    ]);
    const md = `# Doc\n\n\`\`\`mermaid\n${body}\`\`\`\n`;
    const r = await both('doc.md', md);
    expect(found(r)).toEqual([
      [9, 'pie-duplicate-label'],
      [13, 'mermaid-warnings'],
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
