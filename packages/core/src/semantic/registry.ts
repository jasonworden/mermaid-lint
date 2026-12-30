import {
  lowContrastStyle,
  requireAccTitle,
  unclosedAccDescr,
} from './rules/accessibility.js';
import {
  architectureDuplicateEdge,
  architectureNoEdges,
  architectureNoElements,
} from './rules/architecture.js';
import {
  blockDuplicateBlock,
  blockLabelledEdgeStart,
  blockNoBlocks,
  blockStrayNode,
} from './rules/block.js';
import {
  c4DuplicateId,
  c4UndefinedElementStyle,
  c4UndefinedRelationshipStyleEndpoint,
} from './rules/c4.js';
import {
  classBareName,
  classDuplicateClass,
  noDuplicateMethods,
} from './rules/class.js';
import { embeddedConfigIgnored } from './rules/embedded.js';
import {
  erDuplicateAttribute,
  erDuplicateEntity,
  erStandaloneEntity,
} from './rules/er.js';
import { eventmodelingInvalidFlow } from './rules/eventmodeling.js';
import {
  agentflowNodeSharesFlowId,
  directionIgnored,
  duplicateIds,
  noDuplicateEdges,
  noDuplicateNodeDeclarations,
  nodeInTwoContainers,
  noEmptyLabels,
  noOrphanNodes,
  noSelfLoop,
} from './rules/flowchart.js';
import {
  ganttDateFormatReplaced,
  ganttDuplicateTaskId,
  ganttEmptySection,
  ganttIgnoredExclude,
  ganttUndefinedDependency,
} from './rules/gantt.js';
import {
  blankTextTakesLine,
  clickTargetNotFound,
  directionTextDropsLine,
  keywordCaseIgnored,
  noExperimental,
  preferFlowchart,
  redeclarationIgnored,
  repeatedOption,
  requireDirection,
  settingReplaced,
  styleReplaced,
  trailingCommentDrawn,
  undefinedTarget,
} from './rules/general.js';
import {
  gitgraphDuplicateCommitId,
  gitgraphDuplicateTag,
  gitgraphNoCommits,
} from './rules/gitgraph.js';
import {
  ishikawaDeepNesting,
  ishikawaDuplicateSibling,
  ishikawaEmptyCategory,
  ishikawaNoCauses,
} from './rules/ishikawa.js';
import {
  journeyEmptySection,
  journeyExtraText,
  journeyNoTasks,
  journeyScoreOutOfRange,
  journeyTaskWithoutActor,
} from './rules/journey.js';
import {
  kanbanDuplicateColumn,
  kanbanDuplicateTaskId,
  kanbanEmptyColumn,
  kanbanNoColumns,
} from './rules/kanban.js';
import {
  mindmapDeepNesting,
  mindmapDuplicateSibling,
  mindmapNoNodes,
} from './rules/mindmap.js';
import { packetEmptyLabels, packetNoFields } from './rules/packet.js';
import { pieDuplicateLabel, pieNoData, pieZeroValue } from './rules/pie.js';
import {
  quadrantDuplicatePoint,
  quadrantDuplicateQuadrant,
  quadrantMissingXAxis,
  quadrantMissingYAxis,
  quadrantNoPoints,
} from './rules/quadrant.js';
import {
  radarCurveLengthMismatch,
  radarDuplicateAxis,
  radarMinAboveMax,
  radarNoCurves,
} from './rules/radar.js';
import {
  requirementDuplicateId,
  requirementDuplicateName,
} from './rules/requirement.js';
import {
  sankeyDuplicateLink,
  sankeyEmptyNode,
  sankeyNonPositiveValue,
} from './rules/sankey.js';
import {
  noActivateWithoutDeactivate,
  preferExplicitParticipants,
  sequenceDuplicateParticipant,
  sequenceLinkLabelCut,
} from './rules/sequence.js';
import {
  stateDuplicateState,
  stateDuplicateTransition,
  stateEmptyComposite,
  stateSelfTransition,
  stateSemicolonRule,
  stateTruncatedText,
} from './rules/state.js';
import {
  timelineEmptyEvent,
  timelineEmptySection,
  timelineNoEntries,
} from './rules/timeline.js';
import {
  treemapBranchWithValue,
  treemapDuplicateSibling,
  treemapNoLeaves,
  treemapZeroValue,
} from './rules/treemap.js';
import { treeviewDuplicateSibling, treeviewNoNodes } from './rules/treeview.js';
import {
  vennNonPositiveSize,
  vennSelfUnion,
  vennSingleSet,
} from './rules/venn.js';
import {
  wardleyDuplicateComponent,
  wardleyMixedCoordinateScale,
  wardleyNoComponents,
  wardleyOrphanComponent,
} from './rules/wardley.js';
import {
  xychartMissingXAxis,
  xychartMissingYAxis,
  xychartSeriesLengthMismatch,
} from './rules/xychart.js';
import { yamlFoldedLineBreak } from './rules/yaml.js';
import {
  zenumlEmptyGroup,
  zenumlLateAlias,
  zenumlParticipantInTwoGroups,
  zenumlRedeclaredParticipant,
} from './rules/zenuml.js';
import type { Rule } from './types.js';

