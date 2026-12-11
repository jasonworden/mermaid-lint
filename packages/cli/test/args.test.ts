// Characterization tests for CLI argument parsing. The snapshot pins what the
// parser does today — every flag in both `--x v` and `--x=v` forms, unknown
// flags, missing values, repeats, stdin, doctor's and fmt's rejections, and the order
// errors win in — so a change to how arguments are parsed cannot quietly
// change a message, an exit code, or a parsed value.
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/args.js';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');

type Command = 'lint' | 'doctor' | 'fmt';

/** Argument lists the CLI accepts; checked in-process, value by value. */
const VALID: Record<Command, string[][]> = {
  lint: [
    [],
    ['a.md', 'b.md'],
    ['-'],
    ['-', 'a.md'],
    ['--quiet'],
    ['--all'],
    ['--help'],
    ['-h'],
    ['--no-gitignore'],
    ['--no-semantic'],
    ['--strict'],
    ['--fix'],
    ['--changed'],
    ['--cache'],
    ['--format', 'json'],
    ['--format=sarif'],
    ['--format', 'text', '--format=json'],
    ['--since', 'origin/main'],
    ['--since=HEAD~1'],
    ['--since=a=b'],
    ['--since', 'a', '--since', 'b'],
    ['--cache-location', '.cache'],
    ['--cache-location=.c2'],
    ['--cache-location', '-'],
    ['--include', 'docs/**'],
    ['--include=docs/**'],
    ['--include', 'a', '--include=b', '--include', 'c'],
    ['--include', '-'],
    ['--include', '--fix'],
    ['--exclude', 'x/**'],
    ['--exclude=y/**', '--exclude', 'z'],
    ['--ext', 'crv'],
    ['--ext=crv,foo'],
    ['--ext', 'a', '--ext=b,c'],
    ['--ext=a,,b'],
    ['-q'],
    ['-abc'],
    ['-hx'],
    ['-1'],
    ['a.md', '--all', 'b.md', '-', '--quiet'],
    ['--help', '--bogus'],
    ['--help', '--format', 'bad'],
    ['--watch'],
    ['--watch', '--strict', '--quiet', 'a.md'],
    ['--watch', '--changed'],
    ['--watch', '--format', 'text'],
  ],
  doctor: [
    [],
    ['a.md'],
    ['--all'],
    ['--help'],
    ['-h'],
    ['--no-semantic'],
    ['--no-gitignore'],
    ['--format', 'mermaid'],
    ['--format=badge'],
    ['--format', 'markdown'],
    ['--include', 'a', '--include=b'],
    ['--include', '--fix'],
    ['--include', '-'],
    ['--exclude=x'],
    ['--ext', 'crv,foo'],
    ['--help', '--fix'],
  ],
  fmt: [
    [],
    ['a.md', 'b.mmd'],
    ['-'],
    ['--check'],
    ['--diff'],
    ['--check', '--diff'],
    ['--indent', '2'],
    ['--indent=tab'],
    ['--indent', '8', '--indent', '1'],
    ['--check', '--all', '--no-gitignore'],
    ['--quiet', '--check'],
    ['--changed'],
    ['--since', 'origin/main'],
    ['--include', 'docs/**', '--exclude=x/**', '--ext', 'crv'],
    ['--help', '--fix'],
  ],
};

