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
      'docs-site:check',
      'docs-site:dev',
      'docs-site:e2e',
      'docs-site:lint:baseline',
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

  it("draws the figures and the playground preview with core's mermaid", () => {
    // astro-mermaid-kit and the playground both import this site's `mermaid`
    // to draw; core validates with its own. A drawing from another version
    // could show what the verdict beside it rejects.
    const core = JSON.parse(
      readFileSync(
        new URL('../../packages/core/package.json', import.meta.url),
        'utf8',
      ),
    );
    expect(pkg.dependencies.mermaid).toBe(core.dependencies.mermaid);
    expect(pkg.dependencies).not.toHaveProperty('mermaid-13');
  });
});
