// Registers the Node host; must stay the first import.
import './src/host-node.js';

export type {
  FindConfigOptions,
  LoadedConfig,
  MermaidLintConfig,
} from './src/config.js';
export {
  findConfig,
  JavaScriptConfigError,
  loadConfig,
  validateConfig,
} from './src/config.js';
export type { DiagramTypeInfo } from './src/diagram-types.js';
export {
  DIAGRAM_TYPE_INFO,
  getDiagramTypeInfo,
  isKnownDiagramType,
} from './src/diagram-types.js';
export type { DiscoverOptions } from './src/discover.js';
export { ChangedFilesError, discoverFiles } from './src/discover.js';
export type { EngineVersions } from './src/engine-versions.js';
export { getEngineVersions } from './src/engine-versions.js';
export type { Block, ExtractOptions } from './src/extract.js';
export { bodyLineToFileLine, extractMermaidBlocks } from './src/extract.js';
export type { FenceMarker } from './src/fences.js';
export {
  ALL_FENCE_MARKERS,
  DIAGRAM_FILE_EXTENSIONS,
  isDiagramFile,
  isFenceMarker,
} from './src/fences.js';
export type { BlockFixOptions, FixOptions } from './src/fix.js';
export { FIXABLE_RULE_IDS, fixBlockBody, fixText } from './src/fix.js';
export { fixAndFormat } from './src/fix-and-format.js';
export type {
  FormatChange,
  FormatOptions,
  FormatReport,
  FormatSkip,
  FormatSkipReason,
} from './src/format.js';
export {
  FMT_OFF_DIRECTIVE,
  FORMAT_SKIP_REASONS,
  formatBlockBody,
  formatText,
  formatTextWithReport,
} from './src/format.js';
export { diffLines, type LineEdit } from './src/line-diff.js';
export type {
  LintFilesOptions,
  MermaidBlockResult,
} from './src/lint-files.js';
export {
  collectMermaidBlocks,
  lintMermaidFiles,
  selectFailures,
} from './src/lint-files.js';
export type {
  Diagnostic,
  DiagnosticRelated,
  DocumentLintResult,
  LineFix,
  LintOptions,
  Severity,
} from './src/markdown-adapter.js';
export {
  blockToDiagnostics,
  lineFixes,
  lintDocument,
  lintDocumentSync,
  lintMarkdown,
  withRelated,
} from './src/markdown-adapter.js';
export {
  coversMermaidWarnings,
  mermaidWarningDefault,
} from './src/mermaid-backend.js';
export type {
  LoadedMermaid,
  MermaidHandle,
  MermaidLike,
  MermaidSetting,
  MermaidSource,
} from './src/mermaid-source.js';
export {
  installedMermaid,
  isMermaidSetting,
  loadMermaid,
  MermaidSourceError,
  mermaidSource,
  preloadMermaid,
} from './src/mermaid-source.js';
export type {
  EmittedSeverity,
  MermaidWarningId,
  RemovedRule,
  ResolvedRules,
  RuleDocsScope,
  RuleExample,
  RuleGroup,
  RuleId,
  RuleSeverity,
  RulesConfig,
} from './src/rules.js';
export {
  ALL_RULE_IDS,
  effectiveRules,
  explainRule,
  isMermaidWarningId,
  isRuleId,
  isRuleSeverity,
  REMOVED_RULES,
  RULE_DEFAULTS,
  RULE_GROUPS,
  removedRuleMessage,
  removedRulesIn,
  resolveRules,
  ruleDocsUrl,
} from './src/rules.js';
export { checkSemantics } from './src/semantic/index.js';
export type {
  Directive,
  DirectiveKind,
  DirectiveProblem,
  SuppressionIndex,
} from './src/suppress.js';
export {
  buildSuppressionIndex,
  parseBodyDirectives,
  parseFileDirectives,
  RULE_IDS_EXCLUDED_FROM_ALL,
  SYNTAX_RULE_ID,
} from './src/suppress.js';
export { detectDiagramType } from './src/type-detect.js';
export type {
  SemanticRelated,
  SemanticWarning,
  ValidateOptions,
  ValidationError,
  ValidationResult,
} from './src/validate.js';
export { validateBlock, validateWithMermaidJS } from './src/validate.js';
