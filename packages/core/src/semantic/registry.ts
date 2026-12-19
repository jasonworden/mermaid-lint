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
import { blockLabelledEdgeStart, blockNoBlocks } from './rules/block.js';
import {
  c4DuplicateId,
  c4UndefinedElementStyle,
  c4UndefinedRelationshipEndpoint,
  c4UndefinedRelationshipStyleEndpoint,
} from './rules/c4.js';
import { classDuplicateClass, noDuplicateMethods } from './rules/class.js';
import { embeddedConfigIgnored } from './rules/embedded.js';
import {
  erDuplicateAttribute,
  erDuplicateEntity,
  erStandaloneEntity,
} from './rules/er.js';
import {
  eventmodelingInvalidFlow,
  eventmodelingUndefinedFrame,
} from './rules/eventmodeling.js';
import {
  agentflowNodeSharesFlowId,
  duplicateIds,
  noDuplicateEdges,
  noDuplicateNodeDeclarations,
  noEmptyLabels,
  noOrphanNodes,
  noSelfLoop,
  nodeInTwoContainers,
} from './rules/flowchart.js';
import {
  ganttDateFormatReplaced,
  ganttDuplicateTaskId,
  ganttEmptySection,
  ganttIgnoredExclude,
  ganttUndefinedDependency,
} from './rules/gantt.js';
import {
  clickTargetNotFound,
  directionTextDropsLine,
  frontmatterMustBeFirst,
  keywordCaseIgnored,
  noExperimental,
  preferFlowchart,
  requireDirection,
  settingReplaced,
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
  quadrantColorWithoutHash,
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
import { railroadDuplicateRule } from './rules/railroad.js';
import {
  requirementDuplicateId,
  requirementDuplicateName,
  requirementUndefinedReference,
} from './rules/requirement.js';
import {
  sankeyDuplicateLink,
  sankeyNonPositiveValue,
  sankeySelfLoop,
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
  vennDuplicateSet,
  vennDuplicateUnion,
  vennNoSets,
  vennNonPositiveSize,
  vennSelfUnion,
  vennSingleSet,
} from './rules/venn.js';
import {
  wardleyDuplicateComponent,
  wardleyMixedCoordinateScale,
  wardleyNoComponents,
  wardleyOrphanComponent,
  wardleyUndefinedComponent,
} from './rules/wardley.js';
import {
  xychartMissingXAxis,
  xychartMissingYAxis,
  xychartNoSeries,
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
  frontmatterMustBeFirst,
  preferFlowchart,
  requireDirection,
  noExperimental,
  xychartMissingXAxis,
  xychartMissingYAxis,
  xychartNoSeries,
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
  sankeySelfLoop,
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
  requirementUndefinedReference,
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
  c4UndefinedRelationshipEndpoint,
  c4UndefinedElementStyle,
  c4UndefinedRelationshipStyleEndpoint,
  wardleyUndefinedComponent,
  wardleyOrphanComponent,
  wardleyNoComponents,
  wardleyMixedCoordinateScale,
  wardleyDuplicateComponent,
  eventmodelingUndefinedFrame,
  eventmodelingInvalidFlow,
  kanbanDuplicateColumn,
  kanbanDuplicateTaskId,
  kanbanEmptyColumn,
  kanbanNoColumns,
  vennDuplicateSet,
  vennNonPositiveSize,
  vennSingleSet,
  vennSelfUnion,
  vennNoSets,
  vennDuplicateUnion,
  treeviewNoNodes,
  treeviewDuplicateSibling,
  ishikawaNoCauses,
  ishikawaEmptyCategory,
  ishikawaDeepNesting,
  ishikawaDuplicateSibling,
  clickTargetNotFound,
  railroadDuplicateRule,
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
  quadrantColorWithoutHash,
];
