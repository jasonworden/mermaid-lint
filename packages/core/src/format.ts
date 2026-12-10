import {
  ALL_FENCE_MARKERS,
  type FenceMarker,
  makeFenceCloseRe,
  makeFenceOpenRe,
} from './fences.js';
import { locateFrontmatter } from './header.js';
import { detectDiagramType } from './type-detect.js';

/**
 * The diagram families the formatter knows how to lay out. Every other type
 * passes through byte for byte: indentation is structure in some of them
 * (mindmap, kanban, treeView, timeline), and for the rest nobody has checked
 * what re-indenting does to the render.
 */
type Family = 'flowchart' | 'sequence' | 'state';

const FAMILIES: Record<string, Family> = {
  flowchart: 'flowchart',
  graph: 'flowchart',
  sequenceDiagram: 'sequence',
  stateDiagram: 'state',
  'stateDiagram-v2': 'state',
};

/** Sequence blocks closed by `end`. */
const SEQUENCE_OPEN_RE =
  /^(?:alt|opt|loop|par|par_over|critical|break|rect|box)(?:\s|$)/;
/** Sequence branches that sit at their block's own depth. */
const SEQUENCE_BRANCH_RE = /^(?:else|and|option)(?:\s|$)/;
const END_RE = /^end\s*;?$/;

/**
 * Options for {@link formatBlockBody} and {@link formatText}.
 *
 * @public
 */
export interface FormatOptions {
  /**
   * One level of indentation: a number of spaces, or `'tab'`. Defaults to 4,
   * the width Mermaid's own documentation uses.
   */
  indent?: number | 'tab';
}

function indentUnit(opts?: FormatOptions): string {
  const indent = opts?.indent ?? 4;
  return indent === 'tab' ? '\t' : ' '.repeat(indent);
}

/**
 * Whether a line leaves a multi-line construct open, so that the lines after it
 * belong to that construct rather than being statements of their own.
 *
 * The constructs are text — a quoted label continued on the next line, an
 * `accDescr { … }` block, a `%%{ … }%%` directive, a state `note … end note` —
 * and their leading whitespace can be part of what renders. The formatter leaves
 * them byte for byte. An odd count of `"` errs towards "open": treating a
 * stray quote as an open string only means the formatter declines to touch the
 * lines after it.
 */
type Region = { until: (trimmed: string) => boolean } | null;

