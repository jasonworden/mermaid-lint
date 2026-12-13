import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../browser.ts', import.meta.url));

// The two engines are the application's to bundle (mermaid) or load (merman's
// WASM), so they stay external here; everything else must be core's own code.
const ENGINES = ['mermaid', '@mermanjs/web-analysis'];

describe('@mermaid-lint/core/browser', () => {
  it('bundles for a browser with nothing from Node', async () => {
    // `platform: 'browser'` makes esbuild fail on any Node builtin, which is
    // what a `node:` import added to a shared module would trip.
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      external: ENGINES,
      metafile: true,
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.filter((f) => f.includes('node_modules'))).toEqual([]);
    for (const nodeOnly of [
      'host-node',
      'mermaid-source',
      'merman.ts',
      'engine-versions',
      'discover',
      'lint-files',
      'src/config.ts',
    ]) {
      expect(inputs.filter((f) => f.includes(nodeOnly))).toEqual([]);
    }
  });
});
