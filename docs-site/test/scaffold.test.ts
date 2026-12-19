import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

describe('docs-site package', () => {
  it('is a private package with only docs-site:* scripts', () => {
    expect(pkg.private).toBe(true);
    expect(pkg.name).toBe('mermaid-lint-docs-site');
    expect(Object.keys(pkg.scripts).sort()).toEqual([
      'docs-site:build',
      'docs-site:dev',
      'docs-site:e2e',
      'docs-site:preview',
    ]);
  });

  it('pins every dependency exactly', () => {
    for (const v of Object.values({
      ...pkg.dependencies,
      ...pkg.devDependencies,
    })) {
      // An alias (`npm:mermaid@13.0.0`) is pinned when its version is exact.
      expect(v).toMatch(
        /^((npm:[\w@/.-]+@)?\d+\.\d+\.\d+|workspace:\*|catalog:)$/,
      );
    }
  });

  it("draws the playground preview with core's mermaid", () => {
    // The playground imports `mermaid-13` to draw; core validates with its
    // own `mermaid`. A preview from another version could draw what the
    // verdict beside it rejects.
    const core = JSON.parse(
      readFileSync(
        new URL('../../packages/core/package.json', import.meta.url),
        'utf8',
      ),
    );
    expect(pkg.dependencies['mermaid-13']).toBe(
      `npm:mermaid@${core.dependencies.mermaid}`,
    );
  });
});