function openRegion(trimmed: string, family: Family): Region {
  if (trimmed.startsWith('%%{') && !trimmed.includes('}%%')) {
    return { until: (t) => t.includes('}%%') };
  }
  if (/^accDescr\s*\{/.test(trimmed) && !trimmed.includes('}')) {
    return { until: (t) => t.includes('}') };
  }
  if (
    family === 'state' &&
    /^note\s+(?:left|right)\s+of\s/i.test(trimmed) &&
    !trimmed.includes(':')
  ) {
    return { until: (t) => /^end\s+note\b/i.test(t) };
  }
  if (!trimmed.startsWith('%%') && countQuotes(trimmed) % 2 === 1) {
    return { until: (t) => countQuotes(t) % 2 === 1 };
  }
  return null;
}

function countQuotes(s: string): number {
  let n = 0;
  for (const ch of s) if (ch === '"') n++;
  return n;
}

/** How a structural line moves the depth: before it is printed, and after. */
function depthChange(
  trimmed: string,
  family: Family,
): { close: boolean; open: boolean; branch: boolean } {
  if (trimmed.startsWith('%%'))
    return { close: false, open: false, branch: false };
  switch (family) {
    case 'flowchart':
      return {
        close: END_RE.test(trimmed),
        // `subgraph A; B; end` opens and closes on one line.
        open: /^subgraph(?:\s|$)/.test(trimmed) && !trimmed.includes(';'),
        branch: false,
      };
    case 'sequence':
      return {
        close: END_RE.test(trimmed),
        open: SEQUENCE_OPEN_RE.test(trimmed),
        branch: SEQUENCE_BRANCH_RE.test(trimmed),
      };
    case 'state':
      return {
        close: trimmed.startsWith('}'),
        open: /^state\s.*\{$/.test(trimmed),
        branch: false,
      };
  }
}

/**
 * Lay out one diagram body: re-indent it by block nesting, trim trailing
 * whitespace, collapse runs of blank lines, and drop blank lines at either end.
 *
 * Only leading whitespace, trailing whitespace and blank lines change — never
 * the text of a statement — so the formatted diagram renders as the original
 * does. A leading YAML frontmatter block and multi-line text constructs are
 * kept byte for byte, as is every diagram type other than flowchart, graph,
 * sequenceDiagram and stateDiagram. A body whose blocks do not balance (an
 * `end` or `}` with nothing open, or a block left open) is returned unchanged
 * rather than half-formatted.
 *
 * Unlike {@link fixBlockBody}, this may change the number of lines, so it is
 * not for hosts that map fixes back line by line.
 *
 * @param body - Raw diagram source (no surrounding fences).
 * @param opts - Indentation (see {@link FormatOptions}).
 * @returns The formatted body, or `body` itself when it is not formatted.
 * @public
 */
export function formatBlockBody(body: string, opts?: FormatOptions): string {
  const family = FAMILIES[detectDiagramType(body)];
  if (!family) return body;
  const unit = indentUnit(opts);

  const lines = body.split('\n');
  const frontmatter = locateFrontmatter(lines);
  const out: string[] = frontmatter ? lines.slice(0, frontmatter.end + 1) : [];
  const fmLength = out.length;

  let depth = 0;
  let seenHeader = false;
  let region: Region = null;
  let pendingBlank = false;

  for (let i = frontmatter ? frontmatter.end + 1 : 0; i < lines.length; i++) {
    const line = lines[i];
    if (region) {
      out.push(line);
      if (region.until(line.trim())) region = null;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      pendingBlank = out.length > fmLength;
      continue;
    }
    if (pendingBlank) out.push('');
    pendingBlank = false;

    const isHeader = !seenHeader && !trimmed.startsWith('%%');
    const change = isHeader
      ? { close: false, open: false, branch: false }
      : depthChange(trimmed, family);
    if (change.close) {
      if (depth === 0) return body;
      depth--;
    }
    if (change.branch && depth === 0) return body;
    const level =
      seenHeader && !isHeader ? 1 + depth - (change.branch ? 1 : 0) : 0;

    region = openRegion(trimmed, family);
    // A line that opens a text region keeps its tail: its trailing whitespace
    // may be inside the string it opens.
    const content = region ? line.trimStart() : trimmed;
    out.push(unit.repeat(level) + content);

    if (isHeader) seenHeader = true;
    if (change.open) depth++;
  }
  if (depth !== 0 || region) return body;
  return out.join('\n');
}

/**
 * Format every Mermaid diagram in a document with {@link formatBlockBody},
 * returning the new text. A `.mmd` path formats the whole file as one diagram;
 * anything else is scanned for Mermaid fences as `extractMermaidBlocks` does.
 *
 * Text outside Mermaid blocks is never touched. A fenced block keeps its fence
 * lines and the fence's indentation prefix; one whose lines do not all carry
 * that prefix, an unclosed fence, and a block mixing CRLF and LF are left as
 * they are. A block's line endings are preserved.
 *
 * @param src - Original document contents.
 * @param opts - Path, fence markers and indentation.
 * @returns The formatted text, unchanged if nothing needed formatting.
 * @public
 */
export function formatText(
  src: string,
  opts?: FormatOptions & { path?: string; fences?: readonly FenceMarker[] },
): string {
  if (opts?.path?.endsWith('.mmd')) {
    const eol = lineEnding(src.split('\n'));
    if (eol === null) return src;
    const normalized = eol === '\r\n' ? src.replace(/\r\n/g, '\n') : src;
    // A loop, not /\n+$/: that regex is quadratic on a long run of newlines
    // followed by anything else (js/polynomial-redos).
    let end = normalized.length;
    while (end > 0 && normalized[end - 1] === '\n') end--;
    const trailing = end < normalized.length;
    const body = normalized.slice(0, end);
    const formatted = formatBlockBody(body, opts);
    if (formatted === body) return src;
    return (formatted + (trailing ? '\n' : '')).replace(/\n/g, eol);
  }

  const openRe = makeFenceOpenRe(opts?.fences ?? ALL_FENCE_MARKERS);
  if (!openRe) return src;
  const lines = src.split('\n');
  const result: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = openRe.exec(lines[i]);
    result.push(lines[i]);
    i++;
    if (!m) continue;
    const prefix = m[1];
    const closeRe = makeFenceCloseRe(prefix, m[2]);
    const start = i;
    while (i < lines.length && !closeRe.test(lines[i])) i++;
    const bodyLines = lines.slice(start, i);
    if (i >= lines.length) {
      // Unclosed: leave it for --fix, which knows how to close it.
      result.push(...bodyLines);
      continue;
    }
    result.push(...formatFenced(bodyLines, prefix, opts));
    result.push(lines[i]); // the closing fence
    i++;
  }
  return result.join('\n');
}

/** `'\r\n'` or `'\n'` if every line ending in `lines` agrees, else `null`. */
function lineEnding(lines: string[]): '\r\n' | '\n' | null {
  // The last element follows the last newline (or is the whole text), so it
  // has no line ending of its own.
  const ended = lines.slice(0, -1);
  if (ended.length === 0) return '\n';
  const crlf = ended.filter((l) => l.endsWith('\r')).length;
  if (crlf === 0) return '\n';
  return crlf === ended.length ? '\r\n' : null;
}

function formatFenced(
  bodyLines: string[],
  prefix: string,
  opts?: FormatOptions,
): string[] {
  const crCount = bodyLines.filter((l) => l.endsWith('\r')).length;
  if (crCount !== 0 && crCount !== bodyLines.length) return bodyLines;
  const cr = crCount === 0 ? '' : '\r';
  const stripped: string[] = [];
  for (const raw of bodyLines) {
    const line = cr ? raw.slice(0, -1) : raw;
    if (line.startsWith(prefix)) stripped.push(line.slice(prefix.length));
    else if (line.trim().length === 0) stripped.push('');
    else return bodyLines;
  }
  const body = stripped.join('\n');
  const formatted = formatBlockBody(body, opts);
  if (formatted === body) return bodyLines;
  return formatted
    .split('\n')
    .map((l) => (l.length === 0 ? cr : `${prefix}${l}${cr}`));
}
