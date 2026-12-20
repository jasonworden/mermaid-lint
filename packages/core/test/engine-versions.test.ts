import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getEngineVersions } from '../src/engine-versions.js';
import { MermaidSourceError } from '../src/mermaid-source.js';
import { makeMermaidProject } from './helpers/mermaid-project.js';

const corePkg = JSON.parse(
  readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
) as { version: string; dependencies: Record<string, string> };

describe('getEngineVersions', () => {
  it("reports core's own version", () => {
    expect(getEngineVersions().core).toBe(corePkg.version);
  });

  // mermaid is pinned to an exact version, so the installed copy must match
  // the pin — anything else means the lookup found some other package.json.
  it('reports the installed mermaid version', () => {
    expect(getEngineVersions().mermaid).toBe(corePkg.dependencies.mermaid);
  });

  it('reports core and mermaid, and nothing else', () => {
    expect(Object.keys(getEngineVersions()).sort()).toEqual([
      'core',
      'mermaid',
    ]);
  });

  it('returns the same object on repeated calls', () => {
    expect(getEngineVersions()).toBe(getEngineVersions());
  });

  it("reports a project source's mermaid version, keyed per source", async () => {
    const baseDir = await makeMermaidProject({ version: '13.9.0' });
    const src = { from: 'project', baseDir } as const;
    expect(getEngineVersions(src).mermaid).toBe('13.9.0');
    expect(getEngineVersions(src)).toBe(getEngineVersions(src));
    expect(getEngineVersions().mermaid).toBe('13.0.0');
    expect(getEngineVersions({ from: 'bundled' })).toBe(getEngineVersions());
  });

  it('propagates a MermaidSourceError for an unusable project mermaid', async () => {
    const baseDir = await makeMermaidProject({ version: '11.0.0' });
    expect(() => getEngineVersions({ from: 'project', baseDir })).toThrow(
      MermaidSourceError,
    );
  });
});
