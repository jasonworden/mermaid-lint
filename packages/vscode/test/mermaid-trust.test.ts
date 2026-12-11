import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findMermaidOwner,
  isInside,
  jsConfigRefusal,
  resolveWorkspaceMermaid,
} from '../src/mermaid-trust.js';

const BUNDLED = { source: { from: 'bundled' } };

describe('isInside', () => {
  it('holds for the folder itself and anything below it', () => {
    expect(isInside('/repo', '/repo')).toBe(true);
    expect(isInside('/repo', '/repo/.mermaidlintrc')).toBe(true);
    expect(isInside('/repo', '/repo/a/b')).toBe(true);
  });

  it('fails for parents, siblings and look-alike names', () => {
    expect(isInside('/repo', '/')).toBe(false);
    expect(isInside('/repo', '/.mermaidlintrc')).toBe(false);
    expect(isInside('/repo', '/repo2/x')).toBe(false);
    expect(isInside('/repo', '/other/x')).toBe(false);
  });
});

describe('resolveWorkspaceMermaid', () => {
  const base = {
    setting: 'project' as const,
    configPath: '/repo/.mermaidlintrc',
    folder: '/repo',
    trusted: true,
    bundledVersion: '12.4.1',
  };

  it('ignores "project" in an untrusted workspace, with a warning', () => {
    expect(resolveWorkspaceMermaid({ ...base, trusted: false })).toEqual({
      ...BUNDLED,
      warning:
        'mermaid-lint: this workspace isn\'t trusted, so "mermaid": "project" is ignored and the bundled mermaid 12.4.1 is used.',
    });
  });

  it('uses the project mermaid when the config is inside the trusted folder', () => {
    expect(resolveWorkspaceMermaid(base)).toEqual({
      source: { from: 'project', baseDir: '/repo' },
    });
    expect(
      resolveWorkspaceMermaid({
        ...base,
        configPath: '/repo/docs/.mermaidlintrc',
        mermaidOwner: '/repo',
      }),
    ).toEqual({ source: { from: 'project', baseDir: '/repo/docs' } });
  });

  it('ignores "project" from a config in a parent of the folder, with a warning', () => {
    expect(
      resolveWorkspaceMermaid({ ...base, configPath: '/.mermaidlintrc' }),
    ).toEqual({
      ...BUNDLED,
      warning:
        'mermaid-lint: the config /.mermaidlintrc is outside the workspace folder, so its "mermaid": "project" is ignored and the bundled mermaid 12.4.1 is used.',
    });
  });

  it('ignores "project" when the file is in no workspace folder', () => {
    expect(
      resolveWorkspaceMermaid({ ...base, folder: undefined }).source,
    ).toEqual({ from: 'bundled' });
  });

  it('ignores "project" when its mermaid resolves from outside the folder', () => {
    expect(resolveWorkspaceMermaid({ ...base, mermaidOwner: '/' })).toEqual({
      ...BUNDLED,
      warning:
        'mermaid-lint: the mermaid for /repo/.mermaidlintrc resolves from /, outside the workspace folder, so "mermaid": "project" is ignored and the bundled mermaid 12.4.1 is used.',
    });
  });

  it('uses the bundled mermaid when the setting is unset or "bundled"', () => {
    expect(resolveWorkspaceMermaid({ ...base, setting: undefined })).toEqual(
      BUNDLED,
    );
    expect(
      resolveWorkspaceMermaid({
        ...base,
        setting: undefined,
        configPath: undefined,
        trusted: false,
      }),
    ).toEqual(BUNDLED);
    expect(
      resolveWorkspaceMermaid({ ...base, setting: 'bundled', trusted: false }),
    ).toEqual(BUNDLED);
  });
});

describe('jsConfigRefusal', () => {
  it('allows a JavaScript config inside a trusted folder', () => {
    expect(
      jsConfigRefusal('/repo/mermaid-lint.config.js', '/repo', true),
    ).toBeUndefined();
  });

  it('refuses one in an untrusted workspace', () => {
    expect(
      jsConfigRefusal('/repo/mermaid-lint.config.js', '/repo', false),
    ).toBe(
      "mermaid-lint: this workspace isn't trusted, so the JavaScript config /repo/mermaid-lint.config.js was not loaded; defaults are used.",
    );
  });

  it('refuses one outside the folder, even when trusted', () => {
    expect(jsConfigRefusal('/.mermaidlintrc.js', '/repo', true)).toBe(
      'mermaid-lint: the JavaScript config /.mermaidlintrc.js is outside the workspace folder, so it was not loaded; defaults are used.',
    );
    expect(jsConfigRefusal('/repo/.mermaidlintrc.js', undefined, true)).toMatch(
      /outside the workspace folder/,
    );
  });
});

describe('findMermaidOwner', () => {
  it('finds the nearest ancestor with node_modules/mermaid', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    await mkdir(join(root, 'node_modules', 'mermaid'), { recursive: true });
    await import('node:fs/promises').then((fs) =>
      fs.writeFile(join(root, 'node_modules', 'mermaid', 'package.json'), '{}'),
    );
    await mkdir(join(root, 'docs'));
    expect(findMermaidOwner(join(root, 'docs'))).toBe(root);
  });
});
