import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateWithMermaidJS } from '../src/validate.js';

// The parity fixtures record the bundled mermaid's verdicts: `valid/` parses
// and `invalid/` does not. A mermaid bump that changes a verdict fails here,
// and `scripts/mermaid-drift.mjs` holds the latest release to the same two
// lists in its weekly check.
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

describe('parity fixtures on the bundled mermaid', () => {
  it('accepts every valid fixture', async () => {
    const rejected = (await verdicts('valid'))
      .filter(([, ok]) => !ok)
      .map(([file]) => file);
    expect(rejected).toEqual([]);
  });

  it('rejects every invalid fixture', async () => {
    const accepted = (await verdicts('invalid'))
      .filter(([, ok]) => ok)
      .map(([file]) => file);
    expect(accepted).toEqual([]);
  });
});
