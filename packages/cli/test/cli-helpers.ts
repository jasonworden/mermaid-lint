import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

/** The built CLI. Tests run `dist`, so build before running them. */
export const BIN = resolve(import.meta.dirname, '../dist/cli.js');

/** Run the CLI in `cwd`, with `env` added to the process environment. */
export function run(args: string[], cwd: string, env?: Record<string, string>) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
  });
}

/** Run the CLI in `cwd` with `stdinContent` piped to its stdin. */
export function runWithStdin(
  args: string[],
  cwd: string,
  stdinContent: string,
) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    input: stdinContent,
  });
}
