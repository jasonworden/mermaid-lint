// Shared CommonMark code-fence matching for Mermaid blocks. Both the extractor
// (extract.ts) and the auto-fixer (fix.ts) scan for fences line-by-line, so the
// regex construction lives here to keep them in lockstep.

/**
 * A code-fence marker style recognized for Mermaid blocks: `'backtick'` for
 * ```` ``` ```` fences or `'tilde'` for `~~~` fences.
 *
 * @public
 */
export type FenceMarker = 'backtick' | 'tilde';

/**
 * Every supported fence marker — the default set, matching CommonMark.
 *
 * @public
 */
export const ALL_FENCE_MARKERS: readonly FenceMarker[] = ['backtick', 'tilde'];

const FENCE_CHAR: Record<FenceMarker, string> = {
  backtick: '`',
  tilde: '~',
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Type guard: `true` when `value` is a recognized fence-marker name
 * (`'backtick'` or `'tilde'`).
 *
 * @public
 */
export function isFenceMarker(value: unknown): value is FenceMarker {
  return value === 'backtick' || value === 'tilde';
}

/** The fence-run alternation of {@link makeFenceOpenRe}. */
function fenceRunAlternation(fences: readonly FenceMarker[]): string[] {
  return fences.map((f) => `${escapeRe(FENCE_CHAR[f])}{3,}`);
}

/**
 * Build the opening-fence regex for a `mermaid` block. A CommonMark fence is a
 * run of at least three backticks or tildes; the run's char and length matter
 * because the closing fence must use the same char and be at least as long.
 *
 * Capture groups: 1 = leading indent, 2 = the full fence run (e.g. `` ```` ``),
 * 3 = the optional info string after `mermaid`.
 *
 * Returns `null` when no markers are enabled (so callers skip fenced scanning
 * entirely rather than matching an empty alternation).
 *
 * @internal
 */
export function makeFenceOpenRe(fences: readonly FenceMarker[]): RegExp | null {
  const alts = fenceRunAlternation(fences);
  if (alts.length === 0) return null;
  return new RegExp(
    `^([ \\t]*)(${alts.join('|')})mermaid([ \\t][^\\n]*)?\\s*$`,
  );
}

/**
 * Build the closing-fence regex for an opener: same indent, same fence char,
 * and a run at least as long as the opener's run (CommonMark close rule). This
 * is what lets a 4-backtick fence wrap a body that itself contains ```` ``` ````.
 *
 * @internal
 */
export function makeFenceCloseRe(indent: string, marker: string): RegExp {
  const char = escapeRe(marker[0]);
  return new RegExp(`^${escapeRe(indent)}${char}{${marker.length},}\\s*$`);
}

// An opening fence of any language. A backtick fence's info string cannot
// contain a backtick (CommonMark), which is what keeps a one-line
// ```` ```code``` ```` span from being read as an opener.
const ANY_FENCE_OPEN_RE = /^[ \t]*(?:(`{3,})[^`\n]*|(~{3,})[^\n]*)$/;

/**
 * A fenced code block of any language, as {@link scanFencedBlock} found it.
 *
 * @internal
 */
export interface FencedBlock {
  /** Index of the line after the block: past its closer, or `lines.length`. */
  end: number;
  /** False when the fence never closes and so runs to the end of the document. */
  closed: boolean;
  /** The opening run, e.g. ```` ``` ```` or `~~~~`: its char and length. */
  marker: string;
}

/**
 * The fenced code block that `lines[i]` opens, or `null` when that line is
 * not an opening fence. The one definition of "a fence of any kind": the
 * mermaid scanners step over these (see {@link skipFencedBlock}) and the
 * directive scanner in `suppress.ts` ignores comments inside them, so the two
 * never disagree about where a code block starts and ends.
 *
 * Both marker chars always count here, whatever the `fences` option says: the
 * option picks which `mermaid` fences to act on, not what Markdown is. The
 * closer may sit at any indent, so a fence closed at a different indent than
 * it opened (legal CommonMark) hides as little of the document as possible.
 *
 * @internal
 */
export function scanFencedBlock(
  lines: readonly string[],
  i: number,
): FencedBlock | null {
  const m = ANY_FENCE_OPEN_RE.exec(lines[i]);
  if (!m) return null;
  const run = m[1] ?? m[2];
  const closeRe = new RegExp(
    `^[ \\t]*${escapeRe(run[0])}{${run.length},}\\s*$`,
  );
  let j = i + 1;
  while (j < lines.length && !closeRe.test(lines[j])) j++;
  const closed = j < lines.length;
  return { end: closed ? j + 1 : lines.length, closed, marker: run };
}

/**
 * If `lines[i]` opens a fenced code block, return the index of the line after
 * its closing fence (or `lines.length` when it never closes); otherwise return
 * `i`. The mermaid scanners call this on every line that is not a `mermaid`
 * opener they recognize, so a fence that merely *contains* a
 * ```` ```mermaid ```` fence (a four-backtick or `~~~~` block quoting Markdown,
 * say) is stepped over whole and its contents stay content.
 *
 * @internal
 */
export function skipFencedBlock(lines: readonly string[], i: number): number {
  return scanFencedBlock(lines, i)?.end ?? i;
}

/**
 * The extensions of a file that is one whole diagram, not Markdown: `.mmd`,
 * and `.mermaid`, which mermaid's own tools and GitHub also read as one.
 *
 * @public
 */
export const DIAGRAM_FILE_EXTENSIONS: readonly string[] = ['.mmd', '.mermaid'];

/**
 * Whether `path` names a file that is one whole diagram (see
 * {@link DIAGRAM_FILE_EXTENSIONS}). Every entry point that takes a path
 * decides with this, so they read the same file the same way.
 *
 * @public
 */
export function isDiagramFile(path: string): boolean {
  return DIAGRAM_FILE_EXTENSIONS.some((ext) => path.endsWith(ext));
}
