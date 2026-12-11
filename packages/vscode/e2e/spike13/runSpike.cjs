// SPIKE (#229, #184): launches a real VS Code with two extensions loaded,
// mermaid-lint-vscode and a test-only client for a mermaid 13 language server,
// and prints what each reports on the same documents.
//
// Usage (from packages/vscode, after `pnpm -r build`):
//   node e2e/spike13/runSpike.cjs            # upstream's server as shipped
//   node e2e/spike13/runSpike.cjs rules      # upstream's server + our rules
//   node e2e/spike13/runSpike.cjs none       # mermaid-lint-vscode alone
const path = require('node:path');
const os = require('node:os');
const { runTests } = require('@vscode/test-electron');

const vscodePackage = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(vscodePackage, '..', '..');
const mode = process.argv[2] || 'upstream';
const ENTRIES = {
  upstream: path.join(
    repoRoot,
    'node_modules/@mermaid-js/language-server/dist/cli.js',
  ),
  rules: path.join(repoRoot, 'scripts/lib/mermaid13-rules-server.mjs'),
};

async function main() {
  if (mode !== 'none' && !ENTRIES[mode]) {
    console.error(`unknown mode: ${mode}`);
    process.exit(2);
  }
  try {
    await runTests({
      version: process.env.VSCODE_TEST_VERSION || 'stable',
      extensionDevelopmentPath:
        mode === 'none'
          ? [vscodePackage]
          : [vscodePackage, path.join(__dirname, 'client')],
      extensionTestsPath: path.join(__dirname, 'suite.cjs'),
      extensionTestsEnv: {
        SPIKE_MODE: mode,
        SPIKE_NODE: process.execPath,
        SPIKE_SERVER_ENTRY: ENTRIES[mode] ?? '',
      },
      // See e2e/runTest.cjs for why the user-data-dir is pinned to a short path.
      launchArgs: [
        '--disable-extensions',
        `--user-data-dir=${path.join(os.tmpdir(), 'mlvsc-ud13')}`,
      ],
    });
  } catch (e) {
    console.error('SPIKE_E2E_FAILED:', e?.message ?? e);
    process.exit(1);
  }
}
main();
