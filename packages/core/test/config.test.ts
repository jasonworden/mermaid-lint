import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  JavaScriptConfigError,
  findConfig,
  loadConfig,
  validateConfig,
} from '../src/config.js';

describe('loadConfig', () => {
  it('returns empty object when no config file present', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    const config = await loadConfig(tmp);
    expect(config).toEqual({});
  });

  it('reads .mermaidlintrc.json', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ strict: true, format: 'json' }),
    );
    const config = await loadConfig(tmp);
    expect(config.strict).toBe(true);
    expect(config.format).toBe('json');
  });

  it('reads mermaid-lint.config.js (ESM default export)', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    writeFileSync(
      join(tmp, 'mermaid-lint.config.js'),
      'export default { semantic: false, ignore: ["dist"] };\n',
    );
    const config = await loadConfig(tmp);
    expect(config.semantic).toBe(false);
    expect(config.ignore).toEqual(['dist']);
  });

  it('reads package.json mermaidLint field', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    writeFileSync(
      join(tmp, 'package.json'),
      JSON.stringify({
        name: 'test',
        mermaidLint: { files: ['docs/**/*.md'] },
      }),
    );
    const config = await loadConfig(tmp);
    expect(config.files).toEqual(['docs/**/*.md']);
  });

  it('returns empty object for a config file with no recognized keys', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ unknown: 'value' }),
    );
    const config = await loadConfig(tmp);
    expect(config).toMatchObject({});
  });
});

describe('findConfig', () => {
  it('returns undefined when no config file is present', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    expect(await findConfig(tmp)).toBeUndefined();
  });

  it('returns the config with the path of the file it came from', async () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')));
    const file = join(tmp, '.mermaidlintrc.json');
    writeFileSync(file, JSON.stringify({ strict: true }));

    expect(await findConfig(tmp)).toEqual({
      config: { strict: true },
      path: file,
    });
  });

  it('picks up an edit to a JSON config on the next call', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    const file = join(tmp, '.mermaidlintrc.json');
    writeFileSync(file, JSON.stringify({ strict: true }));
    expect((await findConfig(tmp))?.config.strict).toBe(true);

    writeFileSync(file, JSON.stringify({ strict: false }));
    expect((await findConfig(tmp))?.config.strict).toBe(false);
  });
});

describe('findConfig on a file that cannot be loaded', () => {
  it.each([
    ['.mermaidlintrc.json', '{"strict":true,}\n'],
    ['.mermaidlintrc', '{"strict":true,}\n'],
    ['mermaid-lint.config.js', 'export default { strict: true,\n'],
  ])('names %s in the error', async (name, text) => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')));
    const file = join(tmp, name);
    writeFileSync(file, text);

    const error = await findConfig(tmp).catch((e) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error.message.startsWith(`${file}: `)).toBe(true);
    expect(error.cause).toBeInstanceOf(SyntaxError);
  });

  it('names a broken package.json further up, even with no mermaidLint key', async () => {
    const parent = realpathSync(
      mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')),
    );
    const file = join(parent, 'package.json');
    writeFileSync(file, '{"private":true,}\n');
    const child = join(parent, 'pkg');
    mkdirSync(child);

    await expect(findConfig(child)).rejects.toThrow(`${file}: `);
  });

  it('names a declarative file with javascript: false too', async () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')));
    const file = join(tmp, '.mermaidlintrc.json');
    writeFileSync(file, '{"strict":true,}\n');

    await expect(findConfig(tmp, { javascript: false })).rejects.toThrow(
      `${file}: `,
    );
  });
});

