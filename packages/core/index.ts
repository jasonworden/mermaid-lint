// Registers the Node host; must stay the first import.
import './src/host-node.js';
export { bodyLineToFileLine, extractMermaidBlocks } from './src/extract.js';
export type { Block, ExtractOptions } from './src/extract.js';
export {
  ALL_FENCE_MARKERS,
  DIAGRAM_FILE_EXTENSIONS,
  isDiagramFile,
  isFenceMarker,
} from './src/fences.js';
export type { FenceMarker } from './src/fences.js';
export { validateBlock, validateWithMermaidJS } from './src/validate.js';
export type {
  ValidateOptions,
  ValidationResult,
  ValidationError,
  SemanticRelated,
  SemanticWarning,
} from './src/validate.js';
export { checkSemantics } from './src/semantic/index.js';
export {
  coversMermaidWarnings,
  mermaidWarningDefault,
} from './src/mermaid-backend.js';
export {
  ALL_RULE_IDS,
  REMOVED_RULES,
  RULE_DEFAULTS,
  RULE_GROUPS,
  effectiveRules,
  explainRule,
  isMermaidWarningId,
  isRuleId,
  isRuleSeverity,
  removedRuleMessage,
  removedRulesIn,
  resolveRules,
  ruleDocsUrl,
} from './src/rules.js';
export type {
  EmittedSeverity,
  ResolvedRules,
  MermaidWarningId,
  RemovedRule,
  RuleDocsScope,
  RuleExample,
  RuleGroup,
  RuleId,
  RuleSeverity,
  RulesConfig,
} from './src/rules.js';
export {
  blockToDiagnostics,
  lintDocument,
  lineFixes,
  lintDocumentSync,
  lintMarkdown,
  withRelated,
} from './src/markdown-adapter.js';
export type {
  Diagnostic,
  DiagnosticRelated,
  DocumentLintResult,
  LineFix,
  LintOptions,
  Severity,
} from './src/markdown-adapter.js';
export { ChangedFilesError, discoverFiles } from './src/discover.js';
export type { DiscoverOptions } from './src/discover.js';
export {
  collectMermaidBlocks,
  lintMermaidFiles,
  selectFailures,
} from './src/lint-files.js';
export type {
  LintFilesOptions,
  MermaidBlockResult,
} from './src/lint-files.js';
export { detectDiagramType } from './src/type-detect.js';
export {
  DIAGRAM_TYPE_INFO,
  getDiagramTypeInfo,
  isKnownDiagramType,
} from './src/diagram-types.js';
export type { DiagramTypeInfo } from './src/diagram-types.js';
export {
  MermaidSourceError,
  installedMermaid,
  isMermaidSetting,
  loadMermaid,
  mermaidSource,
  preloadMermaid,
} from './src/mermaid-source.js';
export type {
  LoadedMermaid,
  MermaidHandle,
  MermaidLike,
  MermaidSetting,
  MermaidSource,
} from './src/mermaid-source.js';
export { getEngineVersions } from './src/engine-versions.js';
export type { EngineVersions } from './src/engine-versions.js';
export {
  JavaScriptConfigError,
  findConfig,
  loadConfig,
  validateConfig,
} from './src/config.js';
export type {
  FindConfigOptions,
  LoadedConfig,
  MermaidLintConfig,
} from './src/config.js';
export { FIXABLE_RULE_IDS, fixBlockBody, fixText } from './src/fix.js';
export type { BlockFixOptions, FixOptions } from './src/fix.js';
export { fixAndFormat } from './src/fix-and-format.js';
export { type LineEdit, diffLines } from './src/line-diff.js';
export {
  FMT_OFF_DIRECTIVE,
  FORMAT_SKIP_REASONS,
  formatBlockBody,
  formatText,
  formatTextWithReport,
} from './src/format.js';
export type {
  FormatChange,
  FormatOptions,
  FormatReport,
  FormatSkip,
  FormatSkipReason,
} from './src/format.js';
export {
  RULE_IDS_EXCLUDED_FROM_ALL,
  SYNTAX_RULE_ID,
  buildSuppressionIndex,
  parseBodyDirectives,
  parseFileDirectives,
} from './src/suppress.js';
export type {
  Directive,
  DirectiveKind,
  DirectiveProblem,
  SuppressionIndex,
} from './src/suppress.js';
