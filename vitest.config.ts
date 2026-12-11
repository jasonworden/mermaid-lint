import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { SpawnBalancedSequencer } from './vitest.sequencer.js';

export default defineConfig({
  resolve: {
    alias: {
      '@mermaid-lint/core': fileURLToPath(
        new URL('./packages/core/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    exclude: ['packages/jest/**'],
    // CI runs the suite as two `--shard`s; see vitest.sequencer.ts.
    sequence: { sequencer: SpawnBalancedSequencer },
  },
});
