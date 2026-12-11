/**
 * What a renderer needs to name a diagram and link to its syntax page, for one
 * header keyword. Aliases get entries of their own and share a `type`.
 *
 * @public
 */
export interface DiagramTypeInfo {
  /** Header keyword as Mermaid accepts it, e.g. `stateDiagram-v2`. */
  readonly keyword: string;
  /**
   * Canonical type that aliases share, e.g. `stateDiagram` for both
   * `stateDiagram` and `stateDiagram-v2`. Equals `keyword` for a keyword with
   * no alias.
   */
  readonly type: string;
  /**
   * Readable name, lowercase except for proper nouns, e.g. `state diagram`
   * or `Gantt chart`. Several types' labels overlap (every railroad notation
   * is a `railroad diagram`).
   */
  readonly label: string;
  /**
   * Mermaid syntax page slug: the page is
   * `https://mermaid.js.org/syntax/<docsSlug>.html`. Aliases share a page.
   */
  readonly docsSlug: string;
}

function entry(
  keyword: string,
  label: string,
  docsSlug: string,
  type: string = keyword,
): DiagramTypeInfo {
  return Object.freeze({ keyword, type, label, docsSlug });
}

/**
 * One entry per diagram-type keyword mermaid recognizes at the top of a
 * diagram, aliases included, in keyword order (case-insensitive). Pair it
 * with `detectDiagramType` to label a diagram and link to its syntax page:
 * `getDiagramTypeInfo(detectDiagramType(body))`.
 *
 * True of the mermaid release core pins; the `docsSlug` values are checked
 * against that release's `docs/syntax` pages.
 *
 * @public
 */
export const DIAGRAM_TYPE_INFO: readonly DiagramTypeInfo[] = Object.freeze([
  entry('agentflow', 'agentflow diagram', 'agentflow'),
  entry('agentflow-beta', 'agentflow diagram', 'agentflow', 'agentflow'),
  entry('architecture-beta', 'architecture diagram', 'architecture'),
  entry('block', 'block diagram', 'block'),
  entry('block-beta', 'block diagram', 'block', 'block'),
  entry('C4Component', 'C4 diagram', 'c4', 'C4Context'),
  entry('C4Container', 'C4 diagram', 'c4', 'C4Context'),
  entry('C4Context', 'C4 diagram', 'c4'),
  entry('C4Deployment', 'C4 diagram', 'c4', 'C4Context'),
  entry('C4Dynamic', 'C4 diagram', 'c4', 'C4Context'),
  entry('classDiagram', 'class diagram', 'classDiagram'),
  entry('classDiagram-v2', 'class diagram', 'classDiagram', 'classDiagram'),
  entry('cynefin-beta', 'Cynefin diagram', 'cynefin'),
  entry(
    'erDiagram',
    'entity relationship diagram',
    'entityRelationshipDiagram',
  ),
  entry('eventmodeling', 'event modeling diagram', 'eventmodeling'),
  entry('flowchart', 'flowchart', 'flowchart'),
  entry('flowchart-elk', 'flowchart', 'flowchart', 'flowchart'),
  entry('gantt', 'Gantt chart', 'gantt'),
  entry('gitGraph', 'Git graph', 'gitgraph'),
  entry('graph', 'flowchart', 'flowchart', 'flowchart'),
  entry('ishikawa-beta', 'Ishikawa diagram', 'ishikawa'),
  entry('journey', 'user journey', 'userJourney'),
  entry('kanban', 'Kanban board', 'kanban'),
  entry('mindmap', 'mindmap', 'mindmap'),
  entry('packet-beta', 'packet diagram', 'packet'),
  entry('pie', 'pie chart', 'pie'),
  entry('quadrantChart', 'quadrant chart', 'quadrantChart'),
  entry('radar-beta', 'radar chart', 'radar'),
  entry('railroad-abnf-beta', 'railroad diagram', 'railroad', 'railroad-beta'),
  entry('railroad-beta', 'railroad diagram', 'railroad'),
  entry('railroad-ebnf-beta', 'railroad diagram', 'railroad', 'railroad-beta'),
  entry('railroad-peg-beta', 'railroad diagram', 'railroad', 'railroad-beta'),
  entry('requirementDiagram', 'requirement diagram', 'requirementDiagram'),
  entry('sankey-beta', 'Sankey diagram', 'sankey'),
  entry('sequenceDiagram', 'sequence diagram', 'sequenceDiagram'),
  entry('stateDiagram', 'state diagram', 'stateDiagram'),
  entry('stateDiagram-v2', 'state diagram', 'stateDiagram', 'stateDiagram'),
  entry('swimlane-beta', 'swimlane diagram', 'swimlanes'),
  entry('timeline', 'timeline', 'timeline'),
  entry('treemap-beta', 'treemap', 'treemap'),
  entry('treeView-beta', 'tree view', 'treeView'),
  entry('usecase-beta', 'use case diagram', 'usecase'),
  entry('venn-beta', 'Venn diagram', 'venn'),
  entry('wardley-beta', 'Wardley map', 'wardley'),
  entry('xychart-beta', 'XY chart', 'xyChart'),
]);

