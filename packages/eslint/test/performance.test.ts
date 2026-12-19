import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import * as nodeModule from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RuleContext } from '@eslint/core';
import markdown from '@eslint/markdown';
import { lintDocumentSync, preloadMermaid13 } from '@mermaid-lint/core';
import { ESLint, type Linter } from 'eslint';
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {
  makeMermaid12Project,
  makeMermaid13Project,
} from '../../core/test/helpers/mermaid-project.js';
import plugin from '../index.js';
import { DiagramSourceCode } from '../src/language.js';
import { getHandle } from '../src/state.js';

// Speed is why this plugin is mermaid 13 only, so its costs are pinned here
// by counting calls, never by timing them: one core pass per file, however
// many rules are on; one mermaid call per diagram; none for a file with no
// diagram; one load per process. `scripts/eslint-bench.mjs` has the numbers.

// Core as it is, with the two calls these tests count wrapped in spies.
vi.mock('@mermaid-lint/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@mermaid-lint/core')>();
  return {
    ...real,
    lintDocumentSync: vi.fn(real.lintDocumentSync),
    preloadMermaid13: vi.fn(real.preloadMermaid13),
  };
});

let cwd: string;
/** How many times `preload()` had loaded mermaid once `beforeAll` was done. */
let loadsAtStart: number;

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  cwd = await makeMermaid13Project();
  await plugin.preload({ mermaid: 'project', cwd });
  loadsAtStart = vi.mocked(preloadMermaid13).mock.calls.length;
}, 60_000);

afterEach(() => {
  vi.mocked(lintDocumentSync).mockClear();
});

const BROKEN = 'flowchart TD\n  A[open --> B\n';
const LOOP = 'flowchart TD\n  A --> A\n';
const fence = (body: string) => `\`\`\`mermaid\n${body}\`\`\`\n`;

/** `@eslint/markdown`'s language for `.md`, then every rule on. */
const ALL: Linter.Config[] = [
  { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
  ...plugin.configs.all,
];

async function lint(
  text: string,
  name: string,
  overrideConfig: Linter.Config[] = ALL,
): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(text, { filePath: join(cwd, name) });
  return result.messages;
}

/**
 * A spy on the preloaded mermaid's `renderSync`, the one call to mermaid,
 * restored after the test.
 */
function spyOnMermaid() {
  const handle = getHandle();
  if (!handle) throw new Error('not preloaded');
  const spy = vi.spyOn(handle.mermaid, 'renderSync');
  onTestFinished(() => spy.mockRestore());
  return spy;
}

/** The rule ids of `messages`, with the two rules the fixtures provoke. */
const provoked = (messages: Linter.LintMessage[]) =>
  messages
    .filter((m) =>
      ['mermaid-lint/syntax', 'mermaid-lint/no-self-loop'].includes(
        String(m.ruleId),
      ),
    )
    .map((m) => [m.ruleId, m.line]);

