/**
 * The opening of a comment `@eslint/markdown`'s processor injects, matched as
 * it matches them. Sticky: it tests only at `lastIndex`.
 */
const INJECTED = /\/\*\s*(?:eslint\b|global\s)/y;

/**
 * The comment lines `@eslint/markdown`'s processor put at the top of a
 * fence's virtual file.
 *
 * The processor turns each `<!-- eslint... -->` or `<!-- global ... -->`
 * comment directly above a fence into `/* ... *\/` on lines of its own before
 * the body, and drops every message reported on one of those lines. mermaid
 * fails on such a line, and core puts a finding with no line of its own on
 * line 1, so either way a fence under such a comment would pass. The plugin
 * lints the text after these lines and moves every position down by `lines`;
 * a fatal error goes on line `lines + 1`.
 *
 * Only the leading lines are read, and only when the text opens with `/*`.
 *
 * @returns `start`, where the fence's body begins in `text`, and `lines`, how
 *   many lines come before it (both 0 when there are none).
 */
export function injectedComments(text: string): {
  start: number;
  lines: number;
} {
  let start = 0;
  let lines = 0;
  for (;;) {
    INJECTED.lastIndex = start;
    if (!INJECTED.test(text)) break;
    const close = text.indexOf('*/', start + 2);
    if (close === -1 || text[close + 2] !== '\n') break;
    for (let i = start; i <= close + 2; i++) if (text[i] === '\n') lines++;
    start = close + 3;
  }
  return { start, lines };
}