describe('findConfig with javascript: false', () => {
  /** A JS config that leaves a marker file behind if it is ever run. */
  function jsConfig(dir: string, name: string): { file: string; ran: string } {
    const ran = join(dir, 'ran.txt');
    const file = join(dir, name);
    const write = `writeFileSync(${JSON.stringify(ran)}, 'ran');`;
    writeFileSync(
      file,
      name.endsWith('.cjs')
        ? `require('node:fs').${write}\nmodule.exports = { strict: true };\n`
        : `import { writeFileSync } from 'node:fs';\n${write}\nexport default { strict: true };\n`,
    );
    return { file, ran };
  }

  it.each([
    'mermaid-lint.config.js',
    'mermaid-lint.config.mjs',
    'mermaid-lint.config.cjs',
    '.mermaidlintrc.js',
    '.mermaidlintrc.mjs',
    '.mermaidlintrc.cjs',
  ])('refuses %s without running it', async (name) => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')));
    const { file, ran } = jsConfig(tmp, name);

    const error = await findConfig(tmp, { javascript: false }).catch((e) => e);

    expect(error).toBeInstanceOf(JavaScriptConfigError);
    expect(error.path).toBe(file);
    expect(error.message).toContain(file);
    expect(existsSync(ran)).toBe(false);
  });

  it('runs the same config when JavaScript is allowed', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
    const { ran } = jsConfig(tmp, 'mermaid-lint.config.js');

    expect((await findConfig(tmp))?.config).toEqual({ strict: true });
    expect(existsSync(ran)).toBe(true);
  });

  it('still loads declarative configs', async () => {
    for (const [name, text] of [
      ['.mermaidlintrc', '{ "strict": true }'],
      ['.mermaidlintrc.json', '{ "strict": true }'],
      ['package.json', '{ "mermaidLint": { "strict": true } }'],
    ]) {
      const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-'));
      writeFileSync(join(tmp, name), text);

      expect(
        (await findConfig(tmp, { javascript: false }))?.config,
        name,
      ).toEqual({ strict: true });
    }
  });

  it('refuses a JavaScript config rather than use one from further up', async () => {
    const parent = realpathSync(
      mkdtempSync(join(tmpdir(), 'mermaid-lint-cfg-')),
    );
    writeFileSync(join(parent, '.mermaidlintrc.json'), '{ "strict": false }');
    const child = join(parent, 'pkg');
    mkdirSync(child);
    const { file } = jsConfig(child, 'mermaid-lint.config.js');

    await expect(
      findConfig(child, { javascript: false }),
    ).rejects.toMatchObject({ path: file });
  });
});

describe('validateConfig', () => {
  it('accepts an empty config and a fully valid one', () => {
    expect(validateConfig({})).toBeUndefined();
    expect(
      validateConfig({
        format: 'sarif',
        fences: ['backtick'],
        rules: { 'no-self-loop': 'error', 'duplicate-ids': 'off' },
        fmt: { indent: 2 },
      }),
    ).toBeUndefined();
    expect(validateConfig({ fmt: { indent: 'tab' } })).toBeUndefined();
    expect(validateConfig({ fmt: {} })).toBeUndefined();
    expect(validateConfig({ mermaid: 'project' })).toBeUndefined();
    expect(validateConfig({ mermaid: 'bundled' })).toBeUndefined();
    // Any well-formed mermaid warning code: the codes are an open set.
    expect(
      validateConfig({
        rules: {
          'mermaid/SANKEY_INVALID_VALUE': 'off',
          'mermaid/A_CODE_NO_LIST_KNOWS': 'error',
        },
      }),
    ).toBeUndefined();
  });

  it.each(['mermaid/foo', 'mermaid/', 'mermaid/X-Y'])(
    'rejects the malformed mermaid warning id %s',
    (id) => {
      expect(validateConfig({ rules: { [id]: 'off' } })).toBe(
        `rules has an unknown rule id "${id}": a mermaid warning code is written mermaid/ and the code in capitals, e.g. "mermaid/SANKEY_INVALID_VALUE"`,
      );
    },
  );

  it("checks a mermaid warning code's severity like any rule's", () => {
    expect(
      validateConfig({ rules: { 'mermaid/STYLE_UNKNOWN_NODE': 'loud' } }),
    ).toBe(
      'rules.mermaid/STYLE_UNKNOWN_NODE must be "off", "warn", or "error", got: "loud"',
    );
  });

  // A config file is untyped: these are what a user can actually write.
  it.each([
    [
      { format: 'xml' },
      'format must be "text", "json", or "sarif", got: "xml"',
    ],
    [
      { fences: ['curly'] },
      'fences must be an array of "backtick" and/or "tilde"',
    ],
    [
      { fences: 'backtick' },
      'fences must be an array of "backtick" and/or "tilde"',
    ],
    [
      { mermaid: 'local' },
      'mermaid must be "bundled" or "project", got: "local"',
    ],
    [{ rules: 'strict' }, 'rules must be an object'],
    [{ fmt: 2 }, 'fmt must be an object'],
    [{ fmt: null }, 'fmt must be an object'],
    [{ fmt: [] }, 'fmt must be an object'],
    ...[0, 9, 2.5, '2', 'tabs', null].map((indent) => [
      { fmt: { indent } },
      `fmt.indent must be a number of spaces from 1 to 8, or "tab", got: ${JSON.stringify(indent)}`,
    ]),
    [{ rules: null }, 'rules must be an object'],
    [
      { rules: { 'prefer-flowchart': 'loud' } },
      'rules.prefer-flowchart must be "off", "warn", or "error", got: "loud"',
    ],
  ])('rejects %j', (config, message) => {
    expect(validateConfig(config as never)).toBe(message);
  });
});