describe('one core pass per file, one mermaid call per diagram', () => {
  it('lints a .mmd file once with every rule on', async () => {
    const render = spyOnMermaid();
    expect(provoked(await lint(LOOP, 'a.mmd'))).toEqual([
      ['mermaid-lint/no-self-loop', 2],
    ]);
    expect(render).toHaveBeenCalledTimes(1);
    expect(lintDocumentSync).toHaveBeenCalledTimes(1);
  });

  it('calls mermaid once per fence in a Markdown file, in one pass', async () => {
    const render = spyOnMermaid();
    const text = `# Doc\n\n${fence(LOOP)}\n${fence(BROKEN)}\n${fence(LOOP)}`;
    expect(provoked(await lint(text, 'doc.md'))).toEqual([
      ['mermaid-lint/no-self-loop', 5],
      ['mermaid-lint/syntax', 10],
      ['mermaid-lint/no-self-loop', 15],
    ]);
    expect(render).toHaveBeenCalledTimes(3);
    expect(lintDocumentSync).toHaveBeenCalledTimes(1);
  });

  it("costs a fence-free Markdown file only core's extraction", async () => {
    const render = spyOnMermaid();
    const text = '# Doc\n\nProse.\n\n```js\nlet a;\n```\n';
    expect(await lint(text, 'doc.md')).toEqual([]);
    expect(render).not.toHaveBeenCalled();
    expect(lintDocumentSync).toHaveBeenCalledTimes(1);
  });

  it("lints each processor's virtual file once", async () => {
    const render = spyOnMermaid();
    const text = `# Doc\n\n${fence(LOOP)}\n${fence(BROKEN)}\n${fence(LOOP)}`;
    await lint(text, 'doc.md', [
      {
        files: ['**/*.md'],
        plugins: { markdown },
        processor: 'markdown/markdown',
      },
      ...plugin.configs.all,
    ]);
    expect(render).toHaveBeenCalledTimes(3);
    expect(lintDocumentSync).toHaveBeenCalledTimes(3);
  });

  it('keeps each file its own diagnostics', async () => {
    await writeFile(join(cwd, 'broken.mmd'), BROKEN);
    await writeFile(join(cwd, 'loop.mmd'), LOOP);
    await writeFile(join(cwd, 'loop.md'), `# Loop\n\n${fence(LOOP)}`);
    const eslint = new ESLint({
      cwd,
      overrideConfigFile: true,
      overrideConfig: ALL,
    });
    const results = await eslint.lintFiles([
      'broken.mmd',
      'loop.mmd',
      'loop.md',
    ]);
    const byFile = Object.fromEntries(
      results.map((r) => [relative(cwd, r.filePath), provoked(r.messages)]),
    );
    expect(byFile).toEqual({
      'broken.mmd': [['mermaid-lint/syntax', 2]],
      'loop.mmd': [['mermaid-lint/no-self-loop', 2]],
      'loop.md': [['mermaid-lint/no-self-loop', 5]],
    });
    expect(lintDocumentSync).toHaveBeenCalledTimes(3);
  });
});

describe("each rule's listeners", () => {
  // ESLint registers every listener a rule returns, on every file, so a rule
  // returns only the one its file's language can call.
  const contextFor = (sourceCode: unknown) =>
    ({ sourceCode }) as unknown as RuleContext;

  it("return only Diagram in the plugin's language", () => {
    const sourceCode = new DiagramSourceCode({
      text: '',
      ast: {
        type: 'Diagram',
        loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
        range: [0, 0],
      },
    });
    for (const [id, rule] of Object.entries(plugin.rules)) {
      expect(Object.keys(rule.create(contextFor(sourceCode))), id).toEqual([
        'Diagram',
      ]);
    }
  });

  it("return Diagram for a Diagram root that is not this module's class", () => {
    // What a language from another installed copy of the plugin hands over.
    const foreign = { text: '', ast: { type: 'Diagram' } };
    expect(foreign).not.toBeInstanceOf(DiagramSourceCode);
    for (const [id, rule] of Object.entries(plugin.rules)) {
      expect(Object.keys(rule.create(contextFor(foreign))), id).toEqual([
        'Diagram',
      ]);
    }
  });

  it('return only root in any other language', () => {
    for (const sourceCode of [
      { text: '' },
      { text: '', ast: { type: 'root' } },
    ]) {
      for (const [id, rule] of Object.entries(plugin.rules)) {
        expect(Object.keys(rule.create(contextFor(sourceCode))), id).toEqual([
          'root',
        ]);
      }
    }
  });

  it("checks a .mmd file whose language comes from another copy's module", async () => {
    // A second instance of the language module, as a second install would load.
    const copy = (await import(
      // @ts-expect-error: the query only makes the module load a second time.
      '../src/language.js?second-copy'
    )) as typeof import('../src/language.js');
    expect(copy.mermaidLanguage).not.toBe(plugin.languages.mermaid);
    const messages = await lint(BROKEN, 'a.mmd', [
      {
        files: ['**/*.mmd'],
        plugins: { other: { languages: { mermaid: copy.mermaidLanguage } } },
        language: 'other/mermaid',
      },
      {
        files: ['**/*.mmd'],
        plugins: { 'mermaid-lint': plugin },
        rules: { 'mermaid-lint/syntax': 'error' },
      },
    ]);
    expect(provoked(messages)).toEqual([['mermaid-lint/syntax', 2]]);
  });
});

