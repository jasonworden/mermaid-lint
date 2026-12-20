import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  type Diagnostic,
  type EngineVersions,
  type FenceMarker,
  type MermaidMajor,
  type ResolvedRules,
  SYNTAX_RULE_ID,
  getEngineVersions,
} from '@mermaid-lint/core';
import type { LintCache } from './cache.js';
import { type Engine, lintContent } from './lint-file.js';
import {
  type SarifFileInput,
  type SarifReadError,
  buildSarif,
} from './sarif.js';
import type { StdinEntry } from './setup.js';

/**
 * The lint run's machine-readable reports, `--format json` and `--format
 * sarif`, which `check` reuses so the two commands cannot disagree about a
 * finding.
 */

/**
 * The major of the mermaid `engine` validates with: 12 for a project's legacy
 * mermaid 12, else 13.
 */
export function mermaidMajor(engine: Engine): MermaidMajor {
  return getEngineVersions(engine.mermaid).mermaid.startsWith('12.') ? 12 : 13;
}

/**
 * `check`'s layout check of one document, as `fmt --check` makes it:
 * whether fmt would leave it as it is, and if not, the first line it would
 * change. `path` decides how the text is read, as for the lint.
 */
export type LayoutCheck = (
  path: string,
  text: string,
) => { formatted: true } | { formatted: false; line: number };

/** What a lint run and `check` pass a machine-readable report beyond the files. */
export interface RunOptions {
  stdinEntry?: StdinEntry;
  cache?: LintCache;
  /** `check`'s layout check; absent in the lint run. */
  layout?: LayoutCheck;
  /**
   * The exit code when a file cannot be read: `1` in the lint run, where it
   * is a failure like any other, and `2` in `check`, as its text mode exits.
   */
  unreadableExitCode?: number;
}

export const { version } = createRequire(import.meta.url)(
  '../package.json',
) as {
  version: string;
};

/**
 * The `--format json` report. A finding is spelled as core's `Diagnostic`
 * spells it (`ruleId`, `column`, `'warning'`), the names every adapter and the
 * MCP tool use. Documented in docs/json-output.md.
 */
interface DiagramResult {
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
    raw?: string;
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

interface FileResult {
  path: string;
  /** `check` only: whether fmt would leave the file as it is. */
  formatted?: boolean;
  diagrams: DiagramResult[];
  /** Document-level findings: file-scope directive problems and unused file directives. */
  warnings: DiagramResult['warnings'];
}

interface JsonOutput {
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

export async function runJsonMode(
  files: string[],
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  engine: Engine,
  { stdinEntry, cache, layout, unreadableExitCode = 1 }: RunOptions = {},
): Promise<number> {
  let failures = 0;
  let totalWarnings = 0;
  let errorFindings = 0;
  let warnFindings = 0;
  let reformat = 0;
  let unreadable = 0;
  const fileResults: FileResult[] = [];

  // `lintPath` decides how the text is read (see StdinEntry); `filePath` is
  // how it is reported.
  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
    lintPath = filePath,
  ) => {
    const diagrams: DiagramResult[] = [];
    const { blocks, document } = await lintContent(
      lintPath,
      text,
      rules,
      fences,
      engine,
      fileCache,
    );
    const toWarning = (d: Diagnostic) => ({
      ruleId: d.ruleId,
      message: d.message,
      line: d.line,
      column: d.column,
      severity: d.severity,
      ...(d.related !== undefined ? { related: d.related } : {}),
    });
    for (const block of blocks) {
      const { diagnostics } = block;
      const syntaxDiag = diagnostics.find((d) => d.ruleId === SYNTAX_RULE_ID);
      const warningDiags = diagnostics.filter(
        (d) => d.ruleId !== SYNTAX_RULE_ID,
      );
      totalWarnings += warningDiags.length;
      for (const d of warningDiags) {
        if (d.severity === 'error') errorFindings++;
        else warnFindings++;
      }
      const dr: DiagramResult = {
        line: block.line,
        column: block.col,
        type: block.type,
        ok: !syntaxDiag,
        warnings: warningDiags.map(toWarning),
      };
      if (syntaxDiag) {
        failures++;
        dr.error = {
          message: syntaxDiag.message,
          line: syntaxDiag.line,
          column: syntaxDiag.column,
          endLine: syntaxDiag.endLine,
          endColumn: syntaxDiag.endColumn,
          code: syntaxDiag.code,
          raw: syntaxDiag.raw,
          suggestion: syntaxDiag.suggestion,
          fixable: syntaxDiag.fixable,
        };
      }
      diagrams.push(dr);
    }
    // Document-level findings are counted like diagram warnings: toward
    // summary.warnings, and by severity toward the exit code.
    totalWarnings += document.length;
    for (const d of document) {
      if (d.severity === 'error') errorFindings++;
      else warnFindings++;
    }
    const result: FileResult = {
      path: filePath,
      diagrams,
      warnings: document.map(toWarning),
    };
    if (layout) {
      result.formatted = layout(lintPath, text).formatted;
      if (!result.formatted) reformat++;
    }
    fileResults.push(result);
  };

