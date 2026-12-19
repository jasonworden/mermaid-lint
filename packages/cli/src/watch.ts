import { type FSWatcher, readFileSync, watch } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
  FenceMarker,
  MermaidSource,
  ResolvedRules,
} from '@mermaid-lint/core';
import chalk from 'chalk';
import type { CachedFile } from './cache.js';
import { lintContent } from './lint-file.js';
import {
  createFindingCounts,
  printFindings,
  printUnreadable,
} from './text-report.js';

export interface WatchOptions {
  files: string[];
  rules: ResolvedRules;
  fences: readonly FenceMarker[];
  mermaid: MermaidSource;
  strict: boolean;
  quiet: boolean;
  /**
   * How long a file must stay quiet before it is re-linted. One save can
   * raise several events (an editor's write, then its rename into place).
   */
  debounceMs?: number;
}

/** One watched file's latest result. */
type FileState =
  | { kind: 'linted'; result: CachedFile }
  | { kind: 'unreadable'; error: unknown }
  /** Gone from disk, as during an editor's atomic save: watched still. */
  | { kind: 'missing' };

/** Clear the screen and its scrollback, and home the cursor. */
const CLEAR = '\x1b[2J\x1b[3J\x1b[H';

/**
 * `mermaid-lint --watch`: lint `files` once, then re-lint each one when it
 * changes, and print the whole set's findings again with that file's
 * replaced. Only the changed file is linted; the rest are replayed from their
 * last result. On a terminal the screen is cleared before each report, so it
 * always shows the current state rather than a scroll of past ones.
 *
 * The set of files is fixed at start: a file created later is not picked up,
 * and the config is read once. Resolves with 0 on SIGINT or SIGTERM.
 */
export async function runWatch(opts: WatchOptions): Promise<number> {
  const { files, rules, fences, mermaid, strict, quiet } = opts;
  const debounceMs = opts.debounceMs ?? 100;
  const showWarnings = !quiet || strict;
  const states = new Map<string, FileState>();

  const lintFile = async (file: string): Promise<FileState> => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { kind: 'missing' };
      }
      return { kind: 'unreadable', error };
    }
    return {
      kind: 'linted',
      result: await lintContent(file, text, rules, fences, mermaid),
    };
  };

  const report = (changed?: string) => {
    if (process.stdout.isTTY) process.stdout.write(CLEAR);
    const counts = createFindingCounts();
    let present = 0;
    for (const file of files) {
      const state = states.get(file);
      if (!state || state.kind === 'missing') continue;
      present++;
      if (state.kind === 'unreadable') {
        counts.failures++;
        printUnreadable(file, state.error);
      } else {
        printFindings(file, state.result, showWarnings, counts);
      }
    }
    const { blocks, failures, warnings } = counts;
    const strictFailure = strict && warnings > 0;
    const parts = [
      failures > 0
        ? chalk.red(`${failures} failure${failures !== 1 ? 's' : ''}`)
        : strictFailure
          ? ''
          : chalk.green('all valid'),
      showWarnings && warnings > 0
        ? chalk.yellow(`${warnings} warning${warnings !== 1 ? 's' : ''}`)
        : '',
    ].filter(Boolean);
    const time = new Date().toLocaleTimeString();
    const cause =
      changed === undefined
        ? ''
        : states.get(changed)?.kind === 'missing'
          ? ` after ${changed} was removed`
          : ` after a change to ${changed}`;
    process.stderr.write(
      `[${time}] checked ${blocks} diagram${blocks !== 1 ? 's' : ''} in ${present} file${present !== 1 ? 's' : ''}${cause} — ${parts.join(', ')}\n`,
    );
    process.stderr.write(
      chalk.dim(
        `watching ${files.length} file${files.length !== 1 ? 's' : ''} for changes (Ctrl+C to exit)\n`,
      ),
    );
  };

  // A file is watched through its directory, not by itself: an editor that
  // saves by writing a temporary file and renaming it over the original
  // replaces the file a per-file watcher was holding, and it hears nothing
  // after that. The directory sees every such save under the file's name.
  const byPath = new Map(files.map((file) => [resolve(file), file]));
  const timers = new Map<string, NodeJS.Timeout>();
  // One lint at a time, in the order changes settle, so reports never
  // interleave and each one reflects every change before it. The first full
  // lint heads the queue: a save made while it runs is re-linted after it.
  let queue = Promise.resolve();
  const relint = (file: string) => {
    queue = queue
      .then(async () => {
        states.set(file, await lintFile(file));
        report(file);
      })
      // A failed lint is reported and the watch goes on; left rejected, the
      // queue would skip every change after it.
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        process.stderr.write(`error: cannot lint ${file}: ${msg}\n`);
      });
  };

  const watchers: FSWatcher[] = [];
  for (const dir of new Set([...byPath.keys()].map((p) => dirname(p)))) {
    try {
      const watcher = watch(dir, (_event, name) => {
        if (!name) return;
        const file = byPath.get(resolve(dir, name.toString()));
        if (file === undefined) return;
        clearTimeout(timers.get(file));
        timers.set(
          file,
          setTimeout(() => {
            timers.delete(file);
            relint(file);
          }, debounceMs),
        );
      });
      // A watched directory that is removed or becomes unreadable ends its
      // watcher, not the run: the rest are still watched.
      watcher.on('error', () => watcher.close());
      watchers.push(watcher);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`warning: cannot watch ${dir}: ${msg}\n`);
    }
  }

  let resolveExit: (code: number) => void = () => {};
  const exited = new Promise<number>((done) => {
    resolveExit = done;
  });
  const stop = () => {
    for (const watcher of watchers) watcher.close();
    for (const timer of timers.values()) clearTimeout(timer);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    resolveExit(0);
  };

  // The watchers are open before the first lint reads anything and before
  // the "watching" line is printed: inotify does not replay events from
  // before a watch exists, so a save made during the first lint, or in
  // answer to that line, would otherwise go unheard. The signal handlers go
  // in before that line too, for the same reason: it offers Ctrl+C, and a
  // SIGINT that arrived before they existed would kill the process by the
  // signal instead of exiting 0.
  queue = queue.then(async () => {
    for (const file of files) states.set(file, await lintFile(file));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    report();
  });
  try {
    await queue;
  } catch (err: unknown) {
    // As before the watchers opened first: a failed first lint ends the run.
    stop();
    throw err;
  }

  return exited;
}
