import chalk from 'chalk';

/** The part of a stream the progress lines need; `process.stderr` fits. */
export interface ProgressStream {
  isTTY?: boolean;
  write(text: string): unknown;
}

/**
 * Per-file progress (`scanning <file>`, `checking <file>`) is for someone
 * watching a run, so it is written only to a terminal: in a CI log or a pipe
 * it is one line per file that says nothing the summary does not. `--quiet`
 * turns it off on a terminal too. Returns the function that writes one line.
 */
export function createProgress(
  stream: ProgressStream,
  quiet: boolean,
): (line: string) => void {
  if (quiet || !stream.isTTY) return () => {};
  return (line) => {
    stream.write(chalk.dim(`${line}\n`));
  };
}