describe('preload', () => {
  it('loads mermaid once, however many files are linted', async () => {
    // `beforeAll`'s one load: vitest gives this file its own module graph,
    // so the plugin's memo started empty.
    expect(loadsAtStart).toBe(1);
    const before = vi.mocked(preloadMermaid13).mock.calls.length;
    const names: string[] = [];
    for (let i = 0; i < 10; i++) {
      await writeFile(join(cwd, `d${i}.mmd`), i % 2 ? LOOP : BROKEN);
      await writeFile(join(cwd, `d${i}.md`), `# D\n\n${fence(LOOP)}`);
      names.push(`d${i}.mmd`, `d${i}.md`);
    }
    const eslint = new ESLint({
      cwd,
      overrideConfigFile: true,
      overrideConfig: ALL,
    });
    const results = await eslint.lintFiles(names);
    expect(results).toHaveLength(20);
    expect(results.every((r) => r.messages.length > 0)).toBe(true);
    expect(preloadMermaid13).toHaveBeenCalledTimes(before);
  });

  it('reuses the load for every spelling of the same directory', async () => {
    const before = vi.mocked(preloadMermaid13).mock.calls.length;
    await plugin.preload({ mermaid: 'project', cwd });
    await plugin.preload({ mermaid: 'project', cwd: `${cwd}/` });
    await plugin.preload({ mermaid: 'project', cwd: join(cwd, 'sub', '..') });
    await plugin.preload({
      mermaid: 'project',
      cwd: relative(process.cwd(), cwd) || '.',
    });
    expect(preloadMermaid13).toHaveBeenCalledTimes(before);
  });

  it('loads the bundled copy once, whatever the directory', async () => {
    const before = vi.mocked(preloadMermaid13).mock.calls.length;
    await plugin.preload();
    await plugin.preload({ cwd });
    await plugin.preload({ mermaid: 'bundled', cwd: join(cwd, 'sub') });
    expect(preloadMermaid13).toHaveBeenCalledTimes(before + 1);
    // Still once after a project load in between.
    await plugin.preload({ mermaid: 'project', cwd });
    await plugin.preload();
    expect(preloadMermaid13).toHaveBeenCalledTimes(before + 1);
  });

  it('shares one load between concurrent calls', async () => {
    const dir = await makeMermaid13Project();
    const before = vi.mocked(preloadMermaid13).mock.calls.length;
    await Promise.all([
      plugin.preload({ mermaid: 'project', cwd: dir }),
      plugin.preload({ mermaid: 'project', cwd: dir }),
      plugin.preload({ mermaid: 'project', cwd: dir }),
    ]);
    expect(preloadMermaid13).toHaveBeenCalledTimes(before + 1);
  });
});

// Needs `pnpm -r build`: the child process runs the built plugin and core.
// The hook below is `module.registerHooks`, new in Node 22.15, so these skip
// on Node 22.12-22.14 (the repo's floor). CI's Node 22 leg installs the latest
// 22.x, so they run there and on every newer Node.
const hasRegisterHooks =
  typeof (nodeModule as unknown as Record<string, unknown>).registerHooks ===
  'function';

