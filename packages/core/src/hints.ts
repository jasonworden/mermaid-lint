// What mermaid 13's errors leave out and the diagram's own text can supply:
// the keyword a mistyped diagram type was meant to be, the corrected line for
// a handful of common mistakes, and where a missing `end` belongs.
//
// Each hint is gated twice. mermaid's code for the defect (and, where one
// code covers many mistakes, the character its column points at) says which
// mistake to look for; the source line then has to read as that mistake, or
// nothing is added. A suggestion is a claim about what the author meant, so a
// line that does not read cleanly gets mermaid's message alone.
import { isKnownDiagramType, nearestDiagramType } from './diagram-types.js';
import {
  scanShapes,
  shapeLabelSpan,
  withCloserCorrected,
  withCloserInserted,
} from './shapes.js';
import {
  ARROW_TO_BARE_END_RE,
  NOTE_PREFIX_RE,
  SPACE_IN_ID_RE,
  TRAILING_END_RE,
  UNQUOTED_PAREN_LABEL_RE,
  headerOf,
  nearestDirection,
  noteParts,
  replaceWord,
  unclosedBlock,
} from './suggest.js';
import { detectDiagramType } from './type-detect.js';
import type { ValidationError } from './validate.js';

/** The codes mermaid 13 gives a block left without its `end`. */
const UNCLOSED_BLOCK_CODES = new Set(['UNCLOSED_SUBGRAPH', 'UNCLOSED_BLOCK']);

/** A node-shape closer, for telling a mismatched closer by its column. */
const SHAPE_CLOSER_RE = /^[\])}]/;

const isFlowchart = (type: string): boolean =>
  type === 'flowchart' || type === 'graph';

/**
 * Add what the diagram's text says about the error mermaid 13 reported.
 *
 * `code` is mermaid's code for the defect: its first diagnostic's, or the
 * error's own when it has no diagnostics (`UNSUPPORTED_DIAGRAM`). The result
 * is `error` itself when no hint applies. A suggestion added here is not
 * marked `fixable`: `--fix` does not write it.
 *
 * @internal
 */
export function withHint(
  error: ValidationError,
  body: string,
  code: string | undefined,
): ValidationError {
  if (error.structural || code === undefined) return error;
  if (code === 'UNSUPPORTED_DIAGRAM') return unknownDiagramType(error, body);
  if (error.line === undefined) return error;
  const source = body.split('\n')[error.line - 1];
  if (source === undefined) return error;
  const type = detectDiagramType(body);

  if (UNCLOSED_BLOCK_CODES.has(code)) {
    return missingEnd(error, body, type, source);
  }
  const suggestion = correctedLine(error, body, type, source, code);
  return suggestion === undefined || suggestion === source
    ? error
    : { ...error, suggestion };
}

/**
 * A header keyword that is no diagram type: say so in place of mermaid's
 * message, which echoes the diagram's text, place the error on the keyword,
 * and name the type it was probably meant to be. A keyword that is a real
 * type keeps mermaid's message: that mermaid has not registered it.
 */
function unknownDiagramType(
  error: ValidationError,
  body: string,
): ValidationError {
  const header = headerOf(body);
  if (header === undefined) return error;
  const word = header.text.split(/\s+/)[0];
  if (isKnownDiagramType(word)) return error;
  const placed = {
    ...error,
    line: header.line,
    col: header.raw.length - header.raw.trimStart().length + 1,
  };
  const nearest = nearestDiagramType(word);
  if (nearest === undefined) {
    return { ...placed, message: `unknown diagram type \`${word}\`` };
  }
  return {
    ...placed,
    message: `unknown diagram type \`${word}\`; did you mean \`${nearest}\`?`,
    suggestion: replaceWord(header.raw, 0, nearest),
  };
}

/**
 * Where indentation says the missing `end` of the block mermaid blamed goes,
 * as a sentence after mermaid's own. Nothing is added when indentation does
 * not settle it, or when the block it settles on is not of the kind mermaid
 * blamed. A `box` is left alone: mermaid's message already names the line.
 */
