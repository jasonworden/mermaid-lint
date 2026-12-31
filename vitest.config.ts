import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { SpawnBalancedSequencer } from './vitest.sequencer.js';

export default defineConfig({
  resolve: {
    // Exact matches: a plain '@mermaid-lint/core' key would also rewrite the
    // start of '@mermaid-lint/core/browser'.
    alias: [
      {
        find: /^@mermaid-lint\/core$/,
        replacement: fileURLToPath(
          new URL('./packages/core/index.ts', import.meta.url),
        ),
      },
      {
        find: /^@mermaid-lint\/core\/browser$/,
        replacement: fileURLToPath(
          new URL('./packages/core/browser.ts', import.meta.url),
        ),
      },
    ],
  },
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'docs-site/test/**/*.test.ts',
      'docs-mcp/test/**/*.test.ts',
      'scripts/*.test.mjs',
    ],
    exclude: ['packages/jest/**'],
    // One temp folder per run, deleted at the end; see scripts/test-tmp.mjs.
    globalSetup: ['./scripts/test-tmp.mjs'],
    // Core's tests import its internals directly, without the entry point
    // that registers the platform host (see packages/core/src/host.ts).
    setupFiles: ['./packages/core/src/host-node.ts'],
    // CI runs the suite as `--shard`s; see vitest.sequencer.ts.
    sequence: { sequencer: SpawnBalancedSequencer },
    // Many CLI tests start the CLI several times in a row, and each start
    // loads mermaid.js: about 1.3s on a Windows runner, so a four-process test
    // overran vitest's 5s default there. This still fails a hung test fast.
    testTimeout: 20_000,
  },
});
