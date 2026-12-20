import { readFileSync } from 'node:fs';
import { mkdtemp, realpath, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALL_RULE_IDS,
  type ResolvedRules,
  defaultSeverityOn,
  lintDocumentSync,
  mermaidSource,
  preloadMermaid13,
  resolveRules,
} from '@mermaid-lint/core';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  makeMermaid12Project,
  makeMermaid13Project,
  makeMermaidProject,
  makeStubMermaid13Project,
} from '../../core/test/helpers/mermaid-project.js';
import plugin from '../index.js';
import { diagnosticsFor } from '../src/lint.js';
import { getHandle } from '../src/state.js';

let cwd: string;

// Loading every mermaid 13 diagram type is slow on a Windows runner;
// vitest's 10 s default for a hook leaves too little room.
beforeAll(async () => {
  cwd = await makeMermaid13Project();
  await plugin.preload();
}, 60_000);

async function lint(
  text: string,
  fileName = 'a.mmd',
  overrideConfig: Linter.Config[] = plugin.configs.recommended,
): Promise<Linter.LintMessage[]> {
  const eslint = new ESLint({ cwd, overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(text, {
    filePath: join(cwd, fileName),
  });
  return result.messages;
}

const BROKEN = 'flowchart TD\n  A[open --> B\n';

describe('the mermaid language on .mmd files', () => {
  it('reports nothing for a valid diagram', async () => {
    expect(await lint('flowchart TD\n  A --> B\n')).toEqual([]);
  });

  it("reports a syntax error with core's message at core's position", async () => {
    const handle = await preloadMermaid13(mermaidSource('bundled', cwd));
    const [expected] = lintDocumentSync('a.mmd', BROKEN, handle).blocks[0]
      .diagnostics;
    const messages = await lint(BROKEN);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: 'mermaid-lint/syntax',
      severity: 2,
      line: 2,
      column: 4,
      message: expected.message,
    });
  });

  it('takes the severity from the ESLint config', async () => {
    const warn = await lint(BROKEN, 'a.mmd', [
      ...plugin.configs.recommended,
      { rules: { 'mermaid-lint/syntax': 'warn' } },
    ]);
    expect(warn.map((m) => m.severity)).toEqual([1]);
    const off = await lint(BROKEN, 'a.mmd', [
      ...plugin.configs.recommended,
      { rules: { 'mermaid-lint/syntax': 'off' } },
    ]);
    expect(off).toEqual([]);
  });

  it('reports a semantic rule under its own name', async () => {
    const messages = await lint(
      'flowchart TD\n  A --> A\n',
      'a.mmd',
      plugin.configs.all,
    );
    expect(messages.map((m) => m.ruleId)).toContain(
      'mermaid-lint/no-self-loop',
    );
  });

  // Off by default on mermaid 13, and reported once the ESLint config turns
  // it on, at its own default severity or another.
  it('reports frontmatter-must-be-first only when the config turns it on', async () => {
    const text = '%% a note\n---\ntitle: T\n---\nflowchart TD\n  A --> B\n';
    expect(await lint(text)).toEqual([]);
    for (const severity of ['error', 'warn'] as const) {
      const messages = await lint(text, 'a.mmd', [
        ...plugin.configs.recommended,
        { rules: { 'mermaid-lint/frontmatter-must-be-first': severity } },
      ]);
      expect(messages).toMatchObject([
        { ruleId: 'mermaid-lint/frontmatter-must-be-first', line: 2 },
      ]);
    }
  });

  it("honors core's suppression directives", async () => {
    const text = `%% mermaid-lint-disable-diagram mermaid: on purpose\n${BROKEN}`;
    expect(await lint(text)).toEqual([]);
  });

  it.each([
    ['an empty file', ''],
    ['a file of blank lines', '\n\n'],
  ])('reports %s as an empty block at line 1', async (_, text) => {
    const handle = await preloadMermaid13(mermaidSource('bundled', cwd));
    const [expected] = lintDocumentSync('a.mmd', text, handle).blocks[0]
      .diagnostics;
    expect(expected.message).toContain('empty mermaid block');
    const messages = await lint(text);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: 'mermaid-lint/syntax',
      line: 1,
      message: expected.message,
    });
  });

  it('lints a .mermaid file as it lints a .mmd file', async () => {
    const strip = (ms: Linter.LintMessage[]) =>
      ms.map(({ ruleId, line, column, message, severity }) => ({
        ruleId,
        line,
        column,
        message,
        severity,
      }));
    const mermaid = await lint(BROKEN, 'a.mermaid');
    expect(mermaid).toHaveLength(1);
    expect(strip(mermaid)).toEqual(strip(await lint(BROKEN, 'a.mmd')));
  });

  // The inner diagram of a `mermaid <id> { ... }` block is checked with its
  // own type's rules at its lines in the file, and mermaid's warnings from
  // inside it are reported, as the CLI reports them.
  it('reports inside an embedded diagram at its lines in the file', async () => {
    const text = [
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
      '',
    ].join('\n');
    expect(
      (await lint(text)).map((m) => [m.ruleId, m.line, m.severity]),
    ).toEqual([
      ['mermaid-lint/pie-duplicate-label', 6, 1],
      ['mermaid-lint/mermaid-warnings', 10, 1],
    ]);
  });

  // ESLint's rules are a fixed list, so every mermaid 13 warning code is
  // reported by `mermaid-warnings`, the code leading the message; `syntax`
  // reports none of them.
  it('reports each mermaid warning code as mermaid-warnings, the code first', async () => {
    const text = 'sankey-beta\n\nA,B,abc\nB,C,xyz\n';
    const off = [
      ...plugin.configs.recommended,
      { rules: { 'mermaid-lint/no-experimental': 'off' as const } },
    ];
    expect(
      (await lint(text, 'a.mmd', off)).map((m) => [
        m.ruleId,
        m.line,
        m.message,
      ]),
    ).toEqual([
      [
        'mermaid-lint/mermaid-warnings',
        3,
        'SANKEY_INVALID_VALUE: The value "abc" of the link from "A" to "B" is not a number: it counts as 0.',
      ],
      [
        'mermaid-lint/mermaid-warnings',
        4,
        'SANKEY_INVALID_VALUE: The value "xyz" of the link from "B" to "C" is not a number: it counts as 0.',
      ],
    ]);
  });

  // The rules mermaid 13 reports itself (core's offByDefaultOn, e.g.
  // venn-duplicate-set and VENN_DUPLICATE) are off under recommended, and the
  // shared pass leaves them at core's defaults, so mermaid-warnings reports
  // the defect once under either config, and the rule never does.
  it('reports a defect mermaid 13 covers once, as mermaid-warnings, under recommended and all', async () => {
    const text = 'venn-beta\n  set A\n  set B\n  set A\n';
    const noExperimental = {
      rules: { 'mermaid-lint/no-experimental': 'off' as const },
    };
    for (const config of [plugin.configs.recommended, plugin.configs.all]) {
      const found = (await lint(text, 'a.mmd', [...config, noExperimental]))
        .filter((m) =>
          [
            'mermaid-lint/mermaid-warnings',
            'mermaid-lint/venn-duplicate-set',
          ].includes(m.ruleId ?? ''),
        )
        .map((m) => [m.ruleId, m.line, m.message.split(':')[0]]);
      expect(found).toEqual([
        ['mermaid-lint/mermaid-warnings', 4, 'VENN_DUPLICATE'],
      ]);
    }
    // Turned on alone, the rule reports nothing: a rule cannot read another
    // rule's ESLint severity. Documented in the README.
    const ruleOnly = [
      ...plugin.configs.recommended,
      noExperimental,
      {
        rules: {
          'mermaid-lint/mermaid-warnings': 'off' as const,
          'mermaid-lint/venn-duplicate-set': 'warn' as const,
        },
      },
    ];
    expect(await lint(text, 'a.mmd', ruleOnly)).toEqual([]);
  });

  // The shared pass turns `pie-duplicate-label` off when its ESLint rule is
  // off, so core keeps mermaid's PIE_DUPLICATE_SLICE and mermaid-warnings
  // reports it, as the CLI does with that rule off. With the rule on, the
  // rule reports the defect once.
  it('reports a defect an own rule also reports as mermaid-warnings, when that rule is off', async () => {
    const text = 'pie\n  "x" : 1\n  "x" : 2\n';
    const off = [
      ...plugin.configs.recommended,
      { rules: { 'mermaid-lint/pie-duplicate-label': 'off' as const } },
    ];
    expect(
      (await lint(text, 'a.mmd', off)).map((m) => [
        m.ruleId,
        m.line,
        m.message.split(':')[0],
      ]),
    ).toEqual([['mermaid-lint/mermaid-warnings', 3, 'PIE_DUPLICATE_SLICE']]);
    expect((await lint(text)).map((m) => m.ruleId)).toEqual([
      'mermaid-lint/pie-duplicate-label',
    ]);
    const handle = await preloadMermaid13(mermaidSource('bundled', cwd));
    const cliLike = lintDocumentSync(
      'a.mmd',
      text,
      handle,
      {},
      resolveRules({ rules: { 'pie-duplicate-label': 'off' } }),
    );
    expect(cliLike.blocks[0].diagnostics.map((d) => d.ruleId)).toEqual([
      'mermaid/PIE_DUPLICATE_SLICE',
    ]);
  });

  it("reports exactly core's diagnostics, each once", async () => {
    // A self-loop core reports, a suppression that suppresses nothing, and a
    // syntax error: findings from three different rules in one file.
    const text =
      'flowchart TD\n  A --> A\n  %% mermaid-lint-disable-next-line no-orphan-nodes: test\n  B --> C\n  C[open --> D\n';
    const handle = await preloadMermaid13(mermaidSource('bundled', cwd));
    const allOn = Object.fromEntries(
      ALL_RULE_IDS.map((id) => [id, 'error']),
    ) as ResolvedRules;
    const result = lintDocumentSync('a.mmd', text, handle, {}, allOn);
    const core = [
      ...result.blocks.flatMap((b) => b.diagnostics),
      ...result.document,
    ];
    const key = (d: { line: number; column: number; message: string }) =>
      `${d.line}:${d.column}:${d.message}`;
    const messages = await lint(text, 'a.mmd', plugin.configs.all);
    expect(new Set(core.map((d) => d.ruleId)).size).toBeGreaterThan(1);
    expect(messages.map(key).sort()).toEqual(core.map(key).sort());
  });
});

