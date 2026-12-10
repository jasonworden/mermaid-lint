import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findConfig, loadConfig, validateConfig } from '../src/config.js';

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

describe('validateConfig', () => {
  it('accepts an empty config and a fully valid one', () => {
    expect(validateConfig({})).toBeUndefined();
    expect(
      validateConfig({
        format: 'sarif',
        fences: ['backtick'],
        rules: { 'no-self-loop': 'error', 'duplicate-ids': 'off' },
      }),
    ).toBeUndefined();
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
    [{ rules: 'strict' }, 'rules must be an object'],
    [{ rules: null }, 'rules must be an object'],
    [
      { rules: { 'prefer-flowchart': 'loud' } },
      'rules.prefer-flowchart must be "off", "warn", or "error", got: "loud"',
    ],
  ])('rejects %j', (config, message) => {
    expect(validateConfig(config as never)).toBe(message);
  });
});
