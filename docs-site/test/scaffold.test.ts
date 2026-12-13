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
      expect(v).toMatch(/^(\d+\.\d+\.\d+|workspace:\*|catalog:)$/);
    }
  });
});