export const RULES: Rule[] = [
  // First: "this will not render at all" outranks any finding about the
  // diagram's contents.
  preferFlowchart,
  requireDirection,
  noExperimental,
  xychartMissingXAxis,
  xychartMissingYAxis,
  xychartSeriesLengthMismatch,
  radarNoCurves,
  radarCurveLengthMismatch,
  radarDuplicateAxis,
  treemapZeroValue,
  treemapNoLeaves,
  treemapDuplicateSibling,
  treemapBranchWithValue,
  sankeyNonPositiveValue,
  sankeyDuplicateLink,
  blockNoBlocks,
  packetNoFields,
  packetEmptyLabels,
  architectureNoElements,
  architectureNoEdges,
  architectureDuplicateEdge,
  duplicateIds,
  noDuplicateNodeDeclarations,
  noDuplicateEdges,
  noSelfLoop,
  noEmptyLabels,
  noOrphanNodes,
  noActivateWithoutDeactivate,
  preferExplicitParticipants,
  sequenceDuplicateParticipant,
  classDuplicateClass,
  noDuplicateMethods,
  pieDuplicateLabel,
  pieZeroValue,
  pieNoData,
  stateDuplicateState,
  stateDuplicateTransition,
  stateEmptyComposite,
  stateSelfTransition,
  erDuplicateAttribute,
  erDuplicateEntity,
  erStandaloneEntity,
  requirementDuplicateName,
  requirementDuplicateId,
  ganttDuplicateTaskId,
  ganttUndefinedDependency,
  ganttEmptySection,
  journeyEmptySection,
  journeyScoreOutOfRange,
  journeyTaskWithoutActor,
  journeyNoTasks,
  mindmapDuplicateSibling,
  mindmapNoNodes,
  mindmapDeepNesting,
  timelineEmptySection,
  timelineEmptyEvent,
  timelineNoEntries,
  gitgraphDuplicateCommitId,
  gitgraphDuplicateTag,
  gitgraphNoCommits,
  quadrantDuplicatePoint,
  quadrantNoPoints,
  quadrantMissingXAxis,
  quadrantMissingYAxis,
  quadrantDuplicateQuadrant,
  c4DuplicateId,
  c4UndefinedElementStyle,
  c4UndefinedRelationshipStyleEndpoint,
  wardleyOrphanComponent,
  wardleyNoComponents,
  wardleyMixedCoordinateScale,
  wardleyDuplicateComponent,
  eventmodelingInvalidFlow,
  kanbanDuplicateColumn,
  kanbanDuplicateTaskId,
  kanbanEmptyColumn,
  kanbanNoColumns,
  vennNonPositiveSize,
  vennSingleSet,
  vennSelfUnion,
  treeviewNoNodes,
  treeviewDuplicateSibling,
  ishikawaNoCauses,
  ishikawaEmptyCategory,
  ishikawaDeepNesting,
  ishikawaDuplicateSibling,
  clickTargetNotFound,
  zenumlLateAlias,
  zenumlEmptyGroup,
  zenumlRedeclaredParticipant,
  zenumlParticipantInTwoGroups,
  embeddedConfigIgnored,
  yamlFoldedLineBreak,
  agentflowNodeSharesFlowId,
  requireAccTitle,
  lowContrastStyle,
  directionTextDropsLine,
  unclosedAccDescr,
  trailingCommentDrawn,
  stateTruncatedText,
  ganttIgnoredExclude,
  keywordCaseIgnored,
  sequenceLinkLabelCut,
  nodeInTwoContainers,
  undefinedTarget,
  ganttDateFormatReplaced,
  settingReplaced,
  radarMinAboveMax,
  blockLabelledEdgeStart,
  blankTextTakesLine,
  directionIgnored,
  repeatedOption,
  styleReplaced,
  redeclarationIgnored,
  blockDuplicateBlock,
  blockStrayNode,
  classBareName,
  journeyExtraText,
  sankeyEmptyNode,
  stateSemicolonRule,
];

/** The rules that report something missing (see `Rule.absence`). */
export const ABSENCE_RULES: ReadonlySet<string> = new Set(
  RULES.filter((rule) => rule.absence).map((rule) => rule.id),
);