describe('diagnosticsFor', () => {
  it('lints each source code object once', () => {
    const sourceCode = {};
    const first = diagnosticsFor(
      sourceCode,
      'a.mmd',
      BROKEN,
      'diagram',
      undefined,
    );
    expect(first.map((d) => d.ruleId)).toContain('mermaid');
    expect(
      diagnosticsFor(sourceCode, 'a.mmd', BROKEN, 'diagram', undefined),
    ).toBe(first);
  });

  it('reads Markdown fences, and only the kinds it is given', () => {
    const md = `# Doc\n\n\`\`\`mermaid\n${BROKEN}\`\`\`\n`;
    expect(
      diagnosticsFor({}, 'a.md', md, 'markdown', undefined)
        .filter((d) => d.ruleId === 'mermaid')
        .map((d) => d.line),
    ).toEqual([5]);
    expect(diagnosticsFor({}, 'a.md', md, 'markdown', ['tilde'])).toEqual([]);
  });
});

describe('the plugin object', () => {
  // ESLint keys its cache on `meta`, so a stale version would keep old
  // results after an upgrade. The package takes the plain lockstep version,
  // and after `preload()` the version carries the loaded mermaid's as build
  // metadata, so a mermaid upgrade invalidates `eslint --cache` too.
  const pkg = JSON.parse(
    readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
  ) as { name: string; version: string };

  it('names the package and its own version, with the mermaid it loaded', () => {
    const mermaid = getHandle()?.version;
    expect(mermaid).toMatch(/^13\./);
    expect(plugin.meta).toEqual({
      name: pkg.name,
      version: `${pkg.version}+mermaid.${mermaid}`,
    });
    expect(plugin.meta.version).toMatch(
      /^\d+\.\d+\.\d+-beta\.\d+\+mermaid\.13\./,
    );
  });

  it("puts the loaded mermaid in the config ESLint's cache hashes", async () => {
    const eslint = new ESLint({
      cwd,
      overrideConfigFile: true,
      overrideConfig: plugin.configs.recommended,
    });
    const config = await eslint.calculateConfigForFile(join(cwd, 'a.mmd'));
    // `eslint --cache` hashes this serialization, plugins as `name@version`.
    expect(JSON.stringify(config)).toContain(
      `"mermaid-lint:${pkg.name}@${pkg.version}+mermaid.${getHandle()?.version}"`,
    );
  });

  it('has one rule per core rule plus syntax', () => {
    expect(Object.keys(plugin.rules).sort()).toEqual(
      ['syntax', ...ALL_RULE_IDS].sort(),
    );
  });

  it('documents each core rule at its mermaidlint.com page', () => {
    expect(plugin.rules['no-self-loop'].meta).toMatchObject({
      type: 'suggestion',
      schema: [],
      docs: { url: 'https://mermaidlint.com/rules/no-self-loop/' },
    });
    expect(plugin.rules.syntax.meta).toMatchObject({
      type: 'problem',
      schema: [],
    });
  });

  it("sets recommended to core's default severities on mermaid 13 and all to error", () => {
    const rules = (configs: Linter.Config[]) =>
      Object.assign({}, ...configs.map((c) => c.rules ?? {}));
    expect(rules(plugin.configs.recommended)).toEqual({
      'mermaid-lint/syntax': 'error',
      ...Object.fromEntries(
        ALL_RULE_IDS.map((id) => [
          `mermaid-lint/${id}`,
          defaultSeverityOn(id, 13),
        ]),
      ),
    });
    for (const id of [
      'frontmatter-must-be-first',
      'venn-no-sets',
      'venn-duplicate-set',
      'venn-duplicate-union',
      'wardley-undefined-component',
      'eventmodeling-undefined-frame',
      'requirement-undefined-reference',
      'railroad-duplicate-rule',
    ]) {
      expect(rules(plugin.configs.recommended)[`mermaid-lint/${id}`], id).toBe(
        'off',
      );
    }
    expect(rules(plugin.configs.all)).toEqual(
      Object.fromEntries(
        ['syntax', ...ALL_RULE_IDS].map((id) => [
          `mermaid-lint/${id}`,
          'error',
        ]),
      ),
    );
  });
});

