import { loadCore } from './core.js';
import { isDiagramFile } from './diagnostics.js';

/**
 * One replacement in the document text: characters `[start, end)` become
 * `newText`. Offsets index the text as given (a `\r\n` counts as two), which
 * is what VS Code's `TextDocument.positionAt` takes.
 */
export interface FormatEdit {
  start: number;
  end: number;
  newText: string;
}

export interface FormatEditOptions {
  /** Fence markers to recognize — the project config's `fences`. */
  fences?: ('backtick' | 'tilde')[];
  /** One indentation level — the project config's `fmt.indent`. */
  indent?: number | 'tab';
  /**
   * Only return edits for diagrams that touch these 0-indexed lines
   * (inclusive), for range formatting. Omit to format the whole document.
   */
  range?: { startLine: number; endLine: number };
}

/**
 * The edits `mermaid-lint fmt` would make to `text`, one per changed diagram
 * and trimmed to the lines that actually change, so the cursor and folding in
 * untouched lines stay put. Every edit comes from core's `formatText`, run on
 * one diagram at a time: a `.mmd` file is one diagram, and in Markdown each
 * Mermaid fence (opener to closer) is formatted on its own, which is what lets
 * range formatting pick out the diagrams it was asked about. Text outside
 * Mermaid blocks never gets an edit.
 */
export async function computeFormatEdits(
  path: string,
  text: string,
  opts: FormatEditOptions = {},
): Promise<FormatEdit[]> {
  const { extractMermaidBlocks, formatText } = await loadCore();
  const fmtOpts = { fences: opts.fences, indent: opts.indent };
  // formatText keeps a block's own line endings, so split on \n alone and let
  // any \r ride along at the end of its line.
  const lines = text.split('\n');

  const segments: { start: number; end: number }[] = [];
  if (isDiagramFile(path)) {
    segments.push({ start: 0, end: lines.length });
  } else {
    for (const block of extractMermaidBlocks(path, text, {
      fences: opts.fences,
    })) {
      // Unclosed fences are left for --fix, and an empty or blank body has
      // nothing to lay out (and no line count to recover from `body`).
      if (block.body === '__UNCLOSED_FENCE__' || block.body.trim() === '') {
        continue;
      }
      const start = block.line - 1; // the opening fence
      const end = start + block.body.split('\n').length + 2; // through the closer
      segments.push({ start, end });
    }
  }

  // Offset of the start of each line, plus one past the end of the text.
  const lineStart: number[] = [0];
  for (const line of lines) {
    lineStart.push(lineStart[lineStart.length - 1] + line.length + 1);
  }

  const edits: FormatEdit[] = [];
  for (const { start, end } of segments) {
    if (
      opts.range &&
      (end - 1 < opts.range.startLine || start > opts.range.endLine)
    ) {
      continue;
    }
    const before = lines.slice(start, end);
    const segment = before.join('\n');
    const formatted = formatText(segment, { ...fmtOpts, path });
    if (formatted === segment) continue;
    const changed = trimLines(before, formatted.split('\n'));
    if (changed) edits.push(toOffsets(text, lineStart, lines, start, changed));
  }
  return edits;
}

interface LineChange {
  /** First changed line, relative to the segment. */
  from: number;
  /** One past the last replaced line, relative to the segment. */
  to: number;
  newLines: string[];
}

/** Narrow a replacement of `before` by `after` to the lines that differ. */
function trimLines(before: string[], after: string[]): LineChange | null {
  let head = 0;
  while (
    head < before.length &&
    head < after.length &&
    before[head] === after[head]
  ) {
    head++;
  }
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  if (head === before.length && head === after.length) return null;
  return {
    from: head,
    to: before.length - tail,
    newLines: after.slice(head, after.length - tail),
  };
}

/** Turn a whole-line change at `offset` into a character-offset edit. */
function toOffsets(
  text: string,
  lineStart: number[],
  lines: string[],
  offset: number,
  { from, to, newLines }: LineChange,
): FormatEdit {
  const first = offset + from;
  const last = offset + to; // exclusive
  if (last < lines.length) {
    // Replace whole lines, each with its newline.
    return {
      start: lineStart[first],
      end: lineStart[last],
      newText: newLines.map((l) => `${l}\n`).join(''),
    };
  }
  // Through the end of the text, whose last line has no newline of its own.
  if (first < lines.length) {
    return {
      // Deleting the last lines outright also takes the newline before them.
      start:
        newLines.length === 0 && first > 0
          ? lineStart[first] - 1
          : lineStart[first],
      end: text.length,
      newText: newLines.join('\n'),
    };
  }
  return {
    start: text.length,
    end: text.length,
    newText: `\n${newLines.join('\n')}`,
  };
}

/** Apply edits (as {@link computeFormatEdits} returns them) to `text`. */
export function applyFormatEdits(text: string, edits: FormatEdit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.newText + out.slice(e.end);
  }
  return out;
}
