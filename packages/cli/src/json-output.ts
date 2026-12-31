import type { Diagnostic, EngineVersions } from '@mermaid-lint/core';

/**
 * The `--format json` report's types, and the package's `types` entry:
 * `import type { JsonOutput } from '@mermaid-lint/cli'`. They are public API.
 * Keep this module to types, apart from the code that writes the report, so
 * that the entry declares nothing the package cannot be imported for.
 *
 * A finding is spelled as core's `Diagnostic` spells it (`ruleId`, `column`,
 * `'warning'`), the names every adapter and the MCP tool use. Documented in
 * docs/json-output.md.
 */
export interface JsonOutput {
  /** The mermaid-lint version that wrote the report. */
  version: string;
  /** The parsers behind the verdicts; `mermaid` is the one used. */
  versions: EngineVersions;
  files: FileResult[];
  summary: {
    files: number;
    diagrams: number;
    ok: number;
    errors: number;
    warnings: number;
    types: Record<string, number>;
    /** `check` only: files fmt would reformat. */
    reformat?: number;
  };
}

/** One scanned file, including one with no diagrams or that cannot be read. */
export interface FileResult {
  path: string;
  /** `check` only: whether fmt would leave the file as it is. */
  formatted?: boolean;
  diagrams: DiagramResult[];
  /** Document-level findings: file-scope directive problems and unused file directives. */
  warnings: DiagramResult['warnings'];
}

/** One Mermaid diagram. Every line is a line in the file. */
export interface DiagramResult {
  line: number;
  column: number;
  type: string;
  ok: boolean;
  error?: {
    message: string;
    line?: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    code?: string;
    suggestion?: string;
    fixable?: boolean;
  };
  warnings: Array<
    Pick<
      Diagnostic,
      'ruleId' | 'message' | 'line' | 'column' | 'severity' | 'related'
    >
  >;
}

export type { Diagnostic, EngineVersions };