describe('preload', () => {
  it('can be called twice', async () => {
    await expect(plugin.preload()).resolves.toBeUndefined();
    await expect(plugin.preload()).resolves.toBeUndefined();
  });

  describe('by default', () => {
    it('loads the mermaid 13 core bundles, in a project with no mermaid', async () => {
      const dir = await realpath(
        await mkdtemp(join(tmpdir(), 'mermaid-lint-')),
      );
      const spy = vi.spyOn(process, 'cwd').mockReturnValue(dir);
      try {
        await expect(plugin.preload()).resolves.toBeUndefined();
        await expect(plugin.preload({ cwd: dir })).resolves.toBeUndefined();
      } finally {
        spy.mockRestore();
      }
      const bundled = await preloadMermaid13(mermaidSource('bundled', dir));
      expect(getHandle()?.version).toBe(bundled.version);
      // And lints with it there.
      const eslint = new ESLint({
        cwd: dir,
        overrideConfigFile: true,
        overrideConfig: plugin.configs.recommended,
      });
      const [result] = await eslint.lintText(BROKEN, {
        filePath: join(dir, 'a.mmd'),
      });
      expect(result.messages.map((m) => m.ruleId)).toEqual([
        'mermaid-lint/syntax',
      ]);
    });

    it('ignores a mermaid 12 the project installs', async () => {
      const dir = await makeMermaid12Project();
      await expect(plugin.preload({ cwd: dir })).resolves.toBeUndefined();
      expect(getHandle()?.version).toMatch(/^13\./);
    });

    it('is what mermaid: "bundled" asks for', async () => {
      const dir = await makeMermaid12Project();
      await expect(
        plugin.preload({ mermaid: 'bundled', cwd: dir }),
      ).resolves.toBeUndefined();
      expect(getHandle()?.version).toMatch(/^13\./);
    });
  });

  describe('with mermaid: "project"', () => {
    it("loads the project's mermaid 13", async () => {
      await expect(
        plugin.preload({ mermaid: 'project', cwd }),
      ).resolves.toBeUndefined();
      expect(getHandle()?.version).toMatch(/^13\./);
    });

    it('resolves mermaid from the working directory by default', async () => {
      const spy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
      try {
        await expect(
          plugin.preload({ mermaid: 'project' }),
        ).resolves.toBeUndefined();
      } finally {
        spy.mockRestore();
      }
    });

    it('rejects a project on mermaid 12', async () => {
      const dir = await makeMermaid12Project();
      await expect(
        plugin.preload({ mermaid: 'project', cwd: dir }),
      ).rejects.toThrow(
        'project mermaid 12.4.1 is not supported: mermaid-lint 0.83.0 is the last release that lints with mermaid 12',
      );
    });

    it('rejects a mermaid 13 prerelease', async () => {
      const dir = await makeMermaidProject({ version: '13.0.0-beta.6' });
      await expect(
        plugin.preload({ mermaid: 'project', cwd: dir }),
      ).rejects.toThrow('13.0.0-beta.6 is a prerelease and is not supported');
    });

    it('rejects a directory with no mermaid, naming it', async () => {
      const dir = await realpath(
        await mkdtemp(join(tmpdir(), 'mermaid-lint-')),
      );
      const err = await plugin
        .preload({ mermaid: 'project', cwd: dir })
        .catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain('mermaid 13');
      expect((err as Error).message).toContain(dir);
    });

    it('retries a failed load once the project has mermaid 13', async () => {
      const dir = await makeMermaid13Project();
      const link = join(dir, 'node_modules', 'mermaid');
      await rename(link, `${link}-later`);
      await expect(
        plugin.preload({ mermaid: 'project', cwd: dir }),
      ).rejects.toThrow('mermaid 13');
      await rename(`${link}-later`, link);
      await expect(
        plugin.preload({ mermaid: 'project', cwd: dir }),
      ).resolves.toBeUndefined();
    });

    it('rejects when loading mermaid throws something other than an Error', async () => {
      const dir = await makeStubMermaid13Project("throw 'boom';\n");
      const err = await plugin
        .preload({ mermaid: 'project', cwd: dir })
        .catch((e: Error) => e);
      expect((err as Error).message).toContain('mermaid 13');
      expect((err as Error).message).toContain(': boom');
    });
  });

  it('switches to whichever mermaid the last successful call loaded', async () => {
    await plugin.preload({ mermaid: 'project', cwd });
    const project = getHandle();
    await plugin.preload();
    const bundled = getHandle();
    expect(bundled).not.toBe(project);
    // A failed call leaves the last good one in place.
    const dir = await makeMermaid12Project();
    await expect(
      plugin.preload({ mermaid: 'project', cwd: dir }),
    ).rejects.toThrow();
    expect(getHandle()).toBe(bundled);
  });

  it.each([
    ['a misspelling', 'projct'],
    ['another type', 13],
    ['null', null],
  ])(
    'rejects %s as the mermaid option, as the other adapters do',
    async (_, value) => {
      await expect(plugin.preload({ mermaid: value as never })).rejects.toThrow(
        `@mermaid-lint/eslint-plugin: mermaid must be "bundled" or "project", got: ${JSON.stringify(value)}`,
      );
    },
  );
});
