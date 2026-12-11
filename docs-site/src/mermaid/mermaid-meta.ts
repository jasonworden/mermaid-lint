// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/lib/mermaid-meta.ts); keep in step with it.
/**
 * Map a mermaid diagram's leading keyword to:
 * - `label`: a spoken name for the diagram ("kanban board"), used for the
 *   Enlarge button's accessible name;
 * - `before` / `after`: words placed around the keyword in the caption, so the
 *   exact keyword shows as code while the caption stays descriptive
 *   ("A `kanban` board in Mermaid", "A user `journey` in Mermaid");
 * - `slug`: its Mermaid syntax-reference page (https://mermaid.js.org/syntax/<slug>.html).
 *
 * Shared by the Mermaid Markdown plugin (Markdown content) and the MermaidDiagram
 * component (hand-authored .astro pages) so both produce identical captions.
 */
interface DiagramType {
  label: string;
  slug: string;
  before?: string;
  after?: string;
  /** Override "A"/"An" when the first letter misleads ("user", "xychart"). */
  article?: 'A' | 'An';
}

const DIAGRAM_TYPES: Record<string, DiagramType> = {
  flowchart: { label: 'flowchart', slug: 'flowchart' },
  graph: { label: 'flowchart', slug: 'flowchart', after: ' flowchart' },
  sequencediagram: { label: 'sequence diagram', slug: 'sequenceDiagram' },
  classdiagram: { label: 'class diagram', slug: 'classDiagram' },
  statediagram: { label: 'state diagram', slug: 'stateDiagram' },
  erdiagram: {
    label: 'entity-relationship diagram',
    slug: 'entityRelationshipDiagram',
  },
  journey: {
    label: 'user journey',
    slug: 'userJourney',
    before: 'user ',
    article: 'A',
  },
  gantt: { label: 'Gantt chart', slug: 'gantt', after: ' chart' },
  pie: { label: 'pie chart', slug: 'pie', after: ' chart' },
  quadrantchart: { label: 'quadrant chart', slug: 'quadrantChart' },
  requirementdiagram: {
    label: 'requirement diagram',
    slug: 'requirementDiagram',
  },
  gitgraph: { label: 'Git graph', slug: 'gitgraph' },
  c4context: { label: 'C4 diagram', slug: 'c4', after: ' diagram' },
  c4container: { label: 'C4 diagram', slug: 'c4', after: ' diagram' },
  c4component: { label: 'C4 diagram', slug: 'c4', after: ' diagram' },
  c4dynamic: { label: 'C4 diagram', slug: 'c4', after: ' diagram' },
  c4deployment: { label: 'C4 diagram', slug: 'c4', after: ' diagram' },
  mindmap: { label: 'mindmap', slug: 'mindmap' },
  timeline: { label: 'timeline', slug: 'timeline' },
  zenuml: {
    label: 'ZenUML sequence diagram',
    slug: 'zenuml',
    after: ' sequence diagram',
  },
  sankey: { label: 'Sankey diagram', slug: 'sankey', after: ' diagram' },
  xychart: {
    label: 'XY chart',
    slug: 'xyChart',
    after: ' chart',
    article: 'An',
  },
  block: { label: 'block diagram', slug: 'block', after: ' diagram' },
  packet: { label: 'packet diagram', slug: 'packet', after: ' diagram' },
  kanban: { label: 'kanban board', slug: 'kanban', after: ' board' },
  architecture: {
    label: 'architecture diagram',
    slug: 'architecture',
    after: ' diagram',
  },
  radar: { label: 'radar chart', slug: 'radar', after: ' chart' },
  treemap: { label: 'treemap', slug: 'treemap' },
};

const SYNTAX_REFERENCE_URL =
  'https://mermaid.js.org/intro/syntax-reference.html';

export interface DiagramMeta {
  /** Spoken name, for the Enlarge button. */
  label: string;
  docUrl: string;
  /** "A" or "An", for the caption's first visible word. */
  article: 'A' | 'An';
  /** Caption words before the keyword, e.g. "user ". */
  before: string;
  /** The exact keyword from the source (shown as code), or "" for an unknown type. */
  keyword: string;
  /** Caption words after the keyword, e.g. " board". */
  after: string;
}

const UNKNOWN: DiagramMeta = {
  label: 'diagram',
  docUrl: SYNTAX_REFERENCE_URL,
  article: 'A',
  before: '',
  keyword: '',
  after: '',
};

function articleFor(word: string): 'A' | 'An' {
  return /^[aeiou]/i.test(word) ? 'An' : 'A';
}

/** Resolve caption parts and the doc URL from mermaid source's first real line. */
export function diagramMeta(source: string): DiagramMeta {
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    // Skip blank lines and `%%{init}%%` directives / `%%` comments.
    if (!line || line.startsWith('%%')) continue;
    // The keyword as written (`stateDiagram-v2`, `xychart-beta`), and its base
    // name for the lookup (`statediagram`, `xychart`).
    const keyword = line.split(/[\s({:;]/)[0] ?? '';
    const type = DIAGRAM_TYPES[keyword.split('-')[0]?.toLowerCase() ?? ''];
    if (!type) return UNKNOWN;
    const before = type.before ?? '';
    return {
      label: type.label,
      docUrl: `https://mermaid.js.org/syntax/${type.slug}.html`,
      article: type.article ?? articleFor(before || keyword),
      before,
      keyword,
      after: type.after ?? '',
    };
  }
  return UNKNOWN;
}

/**
 * Attributes of the button that opens a diagram in the lightbox (see
 * src/scripts/mermaid/interactions.ts), named after the diagram's type. The button sits in
 * the diagram's top-right corner and stays hidden until Mermaid has drawn the
 * diagram; its icon comes from CSS. Plain attribute names, so the Mermaid
 * Markdown plugin can pass them to Sätteri as `hProperties` and the
 * MermaidDiagram component can spread them onto a `<button>`. Both escape the
 * values themselves.
 */
export function enlargeButtonAttributes(label: string): Record<string, string> {
  return {
    type: 'button',
    class: 'mermaid-enlarge',
    'aria-haspopup': 'dialog',
    'data-label': label,
    'aria-label': `Enlarge ${label}`,
  };
}
