import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateWithMermaidJS } from '../src/validate.js';

// The parity fixtures record mermaid 12's verdicts: `valid/` parses there and
// `invalid/` does not. mermaid 13, the default, agrees on all but the
// `invalid/` fixtures listed in `mermaid-13.json`, which it accepts. The list
// is pinned both ways, so a mermaid 13 bump that changes a verdict fails here,
// and `scripts/mermaid-drift.mjs` reads the same list for its weekly check.
const FIXTURES_DIR = join(
  fileURLToPath(import.meta.url),
  '..',
  'fixtures',
  'parity',
);

async function verdicts(subdir: string): Promise<[string, boolean][]> {
  const dir = join(FIXTURES_DIR, subdir);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mmd')).sort();
  return Promise.all(
    files.map(async (file): Promise<[string, boolean]> => {
      const body = (await readFile(join(dir, file), 'utf8')).trim();
      return [file, (await validateWithMermaidJS(body)).ok];
    }),
  );
}

describe('parity fixtures on mermaid 13, the default', () => {
  it('accepts every valid fixture', async () => {
    const rejected = (await verdicts('valid'))
      .filter(([, ok]) => !ok)
      .map(([file]) => file);
    expect(rejected).toEqual([]);
  });

  it('rejects every invalid fixture but the listed ones', async () => {
    const { acceptsInvalid } = JSON.parse(
      await readFile(join(FIXTURES_DIR, 'mermaid-13.json'), 'utf8'),
    ) as { acceptsInvalid: string[] };
    const accepted = (await verdicts('invalid'))
      .filter(([, ok]) => ok)
      .map(([file]) => file);
    expect(accepted).toEqual(acceptsInvalid);
  });
});