  if (stdinEntry) {
    await processContent(
      stdinEntry.path,
      stdinEntry.content,
      undefined,
      stdinEntry.lintPath,
    );
  }

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      fileResults.push({
        path: file,
        diagrams: [
          {
            line: 0,
            column: 0,
            type: 'unknown',
            ok: false,
            error: { message: `cannot read file: ${msg}` },
            warnings: [],
          },
        ],
        warnings: [],
      });
      failures++;
      unreadable++;
      continue;
    }
    await processContent(file, text, cache);
  }

  const allDiagrams = fileResults.flatMap((f) => f.diagrams);

  // Derived from the emitted diagrams, not the tally: an unreadable file's
  // placeholder diagram counts as `unknown`, as it always has in this summary.
  const typeCounts: Record<string, number> = {};
  for (const d of allDiagrams) {
    typeCounts[d.type] = (typeCounts[d.type] ?? 0) + 1;
  }

  const output: JsonOutput = {
    version,
    versions: getEngineVersions(engine.mermaid),
    files: fileResults,
    summary: {
      files: fileResults.length,
      diagrams: allDiagrams.length,
      ok: allDiagrams.filter((d) => d.ok).length,
      errors: failures,
      warnings: totalWarnings,
      types: typeCounts,
      ...(layout ? { reformat } : {}),
    },
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  if (unreadable > 0) return unreadableExitCode;
  return failures > 0 ||
    errorFindings > 0 ||
    reformat > 0 ||
    (strict && warnFindings > 0)
    ? 1
    : 0;
}

export async function runSarifMode(
  files: string[],
  rules: ResolvedRules,
  strict: boolean,
  fences: readonly FenceMarker[],
  engine: Engine,
  { stdinEntry, cache, layout, unreadableExitCode = 1 }: RunOptions = {},
): Promise<number> {
  let failures = 0;
  let warnFindings = 0;
  const fileResults: SarifFileInput[] = [];
  const readErrors: SarifReadError[] = [];

  // `lintPath` decides how the text is read (see StdinEntry); `filePath` is
  // how it is reported.
  const processContent = async (
    filePath: string,
    text: string,
    fileCache?: LintCache,
    lintPath = filePath,
  ) => {
    const { blocks, document } = await lintContent(
      lintPath,
      text,
      rules,
      fences,
      engine,
      fileCache,
    );
    // Each diagram's findings, then the document-level ones, at the
    // directive's own line: the order and positions text and JSON report.
    const diagnostics: Diagnostic[] = [
      ...blocks.flatMap((b) => b.diagnostics),
      ...document,
    ];
    // Counted exactly as text/json mode does, so the exit code matches.
    for (const d of diagnostics) {
      if (d.ruleId === SYNTAX_RULE_ID || d.severity === 'error') failures++;
      else warnFindings++;
    }
    const result: SarifFileInput = { path: filePath, diagnostics };
    if (layout) {
      const check = layout(lintPath, text);
      if (!check.formatted) {
        failures++;
        result.reformatLine = check.line;
      }
    }
    fileResults.push(result);
  };

  if (stdinEntry) {
    await processContent(
      stdinEntry.path,
      stdinEntry.content,
      undefined,
      stdinEntry.lintPath,
    );
  }

  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (err: unknown) {
      failures++;
      const msg = err instanceof Error ? err.message : String(err);
      readErrors.push({ path: file, message: msg });
      continue;
    }
    await processContent(file, text, cache);
  }

  const sarif = buildSarif({
    version,
    cwd: process.cwd(),
    files: fileResults,
    readErrors,
    layoutChecked: layout !== undefined,
    major: mermaidMajor(engine),
  });
  process.stdout.write(`${JSON.stringify(sarif, null, 2)}\n`);
  if (readErrors.length > 0) return unreadableExitCode;
  return failures > 0 || (strict && warnFindings > 0) ? 1 : 0;
}
