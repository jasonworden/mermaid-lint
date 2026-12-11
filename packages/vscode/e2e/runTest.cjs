const path = require('node:path');
const os = require('node:os');
const { runTests } = require('@vscode/test-electron');

const extensionDevelopmentPath = path.resolve(__dirname, '..');

// Which VS Code build to launch. VSCODE_TEST_VERSION may be any version
// @vscode/test-electron accepts ("stable", "insiders", "1.101.0"), or "min" for
// the oldest release engines.vscode admits — so CI can prove the declared
// floor still loads the extension, not just whatever stable is today.
function resolveVersion() {
  const requested = process.env.VSCODE_TEST_VERSION || 'stable';
  if (requested !== 'min') return requested;
  const { engines } = require(
    path.join(extensionDevelopmentPath, 'package.json'),
  );
  const match = /^\^?(\d+\.\d+\.\d+)$/.exec(engines?.vscode ?? '');
  if (!match) {
    throw new Error(
      `cannot derive a minimum VS Code version from engines.vscode "${engines?.vscode}"`,
    );
  }
  return match[1];
}

async function main() {
  try {
    const version = resolveVersion();
    console.log(`Running e2e against VS Code ${version}`);
    // macOS Unix-domain sockets cap at 103 chars; deep worktree paths blow past
    // it, so point VS Code's user-data-dir at a short temp path.
    const userDataDir = path.join(os.tmpdir(), 'mlvsc-ud');
    await runTests({
      version,
      extensionDevelopmentPath,
      extensionTestsPath: path.resolve(__dirname, 'suite', 'index.cjs'),
      // Open the formatting fixture as the workspace, so its .mermaidlintrc
      // (fmt.indent) is the config the extension resolves for those files.
      launchArgs: [
        path.join(__dirname, 'fixtures', 'fmt'),
        '--disable-extensions',
        `--user-data-dir=${userDataDir}`,
      ],
    });
  } catch (e) {
    console.error('E2E_FAILED:', e?.message ?? e);
    process.exit(1);
  }
}
main();
