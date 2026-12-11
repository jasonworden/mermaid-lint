import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

// Needs `pnpm docs-site:build`; skipped on a checkout that has not built the site.
describe('core API reference', () => {
  it.skipIf(!existsSync(dist))(
    'publishes core functions under /api/ and nothing reserved at the root',
    () => {
      const page = join(
        dist,
        'api',
        'functions',
        'checksemantics',
        'index.html',
      );
      expect(existsSync(page)).toBe(true);
      expect(readFileSync(page, 'utf8')).toContain('checkSemantics');
      const overview = join(dist, 'api', 'index.html');
      expect(existsSync(overview)).toBe(true);
      expect(readFileSync(overview, 'utf8')).toContain('@mermaid-lint/core');
      expect(existsSync(join(dist, 'functions'))).toBe(false);
      expect(existsSync(join(dist, '_worker.js'))).toBe(false);
    },
  );
});
