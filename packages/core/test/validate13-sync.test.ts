// The synchronous mermaid 13 path: preload once, then validate with no await.
// It is held to the async path on every parity fixture.
import { readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { host } from '../src/host.js';
import { preloadMermaid13 } from '../src/mermaid-source.js';
import {
  BUNDLED,
  type Mermaid13Handle,
  type MermaidSource,
  MermaidSourceError,
} from '../src/mermaid-types.js';
import {
  validateWithMermaid13,
  validateWithMermaid13Sync,
} from '../src/validate13.js';
import {
  makeMermaid13Project,
  makeMermaidProject,
  makeStubMermaid13Project,
} from './helpers/mermaid-project.js';

let source: MermaidSource;
let handle: Mermaid13Handle;
let asyncInstance: Awaited<
  ReturnType<ReturnType<typeof host>['loadMermaid']>
>['mermaid'];

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  source = { from: 'project', baseDir: await makeMermaid13Project() };
  handle = await preloadMermaid13(source);
  asyncInstance = (await host().loadMermaid(source)).mermaid;
}, 60_000);

describe('preloadMermaid13', () => {
  it('resolves with a handle on mermaid 13', () => {
    expect(handle.version).toMatch(/^13\./);
  });

  it('rejects a project mermaid 12', async () => {
    const baseDir = await makeMermaidProject({ version: '12.4.1' });
    const err = await preloadMermaid13({ from: 'project', baseDir }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect((err as Error).message).toContain(
      'project mermaid 12.4.1 is not supported: mermaid-lint 0.83.0 is the last release that lints with mermaid 12.',
    );
  });

  it('preloads the bundled mermaid too', async () => {
    const bundled = await preloadMermaid13(BUNDLED);
    expect(bundled.version).toBe('13.0.0');
    expect(typeof bundled.mermaid.renderSync).toBe('function');
  });

  it('rejects a directory with no mermaid, naming it', async () => {
    const baseDir = await realpath(
      await mkdtemp(join(tmpdir(), 'no-mermaid-')),
    );
    const err = await preloadMermaid13({ from: 'project', baseDir }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect((err as Error).message).toContain(baseDir);
  });

  it('rejects a mermaid 13 whose diagram types fail to preload', async () => {
    const baseDir =
      await makeStubMermaid13Project(`export function createMermaid() {
  return {
    renderSync() {},
    getRegisteredDiagramsMetadata: () => [{ id: 'flowchart' }],
    async preload() { throw new Error('no chunk'); },
  };
}
`);
    const err = await preloadMermaid13({ from: 'project', baseDir }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect((err as Error).message).toContain(
      'failed to preload its diagram types: no chunk',
    );
  });

  it('rejects a mermaid 13 with no renderSync or preload', async () => {
    const baseDir =
      await makeStubMermaid13Project(`export function createMermaid() {
  return { getRegisteredDiagramsMetadata: () => [] };
}
`);
    const err = await preloadMermaid13({ from: 'project', baseDir }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect((err as Error).message).toContain(
      'does not support synchronous validation',
    );
  });
});

describe('validateWithMermaid13Sync', () => {
  it('accepts a valid diagram', () => {
    expect(
      validateWithMermaid13Sync(handle, 'flowchart TD\n  A --> B\n'),
    ).toEqual({ ok: true, warnings: [] });
  });

  it('reports what the async path reports', async () => {
    const body = 'flowchart TD\n  A[open --> B\n';
    const sync = validateWithMermaid13Sync(handle, body);
    expect(sync).toEqual(await validateWithMermaid13(asyncInstance, body));
    expect(sync).toMatchObject({
      ok: false,
      error: { line: 2, col: 4 },
    });
    expect((sync as { error: { message: string } }).error.message).toBe(
      'Unclosed node label: the `[` has no closing `]`. Add `]` to close it.',
    );
  });

  it('accepts themes from an init directive and from front matter', () => {
    expect(
      validateWithMermaid13Sync(
        handle,
        '%%{init: {"theme":"dark"}}%%\nflowchart TD\n  A --> B\n',
      ),
    ).toEqual({ ok: true, warnings: [] });
    expect(
      validateWithMermaid13Sync(
        handle,
        '---\nconfig: { theme: forest }\n---\nflowchart TD\n  A --> B\n',
      ),
    ).toEqual({ ok: true, warnings: [] });
  });

  // mermaid loads the block pass embedded diagrams need on the first parse
  // of a text with a block; preloading every diagram type does not load it.
  it('validates an embedded diagram as the async path does', async () => {
    const valid =
      'flowchart LR\n  mermaid auth["Auth"] {\n    sequenceDiagram\n      A->>B: hi\n  }\n  auth --> B\n';
    expect(validateWithMermaid13Sync(handle, valid)).toEqual({
      ok: true,
      warnings: [],
    });
    const broken =
      'flowchart LR\n  mermaid auth["Auth"] {\n    sequenceDiagram\n      A->>: hi\n  }\n';
    const sync = validateWithMermaid13Sync(handle, broken);
    expect(sync).toEqual(await validateWithMermaid13(asyncInstance, broken));
    expect(sync).toMatchObject({ ok: false, error: { line: 4 } });
  });

  it('never passes a diagram that mermaid had not loaded what it needs for', () => {
    const stub = {
      version: '13.0.0',
      mermaid: {
        renderSync() {
          throw Object.assign(
            new Error('Not loaded: theme "x". Call prepare()...'),
            { code: 'NOT_LOADED' },
          );
        },
      },
    } as Mermaid13Handle;
    const r = validateWithMermaid13Sync(stub, 'flowchart TD\n  A --> B\n');
    expect(r).toMatchObject({ ok: false, error: { structural: true } });
    const { error } = r as { error: { message: string; line?: number } };
    expect(error.line).toBeUndefined();
    expect(error.message).toBe(
      'this diagram was not checked: mermaid 13 had not loaded what it needs (Not loaded: theme "x")',
    );
  });

  // The two paths share one mapper, so the async path reads the same error
  // as the same structural finding.
  it('maps NOT_LOADED from the async path to the same error', async () => {
    const notLoaded = Object.assign(
      new Error('Not loaded: theme "x". Call prepare()...'),
      { code: 'NOT_LOADED' },
    );
    const stub = {
      version: '13.0.0',
      mermaid: {
        renderSync() {
          throw notLoaded;
        },
      },
    } as Mermaid13Handle;
    const asyncStub = {
      parse: () => Promise.reject(notLoaded),
    } as unknown as Parameters<typeof validateWithMermaid13>[0];
    const body = 'flowchart TD\n  A --> B\n';
    const r = await validateWithMermaid13(asyncStub, body);
    expect(r).toEqual({
      ok: false,
      error: {
        message:
          'this diagram was not checked: mermaid 13 had not loaded what it needs (Not loaded: theme "x")',
        structural: true,
      },
    });
    expect(r).toEqual(validateWithMermaid13Sync(stub, body));
  });

  it('returns the warnings the async path returns', async () => {
    const body =
      'flowchart LR\n  cart[Cart] --> checkout[Checkout]\n  style pay fill:#cfc\n';
    const sync = validateWithMermaid13Sync(handle, body);
    expect(sync).toEqual(await validateWithMermaid13(asyncInstance, body));
    expect(sync).toEqual({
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

  // `renderSync` also returns what the renderer warns about, with no
  // position (an unknown gantt dependency, a dropped style). The synchronous
  // path always renders, so it reports them as the async path's render check
  // does: at the diagram's first line, column 1.
  it('reports a render warning with no position at the first line', async () => {
    const body =
      'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A :a1, 2024-01-01, 3d\n    Task B :after zz, 2d\n';
    const rendered = handle.mermaid.renderSync(body) as {
      warnings: { code: string; range?: unknown }[];
    };
    expect(rendered.warnings).toMatchObject([{ code: 'GANTT_UNKNOWN_TASK' }]);
    expect(rendered.warnings[0].range).toBeUndefined();
    const verdict = validateWithMermaid13Sync(handle, body);
    expect(verdict).toEqual({
      ok: true,
      warnings: [
        {
          code: 'GANTT_UNKNOWN_TASK',
          message:
            'No task has the id "zz" (named by "after"): the task starts at midnight today.',
          line: 1,
          col: 1,
          rangeless: true,
        },
      ],
    });
    expect(
      await validateWithMermaid13(asyncInstance, body, { render: true }),
    ).toEqual(verdict);
  });

  // `scripts/sync13-probe.mjs` found these on mermaid's own syntax docs and
  // the parity corpus. mermaid compiles gantt tasks when it renders, not when
  // it parses, so `renderSync` reports a task defect that `parse` accepts,
  // and so does the async path's render check. They are not parity fixtures:
  // that suite holds the two paths equal. If a later mermaid compiles at
  // parse time, this fails and the note in docs/mermaid-13.md goes.
  describe('known difference: gantt task defects', () => {
    const cases: [string, string, unknown][] = [
      [
        'a task with no start',
        'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 20',
        {
          message:
            'Task "Task A" has no start: the first task needs a start date or "after <id>".',
          line: 4,
          col: 12,
          code: 'GANTT_NO_START',
          endLine: 4,
          endCol: 16,
        },
      ],
      [
        'a trailing comma after a duration',
        'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : 2024-01-01, 7d,',
        {
          message:
            'Invalid date:7d (it is not a date in the "YYYY-MM-DD" format, nor one JavaScript can read).',
          line: 4,
          col: 12,
          code: 'GANTT_INVALID_DATE',
          endLine: 4,
          endCol: 29,
        },
      ],
      [
        'too many fields',
        'gantt\n  dateFormat YYYY-MM-DD\n  section A\n    Task A : a1, 2024-01-01, 7d, extra, more',
        {
          message:
            'Task "Task A" has too many fields: a task takes tags, then an id, a start, and an end or a duration.',
          line: 4,
          col: 12,
          code: 'GANTT_TOO_MANY_FIELDS',
          endLine: 4,
          endCol: 45,
        },
      ],
    ];
    for (const [what, body, error] of cases) {
      it(`renderSync rejects ${what}; parse accepts it`, async () => {
        expect(await validateWithMermaid13(asyncInstance, body)).toEqual({
          ok: true,
          warnings: [],
        });
        expect(validateWithMermaid13Sync(handle, body)).toEqual({
          ok: false,
          error,
        });
        expect(
          await validateWithMermaid13(asyncInstance, body, { render: true }),
        ).toEqual({ ok: false, error });
      });
    }
  });

  // Pins mermaid's behaviour, not ours: on 13.0.0, `preload` with every
  // diagram type does not load the pass embedded diagrams (`mermaid id
  // { ... }` blocks) need, so `renderSync` rejects one as NOT_LOADED until a
  // text with a block has been parsed. `preloadMermaid13` parses one to load
  // it ('validates an embedded diagram as the async path does', under
  // validateWithMermaid13Sync). When this starts failing, a mermaid release
  // loads the pass on `preload`: drop the warm-up parse in `preloadMermaid13`
  // and the subsection in docs/mermaid-13.md#embedded-diagrams-after-preload.
  describe('known upstream behaviour: preload leaves out embedded diagrams', () => {
    it('renderSync rejects an embedded diagram after preload alone', async () => {
      const mod = (await import('mermaid')) as unknown as {
        createMermaid(): {
          getRegisteredDiagramsMetadata(): { id: string }[];
          preload(options: { types: string[] }): Promise<void>;
          renderSync(text: string): unknown;
        };
      };
      const mermaid = mod.createMermaid();
      const types = mermaid
        .getRegisteredDiagramsMetadata()
        .map((d) => d.id)
        .filter((id) => id !== 'error' && id !== '---');
      await mermaid.preload({ types });
      const embedded =
        'flowchart LR\n  mermaid a {\n    flowchart LR\n      b\n  }\n';
      let thrown: unknown;
      try {
        mermaid.renderSync(embedded);
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toMatchObject({
        code: 'NOT_LOADED',
        message: expect.stringContaining(
          'Not loaded: diagram "mermaid blocks"',
        ),
      });
    }, 60_000);
  });

  // The synchronous path always renders, so it is held to the async path
  // with the render check on.
  describe('parity with the async path', () => {
    for (const dir of ['valid', 'invalid']) {
      const root = join(import.meta.dirname, 'fixtures', 'parity', dir);
      for (const file of readdirSync(root)) {
        it(`${dir}/${file}`, async () => {
          const body = readFileSync(join(root, file), 'utf8');
          expect(validateWithMermaid13Sync(handle, body)).toEqual(
            await validateWithMermaid13(asyncInstance, body, { render: true }),
          );
        });
      }
    }
  });
});
