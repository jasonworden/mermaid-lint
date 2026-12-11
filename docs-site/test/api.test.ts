import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

function findHtmlMentioning(dir: string, needle: string): string[] {
  const hits: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) hits.push(...findHtmlMentioning(full, needle));
    else if (
      entry.name.endsWith('.html') &&
      readFileSync(full, 'utf8').includes(needle)
    )
      hits.push(full);
  }
  return hits;
}

// Needs `pnpm docs-site:build`; skipped on a checkout that has not built the site.
describe('core API reference', () => {
  it.skipIf(!existsSync(dist))(
    'publishes core functions under /api/ and nothing reserved at the root',
    () => {
      expect(existsSync(join(dist, 'api'))).toBe(true);
      expect(
        findHtmlMentioning(join(dist, 'api'), 'checkSemantics'),
      ).not.toEqual([]);
      expect(existsSync(join(dist, 'functions'))).toBe(false);
      expect(existsSync(join(dist, '_worker.js'))).toBe(false);
    },
  );
});