/** Argument lists that end in a usage error; run through the built CLI. */
const INVALID: Record<Command, string[][]> = {
  lint: [
    ['--bogus'],
    ['--bogus=1'],
    ['--bogus', 'value'],
    ['--check'],
    ['--diff'],
    ['--indent', '2'],
    ['--quiet=1'],
    ['--all=yes'],
    ['--help=1'],
    ['--fix=x'],
    ['--cache=x'],
    ['--no-foo'],
    ['--'],
    ['a.md', '--', 'b.md'],
    ['--format'],
    ['--format', ''],
    ['--format='],
    ['--format', 'bad'],
    ['--format=bad'],
    ['--format', 'mermaid'],
    ['--format=badge'],
    ['--format', 'markdown'],
    ['--format', '--quiet'],
    ['--format', '-'],
    ['--since'],
    ['--since', ''],
    ['--since='],
    ['--since', '--quiet'],
    ['--since=-x'],
    ['--since', '-'],
    ['--cache-location'],
    ['--cache-location', ''],
    ['--cache-location='],
    ['--include'],
    ['--include', ''],
    ['--include='],
    ['--exclude'],
    ['--exclude', ''],
    ['--exclude='],
    ['--ext'],
    ['--ext', ''],
    ['--ext='],
    ['--changed', '--since', 'main'],
    ['--since=main', '--changed'],
    ['--changed', '--bogus', '--since', 'main'],
    ['--bogus', '--help'],
    ['--format', 'bad', '--bogus'],
    ['--bogus', '--format', 'bad'],
    ['--include', 'a', '--bogus', '--include'],
    ['--watch=1'],
    ['--watch', '--format', 'json'],
    ['--format=sarif', '--watch'],
    ['--watch', '--fix'],
    ['--watch', '-'],
    ['--watch', '--cache'],
  ],
  fmt: [
    ['--fix'],
    ['--strict'],
    ['--quiet=1'],
    ['--no-semantic'],
    ['--format', 'json'],
    ['--cache'],
    ['--cache-location', 'x'],
    ['--check=1'],
    ['--diff=1'],
    ['--indent'],
    ['--indent', ''],
    ['--indent='],
    ['--indent', '0'],
    ['--indent', '9'],
    ['--indent', '2.5'],
    ['--indent', 'tabs'],
    ['--indent', '--check'],
    ['--bogus'],
    ['--changed', '--since', 'main'],
    ['--watch'],
  ],
  doctor: [
    ['--check'],
    ['--diff'],
    ['--indent', '2'],
    ['--fix'],
    ['--strict'],
    ['--quiet'],
    ['-'],
    ['--changed'],
    ['--since', 'main'],
    ['--since=main'],
    ['--since'],
    ['--cache'],
    ['--cache-location', 'x'],
    ['--cache-location=x'],
    ['--fix=1'],
    ['--quiet=1'],
    ['--bogus'],
    ['--bogus=1'],
    ['--all=1'],
    ['--'],
    ['--format'],
    ['--format', ''],
    ['--format='],
    ['--format', 'bad'],
    ['--format=bad'],
    ['--format', 'sarif'],
    ['--format=sarif'],
    ['--format', '--fix'],
    ['--include'],
    ['--include='],
    ['--exclude'],
    ['--ext'],
    ['--ext='],
    ['--bogus', '--fix'],
    ['--fix', '--bogus'],
    ['--format', 'bad', '--fix'],
    ['--fix', '--format', 'bad'],
    ['a.md', '-'],
    ['--all', '--strict', '--quiet'],
    ['--fix', '--help'],
    ['--watch'],
  ],
};

function runCli(command: Command, args: string[], cwd: string) {
  const argv = command === 'lint' ? args : [command, ...args];
  return spawnSync(process.execPath, [BIN, ...argv], {
    cwd,
    encoding: 'utf8',
  });
}

describe('parseArgs characterization', () => {
  for (const command of ['lint', 'doctor', 'fmt'] as const) {
    describe(`${command}: parsed values`, () => {
      for (const argv of VALID[command]) {
        it(JSON.stringify(argv), () => {
          // `--help` wins over a later error, so those cases carry both.
          expect(parseArgs(argv, command)).toMatchSnapshot();
        });
      }
    });

    describe(`${command}: usage errors`, () => {
      // An empty directory: nothing here can be mistaken for a lint target,
      // and every case below must fail before discovery runs.
      const cwd = mkdtempSync(join(tmpdir(), 'mermaid-lint-args-'));
      for (const argv of INVALID[command]) {
        it(JSON.stringify(argv), () => {
          const r = runCli(command, argv, cwd);
          const [firstLine] = r.stderr.split('\n');
          // The help text that follows the message is the command's usage,
          // which the parser does not produce; pin only the message line.
          expect({ status: r.status, stderr: firstLine }).toMatchSnapshot();
          if (firstLine.startsWith('Usage:')) return;
          expect(parseArgs(argv, command).error).toBe(firstLine);
        });
      }
    });
  }
});
