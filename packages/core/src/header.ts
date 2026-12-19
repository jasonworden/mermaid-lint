const MERMAID_COMMENT_RE = /^%%/;

/**
 * Locate a leading YAML frontmatter block and return its 0-indexed line span,
 * both `---` delimiters included. Returns `null` when the body has none.
 *
 * Mermaid only honors frontmatter at the very start of a body (its
 * `frontMatterRegex` is `/^-{3}\s*[\n\r](.*?)[\n\r]-{3}\s*[\n\r]+/s`), so a
 * block only counts when it opens the body and is terminated by another line of
 * exactly three dashes. An unterminated block is not frontmatter to Mermaid
 * either, and is reported as absent here so its `---` stays the header.
 *
 * Delimiters are matched after trimming rather than anchored at column 0 as
 * Mermaid's regex is. Indented fences keep their source indentation (see
 * `Block.body` in `extract.ts`), so a column-strict match would miss
 * frontmatter in a list-nested fence while still finding the keyword on the
 * following line. This assumes the block is uniformly indented; a block
 * whose delimiters disagree on indentation is not frontmatter to Mermaid at
 * all, and is treated as frontmatter here — harmlessly, since Mermaid will
 * not render such a diagram regardless.
 *
 * Two things need the span rather than just the header line: `locateHeader`,
 * which resumes its scan past it, and `fix.ts`, whose whole-body rewrites must
 * leave the user's YAML byte-identical.
 */
export function locateFrontmatter(
  lines: string[],
): { start: number; end: number } | null {
  if (lines[0]?.trim() !== '---') return null;
  const close = lines.findIndex((l, idx) => idx > 0 && l.trim() === '---');
  if (close === -1) return null;
  return { start: 0, end: close };
}

/**
 * Locate the diagram's header — the first non-blank, non-comment,
 * non-frontmatter line — and return both its 1-indexed body line and its
 * trimmed text. Returns `{ line: 1, text: '' }` when there is no header.
 *
 * A leading frontmatter block is skipped; see {@link locateFrontmatter} for
 * exactly which blocks qualify.
 *
 * Two callers need this: `detectDiagramType`, which reads the header's leading
 * keyword, and the semantic rules, which anchor findings to `line` so a
 * suppression comment above the header does not shift a rule's reported
 * location.
 */
export function locateHeader(lines: string[]): { line: number; text: string } {
  const frontmatter = locateFrontmatter(lines);
  let i = frontmatter ? frontmatter.end + 1 : 0;
  for (; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length === 0 || MERMAID_COMMENT_RE.test(trimmed)) continue;
    return { line: i + 1, text: trimmed };
  }
  return { line: 1, text: '' };
}

/**
 * The diagram type mermaid 13 reads in a body whose frontmatter only `%%`
 * comments or blank lines precede (so {@link locateHeader} returns its `---`):
 * the keyword of the first line below its closing `---`, or `unknown` when
 * there is none. `undefined` when the body has no such frontmatter. mermaid
 * 12 reads `---` as the header there, and does not draw the diagram.
 */
export function typeBelowMisplacedFrontmatter(
  lines: string[],
): string | undefined {
  const header = locateHeader(lines);
  if (header.text !== '---') return undefined;
  const open = header.line - 1;
  const close = lines.findIndex((l, i) => i > open && l.trim() === '---');
  if (close === -1) return undefined;
  for (let i = close + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length === 0 || MERMAID_COMMENT_RE.test(trimmed)) continue;
    return trimmed.split(/\s+/)[0] ?? 'unknown';
  }
  return 'unknown';
}

/**
 * Why a misplaced frontmatter block is misplaced, and what to do about it.
 *
 * `headerLine` is the 1-indexed line of the `---` that {@link locateHeader}
 * returned as the header, which is what a frontmatter block looks like once
 * something precedes it. The two remedies differ in kind, so they are worth
 * telling apart: a comment should be moved (it carries information), blank
 * lines deleted.
 *
 * Shared by the `frontmatter-must-be-first` rule and the parse-error
 * translation of the same defect, so the two cannot describe it differently.
 */
export function describeMisplacedFrontmatter(
  lines: string[],
  headerLine: number,
): { cause: string; remedy: string } {
  return lines.slice(0, headerLine - 1).some((l) => l.trim().startsWith('%%'))
    ? {
        cause: 'a `%%` comment precedes it',
        remedy: 'move the comment below the closing `---`',
      }
    : {
        cause: 'a blank line precedes it',
        remedy: 'delete the blank lines above it',
      };
}
