import { readFileSync, writeFileSync } from 'node:fs';
import {
  FORMAT_SKIP_REASONS,
  type FormatSkip,
  formatTextWithReport,
} from '@mermaid-lint/core';
import { parseArgs } from './args.js';
import { prepareRun } from './setup.js';

export function printFmtHelp(
  out: NodeJS.WritableStream = process.stdout,
): void {
  out.write(`Usage: mermaid-lint fmt [--check] [--indent <n|tab>] [--quiet] [--all] [--changed | --since <ref>] [--no-gitignore] [--include <glob>] [--exclude <glob>] [--ext <list>] [paths...] [-]

Lay out Mermaid diagrams: indent blocks by nesting, trim trailing whitespace,
and collapse runs of blank lines. Only whitespace changes, so a formatted
diagram renders as the original did. Formats flowchart, graph,
sequenceDiagram, stateDiagram, classDiagram, block-beta, erDiagram, C4 and
requirementDiagram; every other diagram type, frontmatter and multi-line text
are left as they are. A diagram fmt cannot lay out safely (unbalanced blocks,
an open string, a block-beta block or end sharing a line, a fenced block
lacking the fence's indentation or mixing CRLF and LF, an unclosed fence) is
left as it is, with a "note: <file>:<line>: left unformatted: <reason>" on
stderr. Files are found as mermaid-lint finds them, and the config file's
"files", "ignore", "extensions" and "fences" apply.

  paths              Files or glob patterns to format. Overrides default discovery.
  -                  Read from stdin, as a lint run does (a bare diagram, or
                     Markdown), and write the result to stdout. Cannot be
                     combined with paths.
  --check            Write nothing; list the files that would change, and exit
                     1 if there are any.
  --indent <n|tab>   One indentation level: 1 to 8 spaces, or tab. Overrides the
                     config file's "fmt": { "indent": ... } (default: 4).
  --quiet            Do not print a note for each diagram left unformatted.
  --all, --no-gitignore, --include, --exclude, --ext, --changed, --since
                     Choose files as for a lint run; see mermaid-lint --help.

Exit codes (a diagram left unformatted is not a failure):
  0  nothing to do, or every file written (or, with --check, already formatted)
  1  --check found files that would change, or a file could not be read or
     written
  2  usage error, stdin combined with paths, or no files found
`);
}

export async function runFmt(argv: string[]): Promise<number> {
  const args = parseArgs(argv, 'fmt');
  if (args.help) {
    printFmtHelp();
    return 0;
  }
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    printFmtHelp(process.stderr);
    return 2;
  }

  const prepared = await prepareRun(args);
  if (typeof prepared === 'number') return prepared;
  const { files, fences, stdinEntry } = prepared;
  // --indent, then the config file's fmt.indent, then formatText's default.
  const opts = { fences, indent: args.indent ?? prepared.fmtIndent };
  const note = (file: string, skipped: readonly FormatSkip[]) => {
    if (args.quiet) return;
    for (const { line, reason } of skipped) {
      process.stderr.write(
        `note: ${file}:${line}: left unformatted: ${FORMAT_SKIP_REASONS[reason]}\n`,
      );
    }
  };

  if (stdinEntry) {
    if (files.length > 0) {
      // stdout carries one document; formatting paths too would either mix
      // them into it or rewrite files the caller expected left alone.
      process.stderr.write('error: - cannot be combined with paths for fmt\n');
      return 2;
    }
    // A bare diagram is formatted as one, as the lint run reads it.
    const { text: formatted, skipped } = formatTextWithReport(
      stdinEntry.content,
      { ...opts, path: stdinEntry.lintPath },
    );
    note('<stdin>', skipped);
    if (args.check) {
      if (formatted === stdinEntry.content) return 0;
      process.stderr.write('<stdin> would be reformatted\n');
      return 1;
    }
    process.stdout.write(formatted);
    return 0;
  }

  let changed = 0;
  let failed = 0;
  for (const file of files) {
    let content: string;
    try {
      content = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`warning: cannot read ${file}: ${msg}\n`);
      failed++;
      continue;
    }
    const { text: formatted, skipped } = formatTextWithReport(content, {
      ...opts,
      path: file,
    });
    note(file, skipped);
    if (formatted === content) continue;
    changed++;
    if (args.check) {
      process.stdout.write(`${file}\n`);
      continue;
    }
    try {
      writeFileSync(file, formatted, 'utf8');
      process.stderr.write(`formatted: ${file}\n`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`error: cannot write ${file}: ${msg}\n`);
      failed++;
    }
  }

  if (args.check && changed > 0) {
    process.stderr.write(
      `${changed} file${changed === 1 ? '' : 's'} would be reformatted; run mermaid-lint fmt\n`,
    );
    return 1;
  }
  return failed > 0 ? 1 : 0;
}
