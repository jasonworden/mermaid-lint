// SPIKE (#229): a validation backend on mermaid 13, for comparison only.
//
// Not exported from the package entry. `validateBlock` calls it only when
// MERMAID_LINT_SPIKE_BACKEND=13 is set, which is a switch for this spike.
// mermaid 13 is installed as the dev-only alias `mermaid-13`, so a published
// build cannot load it; `scripts/mermaid13-probe.mjs` and the tests are the
// only callers. See docs/mermaid-13-spike.md for what the comparison found.
//
// What the backend does not need, compared with `validate.ts`: no jsdom or
// DOMPurify bootstrap (13 is DOM-free), no `preprocess.ts` line mapping (13
// reports lines in the source it was handed), and no position fallback chain
// (every `MermaidError` carries `line`, `column`, `offset` and `length`).

/** One entry of a mermaid 13 `MermaidError.diagnostics`, with its range resolved. */
export interface Mermaid13Diagnostic {
  severity: string;
  /** mermaid's stable machine code, e.g. `UNCLOSED`. */
  code: string;
  message: string;
  /** 1-indexed position of the range start within the diagram body. */
  line: number;
  col: number;
  /** 1-indexed, exclusive end of the range. */
  endLine: number;
  endCol: number;
  expected?: string[];
  related?: { message: string; line: number; col: number }[];
}

/** A rejection from mermaid 13. */
export interface Mermaid13Error {
  /** `SYNTAX`, `UNSUPPORTED_DIAGRAM`, `LIMIT`, `INTERNAL`, … */
  code: string;
  /** The first diagnostic's message, or mermaid's own when it has none. */
  message: string;
  /** mermaid's full message, code frame included. */
  raw: string;
  /** 1-indexed line within the diagram body. */
  line?: number;
  /** 1-indexed column within the diagram body. */
  col?: number;
  /** Length of the offending span in UTF-16 code units, when mermaid gives one. */
  length?: number;
  expected?: string[];
  diagnostics: Mermaid13Diagnostic[];
}

/** A non-fatal note mermaid 13 attaches to a diagram it accepted. */
export interface Mermaid13Warning {
  code: string;
  message: string;
}

export type Mermaid13Result =
  | { ok: true; diagramType: string; warnings: Mermaid13Warning[] }
  | { ok: false; error: Mermaid13Error };

interface Mermaid13Api {
  parse(text: string): Promise<{
    diagramType: string;
    warnings: readonly Mermaid13Warning[];
  }>;
}

let _mermaid13: Promise<Mermaid13Api> | null = null;

function getMermaid13(): Promise<Mermaid13Api> {
  if (!_mermaid13) {
    // `createMermaid` gives an instance with its own registry, so nothing here
    // touches the default export's global state.
    _mermaid13 = import('mermaid-13').then((m) => m.createMermaid());
  }
  return _mermaid13;
}

/** Offsets at which each line of `text` starts. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function positionAt(
  starts: number[],
  offset: number,
): { line: number; col: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: offset - starts[lo] + 1 };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const positive = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') && v.length
    ? v
    : undefined;

function toDiagnostics(body: string, list: unknown): Mermaid13Diagnostic[] {
  if (!Array.isArray(list)) return [];
  const starts = lineStarts(body);
  const out: Mermaid13Diagnostic[] = [];
  for (const d of list) {
    if (!isRecord(d) || !isRecord(d.range)) continue;
    const { start, end } = d.range;
    if (typeof start !== 'number' || typeof end !== 'number') continue;
    const from = positionAt(starts, start);
    const to = positionAt(starts, end);
    const related = Array.isArray(d.related)
      ? d.related.flatMap((r) =>
          isRecord(r) && isRecord(r.range) && typeof r.range.start === 'number'
            ? [
                {
                  message: String(r.message),
                  ...positionAt(starts, r.range.start),
                },
              ]
            : [],
        )
      : [];
    out.push({
      severity: String(d.severity),
      code: String(d.code),
      message: String(d.message),
      line: from.line,
      col: from.col,
      endLine: to.line,
      endCol: to.col,
      ...(strings(d.expected) ? { expected: strings(d.expected) } : {}),
      ...(related.length ? { related } : {}),
    });
  }
  return out;
}

/**
 * Validate raw diagram source with mermaid 13.
 *
 * @param body - Raw Mermaid diagram source, front matter and comments included.
 */
export async function validateWithMermaid13(
  body: string,
): Promise<Mermaid13Result> {
  const mermaid = await getMermaid13();
  try {
    const { diagramType, warnings } = await mermaid.parse(body);
    return {
      ok: true,
      diagramType,
      warnings: warnings.map(({ code, message }) => ({ code, message })),
    };
  } catch (err) {
    const e = isRecord(err) ? err : {};
    const raw = err instanceof Error ? err.message : String(err);
    const code = typeof e.code === 'string' ? e.code : 'INTERNAL';
    const diagnostics = toDiagnostics(body, e.diagnostics);
    // UNSUPPORTED_DIAGRAM reports 1:1 with a zero length: a placeholder rather
    // than a located defect, so it is not passed on as a position.
    const located = code !== 'UNSUPPORTED_DIAGRAM';
    const line = located ? positive(e.line) : undefined;
    const col = located ? positive(e.column) : undefined;
    const length = located ? positive(e.length) : undefined;
    const expected = strings(e.expected);
    return {
      ok: false,
      error: {
        code,
        message: diagnostics[0]?.message ?? raw,
        raw,
        ...(line !== undefined ? { line } : {}),
        ...(col !== undefined ? { col } : {}),
        ...(length !== undefined ? { length } : {}),
        ...(expected ? { expected } : {}),
        diagnostics,
      },
    };
  }
}
