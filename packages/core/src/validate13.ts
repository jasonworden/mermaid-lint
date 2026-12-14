// The mermaid 13 backend (experimental, #229). Reached only when
// `"mermaid": "project"` resolves a mermaid 13; core bundles mermaid 12 and
// never loads 13 on its own.
//
// It is a module of its own because 13 needs none of what `validate.ts` does
// for 12: no merman fast path, no jsdom, no `preprocess.ts` line mapping (13
// reports lines in the text it was handed), no position fallback chain (every
// error carries `line` and `column`) and no `explain/` translation (13 writes
// its own readable messages). Keep 13-only logic here, so removing either
// backend later is deleting a file.
import type { Mermaid13Handle, MermaidLike } from './mermaid-types.js';
import type { ValidationError } from './validate.js';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const positive = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;

/**
 * Replace mermaid's ` at line N` with ` here` where N is the line the error is
 * reported on.
 *
 * 13 cites lines of the diagram body in its prose (``the `[` at line 2 has no
 * closing `]` ``). Read beside a file position, inside a Markdown fence, that
 * number names an unrelated line. The citations seen so far all name the
 * error's own line, which the diagnostic already carries, so the number can go.
 * Text in backticks is the author's own and is left alone.
 */
function withoutOwnLine(message: string, line: number | undefined): string {
  if (line === undefined) return message;
  const cited = ` at line ${line}`;
  return message
    .split('`')
    .map((part, i) => {
      if (i % 2 === 1) return part;
      const at = part.indexOf(cited);
      // Not a prefix of a longer number (`at line 21` when the line is 2).
      if (at === -1 || /\d/.test(part[at + cited.length] ?? '')) return part;
      return `${part.slice(0, at)} here${part.slice(at + cited.length)}`;
    })
    .join('`');
}

/**
 * Validate raw diagram source with a loaded mermaid 13.
 *
 * The error is the first one mermaid reports (it can recover and report
 * several). It has no `raw`, `suggestion` or `fixable`: the message is already
 * mermaid's own, and suggestions are built from mermaid 12's errors.
 *
 * @param mermaid - An instance from mermaid 13's `createMermaid()`.
 * @param body - Raw Mermaid diagram source, front matter and comments included.
 * @internal
 */
export async function validateWithMermaid13(
  mermaid: MermaidLike,
  body: string,
): Promise<{ ok: true } | { ok: false; error: ValidationError }> {
  try {
    await mermaid.parse(body, {});
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: toValidationError(err) };
  }
}

/**
 * The synchronous twin of {@link validateWithMermaid13}, for hosts that cannot
 * await (an ESLint rule). It runs mermaid's `renderSync`, which throws the same
 * errors `parse` rejects with, and discards the result. The handle has every
 * diagram type and theme preloaded, so a `NOT_LOADED` error is never a pass: it
 * is reported, and never suppressible.
 *
 * @internal
 */
export function validateWithMermaid13Sync(
  handle: Mermaid13Handle,
  body: string,
): { ok: true } | { ok: false; error: ValidationError } {
  try {
    handle.mermaid.renderSync(body);
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: toValidationError(err) };
  }
}

/** Turn what mermaid 13 threw into a {@link ValidationError}. */
function toValidationError(err: unknown): ValidationError {
  const e = isRecord(err) ? err : {};
  const own = err instanceof Error ? err.message : String(err);
  if (e.code === 'NOT_LOADED') {
    // Mermaid's message runs on past its first sentence into how to fix it.
    const what = own.split('\n')[0].split('.')[0];
    return {
      message: `this diagram was not checked: mermaid 13 had not loaded what it needs (${what})`,
      structural: true,
    };
  }
  const first = Array.isArray(e.diagnostics) ? e.diagnostics[0] : undefined;
  // `UNSUPPORTED_DIAGRAM` reports 1:1 as a placeholder, not a located defect.
  const located = e.code !== 'UNSUPPORTED_DIAGRAM';
  const line = located ? positive(e.line) : undefined;
  const col = located ? positive(e.column) : undefined;
  // Without a diagnostic, mermaid's message is all there is. Its first line
  // is the sentence; below it come the echoed body or a code frame.
  const message =
    isRecord(first) && typeof first.message === 'string'
      ? first.message
      : own.split('\n')[0];
  return {
    message: withoutOwnLine(message, line),
    ...(line !== undefined ? { line } : {}),
    ...(col !== undefined ? { col } : {}),
  };
}
