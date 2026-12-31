// Global setup for vitest and jest: one temp folder per test run.
//
// The tests make hundreds of folders under os.tmpdir() in a run. This points
// os.tmpdir() at a folder of the run's own, in the test workers and in every
// CLI and server they start, since they all inherit the environment, and
// deletes that folder when the runner exits. So a test can call
// `mkdtempSync(join(tmpdir(), ...))` and leave the folder there.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-run-'));
  // os.tmpdir() reads TMPDIR on macOS and Linux, and TEMP, then TMP, on Windows.
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = dir;

  process.once('exit', () => {
    try {
      // Windows can hold a file for a moment after the process using it ends.
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch (error) {
      // What is left over is no reason to fail tests that passed.
      console.warn(`Could not delete ${dir}: ${error.message}`);
    }
  });
}
