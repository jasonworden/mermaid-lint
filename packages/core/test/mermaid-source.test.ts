import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED,
  MermaidSourceError,
  installedMermaid,
  isMermaidSetting,
  loadMermaid,
  mermaidSource,
  mermaidVersion,
  preloadMermaid,
} from '../src/mermaid-source.js';
import {
  makeMermaidProject,
  makeRealMermaidProject,
  makeUnsupportedMermaidProject,
} from './helpers/mermaid-project.js';

const project = (baseDir: string) => ({ from: 'project', baseDir }) as const;

describe('mermaidSource', () => {
  it('treats undefined and bundled as bundled', () => {
    expect(mermaidSource(undefined, '.')).toEqual({ from: 'bundled' });
    expect(mermaidSource('bundled', '.')).toEqual({ from: 'bundled' });
  });

  it('resolves a project baseDir to absolute', () => {
    const s = mermaidSource('project', 'x');
    expect(s.from).toBe('project');
    expect(isAbsolute((s as { baseDir: string }).baseDir)).toBe(true);
  });
});

describe('isMermaidSetting', () => {
  it('accepts exactly the two settings', () => {
    expect(isMermaidSetting('bundled')).toBe(true);
    expect(isMermaidSetting('project')).toBe(true);
    for (const v of ['local', '', undefined, null, true, 1, ['project']]) {
      expect(isMermaidSetting(v)).toBe(false);
    }
  });
});

