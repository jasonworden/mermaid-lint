import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getEngineVersions } from '../src/engine-versions.js';

const corePkg = JSON.parse(
  readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
) as { version: string; dependencies: Record<string, string> };

describe('getEngineVersions', () => {
  it("reports core's own version", () => {
    expect(getEngineVersions().core).toBe(corePkg.version);
  });

  // Both are pinned to an exact version, so the installed copy must match the
  // pin — anything else means the lookup found some other package.json.
  it('reports the installed mermaid version', () => {
    expect(getEngineVersions().mermaid).toBe(corePkg.dependencies.mermaid);
  });

  it('reports the installed merman version', () => {
    expect(getEngineVersions().merman).toBe(
      corePkg.dependencies['@mermanjs/web-analysis'],
    );
  });

  it('returns the same object on repeated calls', () => {
    expect(getEngineVersions()).toBe(getEngineVersions());
  });
});
