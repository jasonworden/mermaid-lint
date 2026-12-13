// Shiki's Mermaid grammar with the diagram types it leaves as plain text.
//
// The bundled grammar has a rule per diagram type and none for `timeline`,
// `kanban`, `block`, `packet`, `sankey`, `radar`, `treemap`, `C4Context` and
// most types Mermaid has added since, so a diagram of one of those gets no
// color at all. This adds a rule for `timeline` and one looser rule for any
// type without a rule of its own, including types Mermaid adds later.
// The site's highlighter config registers the result as `mermaid`, in place of
// the bundled grammar.
//
// It's an .mjs file so that a config file that can't import TypeScript can use it too.
import bundled from 'shiki/langs/mermaid.mjs';

const KEYWORD = 'keyword.control.mermaid';

/** Every rule in the bundled grammar ends here: at a closing Markdown fence, or never. */
const END = '(^|\\G)(?=\\s*[:`~]{3,}\\s*$)';

const comment = { match: '%%.*', name: 'comment' };

/** `title My title` and `section Name`: a keyword, then text to the end of the line. */
const headingLine = (words) => ({
  match: `^\\s*(${words})\\b[ \\t]*(.*)$`,
  captures: { 1: { name: KEYWORD }, 2: { name: 'string' } },
});

const timeline = {
  begin: '^\\s*(timeline)\\b(?:[ \\t]+(LR|TD))?',
  beginCaptures: {
    1: { name: KEYWORD },
    2: { name: 'entity.name.function.mermaid' },
  },
  end: END,
  patterns: [
    comment,
    headingLine('title|section'),
    // `1969 : Moon landing : Woodstock`: a time period, then its events. A line
    // that starts with a colon adds events to the period above.
    {
      begin: '^\\s*([^:\\s][^:]*?)?\\s*(:)',
      beginCaptures: { 1: { name: 'variable' }, 2: { name: KEYWORD } },
      end: '$',
      patterns: [
        { match: ':', name: KEYWORD },
        { match: '[^:\\n]+', name: 'string' },
      ],
    },
  ],
};

/**
 * For any type with no rule of its own: enough to tell keywords, labels and
 * numbers apart. It's last, so a type with a rule never reaches it. The opening
 * word can't be followed by a colon, which keeps `title: My diagram` in a front
 * matter block from being taken for a diagram type.
 */
const otherTypes = {
  begin: '^\\s*([A-Za-z][\\w-]*)(?=[\\s;]|$)(?!\\s*:)',
  beginCaptures: { 1: { name: KEYWORD } },
  end: END,
  patterns: [
    comment,
    headingLine('title'),
    { match: '"[^"\\n]*"', name: 'string' },
    // A label in square brackets, as on a kanban column or card: `todo[To do]`.
    {
      match: '(\\[)([^\\[\\]"\\n]+)(\\])',
      captures: {
        1: { name: KEYWORD },
        2: { name: 'string' },
        3: { name: KEYWORD },
      },
    },
    {
      match: '(?<![\\w.])[-+]?\\d+(?:\\.\\d+)?(?![\\w.])',
      name: 'constant.numeric.decimal.mermaid',
    },
    { match: '<?-+>|[-=.]+>|[\\[\\](){}:,@]', name: KEYWORD },
    {
      match: '^\\s*([\\w-]+)(?=\\s*[\\[({@])',
      captures: { 1: { name: 'variable' } },
    },
  ],
};

const [grammar] = bundled;

/** @type {import('shiki').LanguageRegistration} */
export const mermaidGrammar = {
  ...grammar,
  repository: {
    ...grammar.repository,
    mermaid: {
      ...grammar.repository.mermaid,
      patterns: [...grammar.repository.mermaid.patterns, timeline, otherTypes],
    },
  },
};
