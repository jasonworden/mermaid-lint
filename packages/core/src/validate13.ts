// The mermaid 13 backend (#229), and the default: core bundles a mermaid 13,
// and a project's own 13 comes here too.
//
// It is a module of its own because 13 needs none of what `validate.ts` does
// for the legacy mermaid 12 pipeline: no merman fast path, no jsdom, no
// `preprocess.ts` line mapping (13 reports lines in the text it was handed),
// no position fallback chain (every error carries `line` and `column`) and no
// `explain/` translation (13 writes its own readable messages). Keep 13-only
// logic here, so removing the 12 pipeline later is deleting code from
// `validate.ts` and leaving this file alone.
import { fixBlockBody } from './fix.js';
import type { Mermaid13Handle, MermaidLike } from './mermaid-types.js';
import type { ValidationError } from './validate.js';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const positive = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;

/** Run `rewrite` over the parts of `message` outside backticks. */
function outsideBackticks(
  message: string,
  rewrite: (part: string) => string,
): string {
  // Text in backticks is the author's own (or a keyword) and is left alone.
  return message
    .split('`')
    .map((part, i) => (i % 2 === 1 ? part : rewrite(part)))
    .join('`');
}

/**
 * Replace mermaid's ` at line N` with ` here` where N is the line the error is
 * reported on.
 *
 * 13 cites lines of the diagram body in some of its prose (``the `{` at line
 * 2 has no closing `}` ``). Read beside a file position, inside a Markdown
 * fence, that number names an unrelated line. Where it names the error's own
 * line, which the diagnostic already carries, the number can go. A citation of
 * any other line stays, body-relative like the rest of a `ValidationError`,
 * and {@link mapMermaid13MessageLines} takes it to a file line.
 */
function withoutOwnLine(message: string, line: number | undefined): string {
  if (line === undefined) return message;
  const cited = ` at line ${line}`;
  return outsideBackticks(message, (part) => {
    const at = part.indexOf(cited);
    // Not a prefix of a longer number (`at line 21` when the line is 2).
    if (at === -1 || /\d/.test(part[at + cited.length] ?? '')) return part;
    return `${part.slice(0, at)} here${part.slice(at + cited.length)}`;
  });
}

/**
 * Map every line mermaid 13 cites in a message (` at line N`) with `toLine`.
 *
 * The citations count from the diagram body. `blockToDiagnostics` uses this
 * to turn them into file lines, as `mapParserMessageLines` does for mermaid
 * 12's text. Only mermaid's own wording outside backticks is matched, so a
 * number the author typed is never rewritten.
 *
 * @internal
 */
export function mapMermaid13MessageLines(
  message: string,
  toLine: (bodyLine: number) => number,
): string {
  return outsideBackticks(message, (part) =>
    part.replace(
      / at line (\d+)(?!\d)/g,
      (_m, n: string) => ` at line ${toLine(Number(n))}`,
    ),
  );
}

/**
 * Add the corrected line and the `fixable` marker when `--fix` would rewrite
 * the line the error is on.
 *
 * mermaid 13's errors say what is wrong but carry no corrected text, so the
 * suggestion comes from the fixer itself: `fixBlockBody` never changes the
 * number of lines, which makes the line it writes for the error's line exactly
 * what `--fix` will put there. An error on a line the fixer leaves alone gets
 * neither field.
 */
function withFix(error: ValidationError, body: string): ValidationError {
  if (error.line === undefined) return error;
  const written = body.split('\n')[error.line - 1];
  const fixed = fixBlockBody(body).split('\n')[error.line - 1];
  if (written === undefined || fixed === undefined || fixed === written) {
    return error;
  }
  return { ...error, suggestion: fixed, fixable: true };
}

/**
 * Validate raw diagram source with a loaded mermaid 13.
 *
 * The error is the first one mermaid reports (it can recover and report
 * several). It has no `raw`: the message is already mermaid's own. Its
 * `suggestion` and `fixable` come from the fixer (see {@link withFix}).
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
    return { ok: false, error: withFix(toValidationError(err), body) };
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
    return { ok: false, error: withFix(toValidationError(err), body) };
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
