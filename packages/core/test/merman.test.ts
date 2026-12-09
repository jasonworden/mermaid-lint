import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isMermanUnsupported, validateWithMerman } from '../src/merman.js';

describe('validateWithMerman', () => {
  it('accepts a valid flowchart', async () => {
    const r = await validateWithMerman('flowchart LR\n  A --> B');
    expect(r.valid).toBe(true);
    expect(r.code_name).toBe('MERMAN_OK');
    expect(r.error).toBeUndefined();
  });

  it('rejects an invalid flowchart', async () => {
    const r = await validateWithMerman('flowchart LR\n  A -->|broken label B');
    expect(r.valid).toBe(false);
    expect(r.code_name).toBe('MERMAN_PARSE_ERROR');
    expect(r.error).toBeTruthy();
  });

  it('signals unsupported for empty input', async () => {
    const r = await validateWithMerman('');
    expect(r.valid).toBe(false);
    expect(isMermanUnsupported(r)).toBe(true);
  });

  it('re-uses cached init on second call', async () => {
    const r1 = await validateWithMerman('flowchart LR\n  A --> B');
    const r2 = await validateWithMerman('flowchart LR\n  C --> D');
    expect(r1.valid).toBe(true);
    expect(r2.valid).toBe(true);
  });
});

// merman.ts loads wasm-bindgen glue that is not in the package's `exports` map,
// found beside the exported `.wasm`. That is a layout assumption, so these fail
// with a pointed message when a version bump breaks it — rather than every
// validation test failing at once with a module-not-found error.
describe('merman glue layout', () => {
  const require = createRequire(import.meta.url);

  it('ships the glue beside the exported wasm', () => {
    const wasmPath = require.resolve('@mermanjs/web-analysis/wasm');
    const gluePath = join(dirname(wasmPath), 'merman_wasm.js');
    expect(
      existsSync(gluePath),
      `merman moved its wasm-bindgen glue; update loadGlue() in src/merman.ts (looked for ${gluePath})`,
    ).toBe(true);
  });

  it('is pinned to an exact version', () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(
      manifest.dependencies['@mermanjs/web-analysis'],
      'the glue path is not a public API, so a range would let an untested layout in',
    ).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
