import type { RuleExample, RuleId } from '../rules.js';
import { accessibilityExamples } from './accessibility.js';
import { architectureExamples } from './architecture.js';
import { blockExamples } from './block.js';
import { c4Examples } from './c4.js';
import { classExamples } from './class.js';
import { embeddedExamples } from './embedded.js';
import { erExamples } from './er.js';
import { eventmodelingExamples } from './eventmodeling.js';
import { flowchartExamples } from './flowchart.js';
import { ganttExamples } from './gantt.js';
import { generalExamples } from './general.js';
import { gitgraphExamples } from './gitgraph.js';
import { ishikawaExamples } from './ishikawa.js';
import { journeyExamples } from './journey.js';
import { kanbanExamples } from './kanban.js';
import { mermaidExamples } from './mermaid.js';
import { mindmapExamples } from './mindmap.js';
import { packetExamples } from './packet.js';
import { pieExamples } from './pie.js';
import { quadrantExamples } from './quadrant.js';
import { radarExamples } from './radar.js';
import { railroadExamples } from './railroad.js';
import { requirementExamples } from './requirement.js';
import { sankeyExamples } from './sankey.js';
import { sequenceExamples } from './sequence.js';
import { stateExamples } from './state.js';
import { suppressionsExamples } from './suppressions.js';
import { timelineExamples } from './timeline.js';
import { treemapExamples } from './treemap.js';
import { treeviewExamples } from './treeview.js';
import { vennExamples } from './venn.js';
import { wardleyExamples } from './wardley.js';
import { xychartExamples } from './xychart.js';
import { yamlExamples } from './yaml.js';
import { zenumlExamples } from './zenuml.js';

/**
 * The groups, in the order the rules index lists them. A group's id is the
 * name of its file here, which is also the name of the module under
 * `semantic/rules/` that holds its rules (`suppressions` has none: those
 * three are raised by `suppress.ts`; nor has `mermaid`, whose one rule is
 * raised by `validate13.ts` from mermaid 13's own warnings).
 * rule-examples.test.ts holds the two to each other, so a rule's example
 * lives beside the examples of the rules it shares a diagram type with.
 */
const GROUPS: readonly [
  id: string,
  title: string,
  examples: Partial<Record<RuleId, RuleExample>>,
][] = [
  ['general', 'General', generalExamples],
  ['flowchart', 'Flowchart', flowchartExamples],
  ['sequence', 'Sequence diagram', sequenceExamples],
  ['class', 'Class diagram', classExamples],
  ['state', 'State diagram', stateExamples],
  ['er', 'Entity relationship diagram', erExamples],
  ['gantt', 'Gantt chart', ganttExamples],
  ['pie', 'Pie chart', pieExamples],
  ['journey', 'User journey', journeyExamples],
  ['mindmap', 'Mindmap', mindmapExamples],
  ['timeline', 'Timeline', timelineExamples],
  ['gitgraph', 'Git graph', gitgraphExamples],
  ['quadrant', 'Quadrant chart', quadrantExamples],
  ['requirement', 'Requirement diagram', requirementExamples],
  ['c4', 'C4 diagram', c4Examples],
  ['sankey', 'Sankey diagram', sankeyExamples],
  ['xychart', 'XY chart', xychartExamples],
  ['block', 'Block diagram', blockExamples],
  ['packet', 'Packet diagram', packetExamples],
  ['architecture', 'Architecture diagram', architectureExamples],
  ['kanban', 'Kanban board', kanbanExamples],
  ['radar', 'Radar chart', radarExamples],
  ['treemap', 'Treemap', treemapExamples],
  ['treeview', 'Tree view', treeviewExamples],
  ['venn', 'Venn diagram', vennExamples],
  ['ishikawa', 'Ishikawa diagram', ishikawaExamples],
  ['wardley', 'Wardley map', wardleyExamples],
  ['eventmodeling', 'Event modeling', eventmodelingExamples],
  ['railroad', 'Railroad diagram', railroadExamples],
  ['zenuml', 'ZenUML', zenumlExamples],
  ['yaml', 'YAML', yamlExamples],
  ['embedded', 'Embedded diagrams', embeddedExamples],
  ['accessibility', 'Accessibility', accessibilityExamples],
  ['mermaid', "Mermaid's own warnings", mermaidExamples],
  ['suppressions', 'Suppression directives', suppressionsExamples],
];

/**
 * Every rule's example pair.
 *
 * @internal
 */
export const RULE_EXAMPLES = {
  ...generalExamples,
  ...flowchartExamples,
  ...sequenceExamples,
  ...classExamples,
  ...stateExamples,
  ...erExamples,
  ...ganttExamples,
  ...pieExamples,
  ...journeyExamples,
  ...mindmapExamples,
  ...timelineExamples,
  ...gitgraphExamples,
  ...quadrantExamples,
  ...requirementExamples,
  ...c4Examples,
  ...sankeyExamples,
  ...xychartExamples,
  ...blockExamples,
  ...packetExamples,
  ...architectureExamples,
  ...kanbanExamples,
  ...radarExamples,
  ...treemapExamples,
  ...treeviewExamples,
  ...vennExamples,
  ...ishikawaExamples,
  ...wardleyExamples,
  ...eventmodelingExamples,
  ...railroadExamples,
  ...zenumlExamples,
  ...yamlExamples,
  ...embeddedExamples,
  ...accessibilityExamples,
  ...mermaidExamples,
  ...suppressionsExamples,
} satisfies Record<RuleId, RuleExample>;

/**
 * The groups with their rule ids; `ruleIds` is filled in by `rules.ts`, which
 * owns the canonical rule order.
 *
 * @internal
 */
export const RULE_EXAMPLE_GROUPS: readonly {
  id: string;
  title: string;
  members: readonly RuleId[];
}[] = GROUPS.map(([id, title, examples]) => ({
  id,
  title,
  members: Object.keys(examples) as RuleId[],
}));
