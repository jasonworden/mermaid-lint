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
} from '@mermaid-lint/core';
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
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
  await plugin.preload({ cwd });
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
    const handle = await preloadMermaid13(mermaidSource('project', cwd));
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
    const handle = await preloadMermaid13(mermaidSource('project', cwd));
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

  it("reports exactly core's diagnostics, each once", async () => {
    // A self-loop core reports, a suppression that suppresses nothing, and a
    // syntax error: findings from three different rules in one file.
    const text =
      'flowchart TD\n  A --> A\n  %% mermaid-lint-disable-next-line no-orphan-nodes: test\n  B --> C\n  C[open --> D\n';
    const handle = await preloadMermaid13(mermaidSource('project', cwd));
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
  // results after an upgrade. The package is a prerelease (`-beta.N`), and
  // after `preload()` the version carries the project's mermaid as build
  // metadata, so a mermaid upgrade invalidates `eslint --cache` too.
  const pkg = JSON.parse(
    readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
  ) as { name: string; version: string };

  it('names the package and its own version, prerelease suffix and all', () => {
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

  it("puts the project's mermaid in the config ESLint's cache hashes", async () => {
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
    expect(
      rules(plugin.configs.recommended)[
        'mermaid-lint/frontmatter-must-be-first'
      ],
    ).toBe('off');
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
    await expect(plugin.preload({ cwd })).resolves.toBeUndefined();
    await expect(plugin.preload({ cwd })).resolves.toBeUndefined();
  });

  it('resolves mermaid from the working directory by default', async () => {
    const spy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
    try {
      await expect(plugin.preload()).resolves.toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects a project on mermaid 12', async () => {
    const dir = await makeMermaidProject({ version: '12.4.1' });
    await expect(plugin.preload({ cwd: dir })).rejects.toThrow('mermaid 13');
  });

  it('rejects a directory with no mermaid, naming it', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    const err = await plugin.preload({ cwd: dir }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('mermaid 13');
    expect((err as Error).message).toContain(dir);
  });

  it('retries a failed load once the project has mermaid 13', async () => {
    const dir = await makeMermaid13Project();
    const link = join(dir, 'node_modules', 'mermaid');
    await rename(link, `${link}-later`);
    await expect(plugin.preload({ cwd: dir })).rejects.toThrow('mermaid 13');
    await rename(`${link}-later`, link);
    await expect(plugin.preload({ cwd: dir })).resolves.toBeUndefined();
  });

  it('rejects when loading mermaid throws something other than an Error', async () => {
    const dir = await makeStubMermaid13Project("throw 'boom';\n");
    const err = await plugin.preload({ cwd: dir }).catch((e: Error) => e);
    expect((err as Error).message).toContain('mermaid 13');
    expect((err as Error).message).toContain(': boom');
  });
});