const INFO_BY_KEYWORD: ReadonlyMap<string, DiagramTypeInfo> = new Map(
  DIAGRAM_TYPE_INFO.map((info) => [info.keyword, info]),
);

/**
 * The metadata for one header keyword, compared case-sensitively as mermaid
 * compares header keywords, or `undefined` for anything else (including
 * `detectDiagramType`'s `'unknown'` and `'---'`).
 *
 * @param keyword - A header keyword, e.g. the result of `detectDiagramType`.
 * @returns The keyword's entry in {@link DIAGRAM_TYPE_INFO}, or `undefined`.
 * @public
 */
export function getDiagramTypeInfo(
  keyword: string,
): DiagramTypeInfo | undefined {
  return INFO_BY_KEYWORD.get(keyword);
}

/**
 * The diagram-type keywords mermaid recognizes at the top of a diagram
 * (`flowchart`, `sequenceDiagram`, ...), used to suggest a correction when
 * mermaid's parser rejects an unrecognized header keyword with
 * `No diagram type detected matching given configuration for text: ...`.
 * Derived from {@link DIAGRAM_TYPE_INFO}, so every keyword has an entry.
 *
 * Covers the `ReadmeDiagramKeyword` union in `../rules.ts` (kept in sync by a
 * source-scanning drift test in `test/explain/diagram-types.test.ts`), plus
 * the header aliases mermaid also accepts that aren't part of that union:
 * `stateDiagram` (mermaid accepts the un-suffixed form as well as
 * `stateDiagram-v2`). The other aliases mermaid supports (`graph`,
 * `gitGraph`, `classDiagram`, `erDiagram`, `C4Context`) are already members
 * of `ReadmeDiagramKeyword`.
 *
 * @internal
 */
export const KNOWN_DIAGRAM_TYPES: readonly string[] = DIAGRAM_TYPE_INFO.map(
  (info) => info.keyword,
);

/**
 * Whether `word` is exactly one of the diagram-type keywords above, compared
 * case-sensitively as mermaid compares header keywords. Pair it with
 * `detectDiagramType` to ask whether a text opens like a diagram. No typo
 * tolerance: within an edit distance of 2, ordinary prose matches
 * (`The` is two edits from `pie`).
 *
 * @param word - A header keyword, e.g. the result of `detectDiagramType`.
 * @returns `true` for a recognized diagram-type keyword.
 * @public
 */
export function isKnownDiagramType(word: string): boolean {
  return KNOWN_DIAGRAM_TYPES.includes(word);
}

/**
 * Iterative two-row Levenshtein distance. Bails out early once every entry
 * in the current row already exceeds `maxDistance`, since the distance can
 * only grow from there.
 */
function levenshtein(a: string, b: string, maxDistance: number): number {
  if (Math.abs(a.length - b.length) > maxDistance) {
    return maxDistance + 1;
  }

  let previousRow = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i++) {
    const currentRow = [i];
    let rowMin = currentRow[0];

    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        previousRow[j] + 1, // deletion
        currentRow[j - 1] + 1, // insertion
        previousRow[j - 1] + cost, // substitution
      );
      currentRow.push(value);
      rowMin = Math.min(rowMin, value);
    }

    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }

    previousRow = currentRow;
  }

  return previousRow[b.length];
}

/**
 * The closest known diagram type within edit distance 2, else undefined.
 *
 * A case-insensitive exact match (e.g. `sequencediagram` vs
 * `sequenceDiagram`) always wins outright, ahead of any edit-distance
 * comparison — this is the single most common real typo, and plain
 * Levenshtein distance would otherwise tie it with other candidates.
 * Otherwise, among known types within distance 2, ties break toward the
 * shorter candidate and then alphabetically, so the result is deterministic.
 *
 * @internal
 */
export function nearestDiagramType(word: string): string | undefined {
  const lower = word.toLowerCase();
  const exact = KNOWN_DIAGRAM_TYPES.find(
    (type) => type.toLowerCase() === lower,
  );
  if (exact !== undefined) {
    return exact;
  }

  const maxDistance = 2;
  let best: string | undefined;
  let bestDistance = maxDistance + 1;

  for (const type of KNOWN_DIAGRAM_TYPES) {
    const distance = levenshtein(word, type, maxDistance);
    if (distance > maxDistance) {
      continue;
    }
    if (
      best === undefined ||
      distance < bestDistance ||
      (distance === bestDistance &&
        (type.length < best.length ||
          (type.length === best.length && type < best)))
    ) {
      best = type;
      bestDistance = distance;
    }
  }

  return best;
}
