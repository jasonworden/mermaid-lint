// The browser entry: `@mermaid-lint/core/browser`.
//
// The same functions as the Node entry, for text already in memory. Nothing
// here reads a file: there is no config loading, file discovery or project
// `mermaid`, and `click-target-not-found` reports nothing.
//
// Registers the browser host; must stay the first import.
import './src/host-browser.js';

export type { MermaidLintConfig } from './src/config.js';
export { validateConfig } from './src/config-validate.js';
export type { Block, ExtractOptions } from './src/extract.js';
export { bodyLineToFileLine, extractMermaidBlocks } from './src/extract.js';
export type { FenceMarker } from './src/fences.js';
export {
  ALL_FENCE_MARKERS,
  DIAGRAM_FILE_EXTENSIONS,
  isDiagramFile,
  isFenceMarker,
} from './src/fences.js';
export { fixBlockBody, fixText } from './src/fix.js';
export type * from './src/fix-and-format.js';
export { fixAndFormat } from './src/fix-and-format.js';
export type * from './src/format.js';
export {
  formatBlockBody,
  formatText,
  formatTextWithReport,
} from './src/format.js';
export type * from './src/markdown-adapter.js';
export {
  blockToDiagnostics,
  lintDocument,
  lintMarkdown,
} from './src/markdown-adapter.js';
export { MermaidSourceError } from './src/mermaid-types.js';
export type * from './src/rules.js';
export {
  explainRule,
  isMermaidWarningId,
  RULE_DEFAULTS,
  RULE_GROUPS,
  resolveRules,
} from './src/rules.js';
export type {
  SemanticRelated,
  SemanticWarning,
  ValidationError,
} from './src/validate.js';