function missingEnd(
  error: ValidationError,
  body: string,
  type: string,
  source: string,
): ValidationError {
  const block = unclosedBlock(body, type);
  if (block === undefined || block.before === undefined) return error;
  if (block.keyword === 'box') return error;
  if (!source.trimStart().startsWith(block.keyword)) return error;
  const where =
    block.before === null
      ? 'at the end of the diagram'
      : `before \`${block.before}\``;
  return {
    ...error,
    message: `${error.message} It probably belongs ${where}.`,
  };
}

/** The line as the author probably meant it, for the mistakes below. */
function correctedLine(
  error: ValidationError,
  body: string,
  type: string,
  source: string,
  code: string,
): string | undefined {
  if (type === 'sequenceDiagram') {
    // Only where mermaid ran out of line looking for the text: an error
    // elsewhere on the line (a third actor, say) is another mistake.
    return code === 'UNEXPECTED' && error.col === source.trimEnd().length + 1
      ? noteWithColon(source)
      : undefined;
  }
  if (!isFlowchart(type)) return undefined;
  if (code === 'UNKNOWN_DIRECTION') return headerWithDirection(error, body);
  if (code === 'UNCLOSED') {
    const defect = scanShapes(source);
    return defect?.kind === 'unclosed'
      ? withCloserInserted(source, defect)
      : undefined;
  }
  if (code !== 'UNEXPECTED' || error.col === undefined) return undefined;
  // One code for every unexpected token: what the column points at says
  // which mistake to read the line for.
  const at = source.slice(error.col - 1);
  if (SHAPE_CLOSER_RE.test(at)) {
    const defect = scanShapes(source);
    return defect?.kind === 'mismatched'
      ? withCloserCorrected(source, defect)
      : undefined;
  }
  if (at.startsWith('(')) return labelQuoted(source);
  if (/^end\s*$/.test(at)) {
    return ARROW_TO_BARE_END_RE.test(source)
      ? source.replace(TRAILING_END_RE, 'End$1')
      : undefined;
  }
  return idAsLabel(source, error.col);
}

/** `flowchart lr` as `flowchart LR`: a direction right but for its case. */
function headerWithDirection(
  error: ValidationError,
  body: string,
): string | undefined {
  const header = headerOf(body);
  if (header === undefined || header.line !== error.line) return undefined;
  const word = header.text.split(/\s+/)[1];
  if (word === undefined) return undefined;
  // `;` ends the statement, so the direction is what precedes the first one.
  const direction = word.split(';')[0];
  const nearest = nearestDirection(direction);
  if (nearest === undefined || nearest === direction) return undefined;
  return replaceWord(header.raw, 1, nearest + word.slice(direction.length));
}

/** A `Note` with the colon it lacks before its text. */
function noteWithColon(source: string): string | undefined {
  if (!NOTE_PREFIX_RE.test(source)) return undefined;
  if (source.replace(NOTE_PREFIX_RE, '').includes(':')) return undefined;
  const parts = noteParts(source);
  return parts && `${parts.head}${parts.actors}: ${parts.text}`;
}

/** A label holding an unquoted `(`, in quotes. */
function labelQuoted(source: string): string | undefined {
  const match = UNQUOTED_PAREN_LABEL_RE.exec(source);
  if (match === null) return undefined;
  // The bracket pair alone does not say which shape it belongs to: only a
  // span the shape scanner reads as one label is quoted.
  const label = shapeLabelSpan(
    source,
    match.index,
    match.index + match[0].length - 1,
  );
  if (label === undefined) return undefined;
  const text = source.slice(label.start, label.end);
  // `A[(db)]` is a cylinder: its parens are the shape's own.
  if (!text.includes('(')) return undefined;
  return `${source.slice(0, label.start)}"${text}"${source.slice(label.end)}`;
}

/**
 * Two bare words before a link, as an id with the words for its label. Only
 * when mermaid stopped at the second word: with three or more, which words
 * are the id is a guess.
 */
function idAsLabel(source: string, col: number): string | undefined {
  const parts = SPACE_IN_ID_RE.exec(source);
  if (parts === null) return undefined;
  const [full, indent, first, second, arrow] = parts;
  if (source.indexOf(second, indent.length + first.length) !== col - 1) {
    return undefined;
  }
  return `${indent}${first}${second}[${first} ${second}]${arrow}${source.slice(full.length)}`;
}
