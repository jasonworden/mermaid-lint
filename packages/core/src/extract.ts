import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  isDiagramFile,
  makeFenceCloseRe,
  makeFenceOpenRe,
  scanFencedBlock,
} from './fences.js';
import { type Directive, parseFileDirectives } from './suppress.js';
import { detectDiagramType } from './type-detect.js';

/**
 * A single Mermaid diagram extracted from a source document, with the location
 * of its opening fence and the raw diagram body.
 *
 * @public
 */
export interface Block {
  /** Source file path the block came from. */
  path: string;
  /** 1-indexed line of the opening fence (or line 1 for whole-file `.mmd`). */
  line: number;
  /** 1-indexed column of the opening fence. */
  col: number;
  /**
   * Raw diagram source. For indented fences, body lines retain the source
   * indentation prefix. The sentinel `'__UNCLOSED_FENCE__'` marks a fence with
   * no closing marker.
   */
  body: string;
  /**
   * Set only on a whole-file `.mmd` block whose file ends in line breaks: those
   * line breaks (as `\n`), which `body` leaves out. mermaid is handed the file
   * as written, and to some grammars the final line break is syntax: a bare
   * `ishikawa` header is an error without one, and so is a diagram that ends
   * in a `%%` comment mermaid does not strip. {@link validateBlock} therefore
   * parses `body + trailingNewlines`; everything else reads `body` alone. A
   * Markdown fence never sets it: mermaid's own `run()` trims a diagram's text
   * before parsing, so a fence body is judged without a final line break.
   */
  trailingNewlines?: string;
  /**
   * Set only on the block for a fence that is *not* a `mermaid` fence and was
   * left open: how many `mermaid` fences it swallowed. That is every one below
   * a fence that never closes, and any one inside a closed fence that is too
   * short to quote it (same char, no longer than the `mermaid` fence), where
   * the diagram's own closer ended the block. Such a block has the
   * `'__UNCLOSED_FENCE__'` body and sits at the fence that was left open. A
   * fence that properly quotes `mermaid` fences yields no block at all.
   */
  hiddenFences?: number;
  /**
   * Detected diagram type (e.g. `'flowchart'`, `'sequenceDiagram'`,
   * `'unknown'`). The value `'---'` is a meaningful sentinel rather than a
   * diagram type — see {@link detectDiagramType}.
   */
  type: string;
  /**
   * Document-level suppression directives (`<!-- mermaid-lint-disable-file -->`)
   * found anywhere in the source document. Attached at extraction so every
   * integration that uses this extractor gets file scope without threading the
   * document text separately. Hand-built blocks (remark, textlint) populate
   * this themselves; omitting it just means file scope does not apply.
   */
  fileDirectives?: readonly Directive[];
}

/**
 * Map a 1-indexed diagram-body line to its 1-indexed line in the source file.
 *
 * For a fenced block the body starts one line after the opener, so the opener
 * line is itself the offset. For a whole-file `.mmd` block the body starts at
 * line 1, so the offset is `block.line - 1` (0 when `block.line` is 1, which
 * is why `.mmd` body and file lines coincide).
 *
 * The single owner of this mapping: diagnostic positions, the line numbers
 * rules cite in messages, and markdownlint's autofix line keys all route here.
 *
 * @public
 */
export function bodyLineToFileLine(block: Block, bodyLine: number): number {
  const bodyOffset = isDiagramFile(block.path) ? block.line - 1 : block.line;
  return bodyOffset + bodyLine;
}

/**
 * Options controlling how {@link extractMermaidBlocks} scans a document.
 *
 * @public
 */
export interface ExtractOptions {
  /**
   * Which code-fence markers to recognize. Defaults to both `'backtick'`
   * (```` ```mermaid ````) and `'tilde'` (`~~~mermaid`), matching CommonMark.
   * Restrict to e.g. `['backtick']` to ignore tilde fences.
   */
  fences?: readonly FenceMarker[];
}

/**
 * Extract every Mermaid diagram from a Markdown document, or treat the whole
 * file as one diagram when `path` ends in `.mmd` or `.mermaid`
 * (`isDiagramFile`). CRLF line endings are
 * normalized before scanning.
 *
 * @param path - Source path; a `.mmd` or `.mermaid` extension switches to
 *   whole-file mode.
 * @param text - File contents to scan.
 * @param options - Fence markers to recognize (see {@link ExtractOptions}).
 * @returns One {@link Block} per Mermaid block found, in document order.
 * @public
 */
export function extractMermaidBlocks(
  path: string,
  text: string,
  options: ExtractOptions = {},
): Block[] {
  const normalized = text.replace(/\r\n/g, '\n');

  if (isDiagramFile(path)) {
    const body = normalized.replace(/\n+$/, '');
    const trailingNewlines = normalized.slice(body.length);
    return [
      {
        path,
        line: 1,
        col: 1,
        body,
        ...(trailingNewlines ? { trailingNewlines } : {}),
        type: detectDiagramType(body),
        fileDirectives: [],
      },
    ];
  }

  const fileDirectives = parseFileDirectives(normalized);

  const openRe = makeFenceOpenRe(options.fences ?? ALL_FENCE_MARKERS);
  if (!openRe) return [];

  const lines = normalized.split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = openRe.exec(lines[i]);
    if (!m) {
      // Not a mermaid opener: step over a fence of any other kind whole, so a
      // mermaid fence quoted inside it is not taken for a diagram.
      const fence = scanFencedBlock(lines, i);
      if (!fence) {
        i++;
        continue;
      }
      // A fence can quote a mermaid fence only by being longer or using the
      // other char. A mermaid opener at least as long, in the same char, means
      // the closer was forgotten: the diagram's own closing fence ends this
      // block instead, and the diagram has silently become code. So has every
      // mermaid fence below a fence that never closes at all. Report the
      // fence, since nothing else will.
      const inside = lines.slice(
        i + 1,
        fence.closed ? fence.end - 1 : lines.length,
      );
      const hidden = inside.filter((line) => {
        const run = openRe.exec(line)?.[2];
        if (run === undefined) return false;
        return (
          !fence.closed ||
          (run[0] === fence.marker[0] && run.length >= fence.marker.length)
        );
      }).length;
      if (hidden > 0) {
        blocks.push({
          path,
          line: i + 1,
          col: lines[i].length - lines[i].trimStart().length + 1,
          body: '__UNCLOSED_FENCE__',
          type: 'unknown',
          hiddenFences: hidden,
          fileDirectives,
        });
      }
      i = fence.end;
      continue;
    }
    const indent = m[1];
    const marker = m[2];
    const openerLine = i + 1;
    const col = indent.length + 1;
    const closeRe = makeFenceCloseRe(indent, marker);
    const bodyLines: string[] = [];
    i++;
    let closed = false;
    while (i < lines.length) {
      if (closeRe.test(lines[i])) {
        closed = true;
        break;
      }
      bodyLines.push(lines[i]);
      i++;
    }
    const body = closed ? bodyLines.join('\n') : '__UNCLOSED_FENCE__';
    blocks.push({
      path,
      line: openerLine,
      col,
      body,
      type: detectDiagramType(body),
      fileDirectives,
    });
    i++;
  }
  return blocks;
}