describe('loadMermaid', () => {
  it('loads the bundled mermaid, a 13 that needs no DOM', async () => {
    const loaded = await loadMermaid(BUNDLED);
    expect(loaded.version).toBe('13.0.0');
    expect(loaded.major).toBe(13);
    expect(loaded.matchesBundled).toBe(true);
    await expect(
      loaded.mermaid.parse('flowchart TD\n  A --> B\n', {}),
    ).resolves.toMatchObject({ diagramType: 'flowchart-v2' });
  });

  it('loads a project mermaid 13 other than the bundled one', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0', accept: 'OK' });
    const loaded = await loadMermaid(project(dir));
    expect(loaded.version).toBe('13.9.0');
    expect(loaded.major).toBe(13);
    expect(loaded.matchesBundled).toBe(false);
    expect(loaded.bundledVersion).toBe('13.0.0');
    expect(loaded.testedVersion).toBe('13.0.0');
    await expect(loaded.mermaid.parse('OK', {})).resolves.toBeDefined();
  });

  // mermaid-lint 0.83.0 was the last release with the mermaid 12 pipeline.
  // The refusal reads the version from package.json and never imports the
  // package, so a project is told what to do before anything else fails.
  it('refuses a project on mermaid 12, naming the last release that took it', async () => {
    const dir = await makeUnsupportedMermaidProject();
    await writeFile(
      join(dir, 'node_modules', 'mermaid', 'index.mjs'),
      "throw new Error('imported');\n",
    );
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.message).toBe(
      "project mermaid 12.4.1 is not supported: mermaid-lint 0.83.0 is the last release that lints with mermaid 12. Upgrade the project's mermaid to 13, or pin mermaid-lint to 0.83.0",
    );
    expect(() => mermaidVersion(project(dir))).toThrow(err.message);
    await expect(preloadMermaid(project(dir))).rejects.toThrow(err.message);
    expect(installedMermaid(dir)).toEqual({
      version: '12.4.1',
      supported: false,
    });
  });

  it('refuses a mermaid 12 prerelease the same way', async () => {
    const dir = await makeMermaidProject({ version: '12.5.0-rc.1' });
    await expect(loadMermaid(project(dir))).rejects.toThrow(
      /^project mermaid 12\.5\.0-rc\.1 is not supported: mermaid-lint 0\.83\.0 is the last release that lints with mermaid 12\./,
    );
  });

  it('rejects another major', async () => {
    const dir = await makeMermaidProject({ version: '11.4.0' });
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.name).toBe('MermaidSourceError');
    expect(err.message).toBe(
      'project mermaid 11.4.0 is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)',
    );
  });

  it('rejects a mermaid 13 prerelease', async () => {
    const dir = await makeMermaidProject({ version: '13.0.0-beta.6' });
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.message).toBe(
      'project mermaid 13.0.0-beta.6 is a prerelease and is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)',
    );
  });

  it('rejects a later major, prerelease or not', async () => {
    for (const version of ['14.0.0', '14.0.0-beta.0']) {
      const dir = await makeMermaidProject({ version });
      await expect(loadMermaid(project(dir))).rejects.toThrow(
        `project mermaid ${version} is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0)`,
      );
    }
  });

  it('loads a project mermaid 13 as its own instance', async () => {
    const dir = await makeRealMermaidProject();
    const loaded = await loadMermaid(project(dir));
    expect(loaded.major).toBe(13);
    expect(loaded.version).toMatch(/^13\./);
    // The helper links the copy core bundles, so the versions match.
    expect(loaded.matchesBundled).toBe(true);
    await expect(
      loaded.mermaid.parse('flowchart TD\n  A --> B\n', {}),
    ).resolves.toMatchObject({ diagramType: 'flowchart-v2' });
  });

  it('rejects a 13.x that does not export createMermaid', async () => {
    const dir = await makeMermaidProject({ version: '13.0.0' });
    await writeFile(
      join(dir, 'node_modules', 'mermaid', 'index.mjs'),
      'export default { async parse() { return {}; } };\n',
    );
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.message).toMatch(/does not export createMermaid/);
  });

  it('rejects a 13.x whose instance has no parse', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0', noParse: true });
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.message).toMatch(/does not export createMermaid/);
  });

  it('explains a project with no mermaid', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(err.message).toMatch(
      new RegExp(
        `^mermaid is set to "project", but no mermaid package resolves from ${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
      ),
    );
    expect(err.message).not.toContain('Plug');
  });

  it('ignores a mermaid found only through NODE_PATH', async () => {
    const saved = process.env.NODE_PATH;
    const initPaths = () =>
      (Module as unknown as { _initPaths(): void })._initPaths();
    const global = await makeMermaidProject({ version: '13.9.0' });
    const empty = await realpath(
      await mkdtemp(join(tmpdir(), 'mermaid-lint-')),
    );
    process.env.NODE_PATH = join(global, 'node_modules');
    initPaths();
    try {
      const err = await loadMermaid(project(empty)).catch((e) => e);
      expect(err).toBeInstanceOf(MermaidSourceError);
      expect(err.message).toMatch(/no mermaid package resolves/);
    } finally {
      if (saved === undefined) Reflect.deleteProperty(process.env, 'NODE_PATH');
      else process.env.NODE_PATH = saved;
      initPaths();
    }
  });

  it('adds a Plug and Play hint when a .pnp.cjs is present', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    await writeFile(join(dir, '.pnp.cjs'), '');
    const err = await loadMermaid(project(dir)).catch((e) => e);
    expect(err).toBeInstanceOf(MermaidSourceError);
    expect(
      err.message.endsWith(
        " Under Yarn Plug'n'Play, run mermaid-lint through yarn (for example `yarn mermaid-lint`).",
      ),
    ).toBe(true);
  });

  it('caches per resolved entry', async () => {
    const a = await makeMermaidProject({ version: '13.9.0' });
    const b = await makeMermaidProject({ version: '13.9.0' });
    const a1 = await loadMermaid(project(a));
    const a2 = await loadMermaid(project(a));
    const b1 = await loadMermaid(project(b));
    expect(a2.mermaid).toBe(a1.mermaid);
    expect(b1.mermaid).not.toBe(a1.mermaid);
  });
});

describe('mermaidVersion', () => {
  it('reads the version without loading', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0' });
    expect(mermaidVersion(project(dir))).toBe('13.9.0');
    expect(mermaidVersion(BUNDLED)).toBe('13.0.0');
  });

  it('refuses a mermaid 13 prerelease for the synchronous validator too', async () => {
    const dir = await makeMermaidProject({ version: '13.0.0-beta.6' });
    await expect(preloadMermaid(project(dir))).rejects.toThrow(
      /^project mermaid 13\.0\.0-beta\.6 is a prerelease and is not supported;/,
    );
  });

  it('accepts 13.0.0 and a later 13.x', async () => {
    for (const version of ['13.0.0', '13.2.1']) {
      const dir = await makeMermaidProject({ version });
      expect(mermaidVersion(project(dir))).toBe(version);
    }
  });

  it('throws on a mermaid 13 prerelease', async () => {
    const dir = await makeMermaidProject({ version: '13.0.0-rc.1' });
    expect(() => mermaidVersion(project(dir))).toThrow(
      /^project mermaid 13\.0\.0-rc\.1 is a prerelease and is not supported;/,
    );
  });

  it('throws on an unsupported major', async () => {
    const dir = await makeMermaidProject({ version: '11.4.0' });
    expect(() => mermaidVersion(project(dir))).toThrow(MermaidSourceError);
  });

  it('throws a MermaidSourceError when the version cannot be read', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0' });
    // A package that resolves as `mermaid` but whose package.json is not
    // mermaid's: no version can be read from it.
    await writeFile(
      join(dir, 'node_modules', 'mermaid', 'package.json'),
      JSON.stringify({
        name: 'not-mermaid',
        type: 'module',
        exports: { '.': { default: './index.mjs' } },
      }),
    );
    expect(() => mermaidVersion(project(dir))).toThrow(MermaidSourceError);
    expect(() => mermaidVersion(project(dir))).toThrow(
      /^cannot read the version of the project mermaid at .*index\.mjs: cannot find the package\.json of mermaid$/,
    );
    await expect(loadMermaid(project(dir))).rejects.toBeInstanceOf(
      MermaidSourceError,
    );
  });
});

describe('installedMermaid', () => {
  it('reads a supported version without importing it', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0' });
    // An entry that throws when evaluated: reading the version never runs it.
    await writeFile(
      join(dir, 'node_modules', 'mermaid', 'index.mjs'),
      "throw new Error('imported');\n",
    );
    expect(installedMermaid(dir)).toEqual({
      version: '13.9.0',
      supported: true,
    });
  });

  it('accepts 13.0.0 and a later 13.x', async () => {
    for (const version of ['13.0.0', '13.2.1']) {
      const dir = await makeMermaidProject({ version });
      expect(installedMermaid(dir)).toEqual({ version, supported: true });
    }
  });

  it('marks another major and a mermaid 13 prerelease unsupported', async () => {
    for (const version of ['11.4.0', '12.4.1', '13.0.0-beta.6', '14.0.0']) {
      const dir = await makeMermaidProject({ version });
      expect(installedMermaid(dir)).toEqual({ version, supported: false });
    }
  });

  it('finds one installed above the directory', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0' });
    const sub = join(dir, 'docs');
    await mkdir(sub);
    expect(installedMermaid(sub)?.version).toBe('13.9.0');
  });

  it('is undefined when no mermaid is installed', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
    expect(installedMermaid(dir)).toBeUndefined();
  });

  it('is undefined when the version cannot be read', async () => {
    const dir = await makeMermaidProject({ version: '13.9.0' });
    await writeFile(
      join(dir, 'node_modules', 'mermaid', 'package.json'),
      JSON.stringify({
        name: 'not-mermaid',
        type: 'module',
        exports: { '.': { default: './index.mjs' } },
      }),
    );
    expect(installedMermaid(dir)).toBeUndefined();
  });
});
