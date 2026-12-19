// Embedded diagrams: a mermaid 13 flowchart or state diagram may hold whole
// diagrams of any type, each in a block opened by `mermaid <id> {` and closed
// by a line starting with `}`. mermaid draws the block as the node `<id>`, with
// the inner diagram in it. This finds the blocks the way mermaid 13.0.0's
// shared lexer does (`packages/core/src/parser-kit/embed-block.ts`), so the
// semantic pass can read the host without them and each inner diagram as the
// diagram it is.

/** The diagram types whose lexer reads embedded blocks, in mermaid 13.0.0. */
export const EMBED_HOSTS: ReadonlySet<string> = new Set([
  'flowchart',
  'graph',
  'swimlane-beta',
  'stateDiagram',
  'stateDiagram-v2',
]);

export interface EmbeddedDiagram {
  /** The node id the block is drawn as. */
  id: string;
  /** 1-indexed host body line of `mermaid <id> {`. */
  opener: number;
  /** 1-indexed host body line of the `}` that closes the block. */
  close: number;
  /** The inner diagram's lines, their common indentation removed. */
  body: string;
}

const isBlank = (line: string): boolean => line.trim() === '';

/** Whether a line ends in a `{` outside a `"…"` string. */
function endsInBrace(line: string): boolean {
  let quoted = false;
  let last = '';
  let lastQuoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    if (ch.trim() !== '') {
      last = ch;
      lastQuoted = quoted;
    }
  }
  return last === '{' && !lastQuoted;
}

/**
 * The id of a block opener (`mermaid`, a blank, then an id before the line's
 * last `{`), or `undefined` for any other line. Parsed by hand, in linear time.
 */
function openerId(line: string): string | undefined {
  const text = line.trim();
  if (!text.startsWith('mermaid') || !text.endsWith('{')) return undefined;
  if (text[7] !== ' ' && text[7] !== '\t') return undefined;
  const id = text.slice(7, -1).trim();
  return id === '' ? undefined : id;
}

/**
 * The embedded blocks of a host body, outermost only: a block inside one is
 * found when its own diagram is read. A block that is never closed is left
 * out (mermaid rejects it). Only an opener first on its line is found;
 * mermaid also reads one after a `;` in a flowchart.
 */
export function findEmbeddedDiagrams(lines: string[]): EmbeddedDiagram[] {
  const out: EmbeddedDiagram[] = [];
  for (let i = 0; i < lines.length; i++) {
    const id = openerId(lines[i]);
    if (id === undefined) continue;
    let depth = 1;
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trimStart().startsWith('}') && --depth === 0) {
        close = j;
        break;
      }
      if (endsInBrace(lines[j])) depth++;
    }
    if (close === -1) continue;
    const inner = lines.slice(i + 1, close);
    const indent = Math.min(
      ...inner
        .filter((line) => !isBlank(line))
        .map((line) => line.length - line.trimStart().length),
    );
    out.push({
      id,
      opener: i + 1,
      close: close + 1,
      body: inner
        .map((line) => (isBlank(line) ? '' : line.slice(indent)))
        .join('\n'),
    });
    i = close;
  }
  return out;
}