describe.skipIf(!hasRegisterHooks)('what linting loads', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const fromPlugin = nodeModule.createRequire(
    join(root, 'packages/eslint/package.json'),
  );
  /** The real directory of core's dependency `name`. */
  const packageDir = (name: string) =>
    realpathSync(join(root, 'packages/core/node_modules', name));
  // The legacy mermaid 12 pipeline: mermaid 12 (core's `mermaid-12` dev
  // dependency) and what only it needs. (The project's mermaid 13 in these
  // tests is a link to the copy core bundles, so the bundled mermaid 13 and
  // the project's are one directory.)
  const FORBIDDEN = {
    jsdom: packageDir('jsdom'),
    merman: packageDir('@mermanjs/web-analysis'),
    'mermaid 12': packageDir('mermaid-12'),
  };

  /**
   * Run `body` in a fresh Node process, after a hook that records the URL of
   * every module loaded from then on, and return the files.
   */
  async function loadedBy(body: string): Promise<string[]> {
    const url = (path: string) => JSON.stringify(pathToFileURL(path).href);
    const script = join(cwd, 'loads.mjs');
    await writeFile(
      script,
      `import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
const loaded = [];
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:')) loaded.push(fileURLToPath(url));
    return nextLoad(url, context);
  },
});
const { ESLint } = await import(${url(fromPlugin.resolve('eslint'))});
const { default: markdown } = await import(${url(fromPlugin.resolve('@eslint/markdown'))});
const { default: plugin } = await import(${url(join(root, 'packages/eslint/dist/index.js'))});
const core = await import(${url(join(root, 'packages/core/dist/index.js'))});
${body}
process.stdout.write(JSON.stringify(loaded));
`,
    );
    const run = spawnSync(process.execPath, [script], {
      cwd,
      encoding: 'utf8',
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    return JSON.parse(run.stdout) as string[];
  }

  const inside = (files: string[], dir: string) =>
    files.filter((f) => f.startsWith(`${dir}${sep}`));

  it.each([
    ['preload()', '{}'],
    ['preload({ mermaid: "project" })', "{ mermaid: 'project' }"],
  ])('loads no jsdom or merman after %s', async (_, options) => {
    const files = await loadedBy(`
await plugin.preload(${options});
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
    ...plugin.configs.all,
  ],
});
const results = [
  ...(await eslint.lintText(${JSON.stringify(BROKEN)}, { filePath: 'broken.mmd' })),
  ...(await eslint.lintText(${JSON.stringify(`# Doc\n\n${fence(BROKEN)}`)}, { filePath: 'doc.md' })),
];
if (!results.every((r) => r.messages.some((m) => m.ruleId === 'mermaid-lint/syntax'))) {
  throw new Error('not linted');
}
`);
    // The run did load mermaid 13, so the hook saw the loads that matter.
    expect(
      inside(files, realpathSync(join(cwd, 'node_modules', 'mermaid'))),
    ).not.toEqual([]);
    for (const [name, dir] of Object.entries(FORBIDDEN)) {
      expect(inside(files, dir), name).toEqual([]);
    }
  });

  it("loads none of them on core's default async path", async () => {
    const files = await loadedBy(`
const result = await core.lintDocument('a.mmd', ${JSON.stringify(BROKEN)});
if (result.blocks[0].diagnostics.length !== 1) throw new Error('not linted');
`);
    for (const [name, dir] of Object.entries(FORBIDDEN)) {
      expect(inside(files, dir), name).toEqual([]);
    }
  });

  it('sees each of them load on the legacy mermaid 12 pipeline', async () => {
    // The control: the same harness does see what the two above must not load.
    const legacy = await makeMermaid12Project();
    const files = await loadedBy(`
const result = await core.lintDocument('a.mmd', ${JSON.stringify(BROKEN)}, {
  mermaid: { from: 'project', baseDir: ${JSON.stringify(legacy)} },
});
if (result.blocks[0].diagnostics.length !== 1) throw new Error('not linted');
`);
    for (const [name, dir] of Object.entries(FORBIDDEN)) {
      expect(inside(files, dir), name).not.toEqual([]);
    }
  });
});
