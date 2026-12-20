import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  type MermaidMajor,
  type MermaidWarningId,
  type RuleId,
  type RuleSeverity,
  SYNTAX_RULE_ID,
  defaultSeverityOn,
  explainRule,
  ruleDocsUrl,
} from '@mermaid-lint/core';

/**
 * SARIF 2.1.0 output (`--format sarif`) for code-scanning consumers such as
 * GitHub's `upload-sarif`. Built from the same {@link Diagnostic} objects the
 * JSON formatter reads, so the two formats cannot disagree about what was
 * found or where.
 */

const REPO_URL = 'https://github.com/jasonworden/mermaid-lint';
const DOCS_URL = `${REPO_URL}/blob/main/docs`;

/**
 * The SARIF rule id for a parse failure. Core calls it `mermaid` (the id a
 * suppression directive names), which reads as the tool rather than a rule in
 * a code-scanning UI; `mermaid-syntax` matches the markdownlint rule name.
 */
export const SARIF_SYNTAX_RULE_ID = 'mermaid-syntax';

/**
 * The SARIF rule id for a file `fmt` would reformat, reported by `check`
 * only. It matches the markdownlint rule for the same finding.
 */
export const SARIF_FMT_RULE_ID = 'mermaid-format';

/** The artifact URI stdin input is reported under. */
export const STDIN_URI = 'stdin';

type Level = 'error' | 'warning';

interface SarifRule {
  id: string;
  shortDescription: { text: string };
  helpUri: string;
  defaultConfiguration: { level: Level; enabled?: false };
}

export interface SarifFileInput {
  /** The path as the CLI reports it (`<stdin>` for stdin). */
  path: string;
  diagnostics: Diagnostic[];
  /**
   * `check` only: the first line fmt would change, when it would reformat
   * the file.
   */
  reformatLine?: number;
}

export interface SarifReadError {
  path: string;
  message: string;
}

function defaultConfiguration(
  severity: RuleSeverity,
): SarifRule['defaultConfiguration'] {
  if (severity === 'off') return { level: 'warning', enabled: false };
  return { level: severity === 'error' ? 'error' : 'warning' };
}

/**
 * A rule's default severity on the mermaid major the run validated with:
 * `off` where the rule does not run on that major (`majors`: the three
 * mermaid 12 rules whose defect mermaid 13 rejects, the ZenUML rules on 12),
 * else its default there (`defaultSeverityOn`).
 */
function defaultOn(id: RuleId, major: MermaidMajor): RuleSeverity {
  const { majors } = explainRule(id);
  if (majors !== undefined && !majors.includes(major)) return 'off';
  return defaultSeverityOn(id, major);
}

const FMT_RULE: SarifRule = {
  id: SARIF_FMT_RULE_ID,
  shortDescription: {
    text: 'A file whose Mermaid diagrams mermaid-lint fmt would lay out differently',
  },
  helpUri: `${DOCS_URL}/cli.md#formatting`,
  defaultConfiguration: { level: 'error' },
};

/**
 * A rule entry for one mermaid 13 warning code a result names
 * (`mermaid/<CODE>`). The codes are mermaid's, an open set, so they are listed
 * only when they occur; each is documented by the rule `mermaid-warnings`,
 * whose default it takes.
 */
function codeRule(id: string, major: MermaidMajor): SarifRule {
  return {
    id,
    shortDescription: {
      text: `The mermaid 13 warning ${id.slice('mermaid/'.length)}, reported by the rule mermaid-warnings`,
    },
    helpUri: ruleDocsUrl(id as MermaidWarningId),
    defaultConfiguration: defaultConfiguration(
      defaultOn('mermaid-warnings', major),
    ),
  };
}

function sarifRules(
  layoutChecked: boolean,
  codes: readonly string[],
  major: MermaidMajor,
): SarifRule[] {
  return [
    {
      id: SARIF_SYNTAX_RULE_ID,
      shortDescription: {
        text: 'A Mermaid diagram that mermaid.js fails to parse; it does not render',
      },
      helpUri: `${DOCS_URL}/error-messages.md`,
      defaultConfiguration: { level: 'error' },
    },
    ...ALL_RULE_IDS.map((id): SarifRule => {
      const { description, docsUrl } = explainRule(id);
      return {
        id,
        shortDescription: { text: description },
        helpUri: docsUrl,
        // The default on the major the run validated with: a rule that is
        // `off` by default there (`frontmatter-must-be-first` on 13), or
        // does not run there (`xychart-no-series` on 13), is disabled.
        defaultConfiguration: defaultConfiguration(defaultOn(id, major)),
      };
    }),
    ...codes.map((id) => codeRule(id, major)),
    ...(layoutChecked ? [FMT_RULE] : []),
  ];
}

function realpathOr(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * A path as a URI reference relative to `cwd`: forward slashes on every
 * platform, each segment percent-encoded. Both ends are resolved through
 * symlinks first — macOS's `/var` → `/private/var` would otherwise turn a file
 * beside the cwd into a long `../` climb. A path with no relative form (another
 * Windows drive) falls back to an absolute `file:` URI.
 */
export function artifactUri(path: string, cwd: string): string {
  if (path === '<stdin>') return STDIN_URI;
  const abs = realpathOr(resolve(cwd, path));
  const rel = relative(realpathOr(cwd), abs);
  if (isAbsolute(rel)) return pathToFileURL(abs).href;
  return rel.split(sep).map(encodeURIComponent).join('/');
}

/** Build a SARIF 2.1.0 log with a single run. */
export function buildSarif(opts: {
  version: string;
  cwd: string;
  files: SarifFileInput[];
  readErrors: SarifReadError[];
  /** `check`: list the fmt rule, and report files fmt would reformat. */
  layoutChecked?: boolean;
  /**
   * The major of the mermaid the run validated with, which decides each
   * rule's default configuration. Defaults to 13, the bundled copy's.
   */
  major?: MermaidMajor;
}): object {
  const codes = [
    ...new Set(
      opts.files.flatMap((f) =>
        f.diagnostics
          .map((d) => d.ruleId)
          .filter((id) => id.startsWith('mermaid/')),
      ),
    ),
  ].sort();
  const rules = sarifRules(
    opts.layoutChecked ?? false,
    codes,
    opts.major ?? 13,
  );
  const ruleIndex = new Map(rules.map((r, i) => [r.id, i]));

  const results = opts.files.flatMap(({ path, diagnostics, reformatLine }) => {
    const uri = artifactUri(path, opts.cwd);
    const findings = diagnostics.map((d) => {
      const syntax = d.ruleId === SYNTAX_RULE_ID;
      const ruleId = syntax ? SARIF_SYNTAX_RULE_ID : d.ruleId;
      const index = ruleIndex.get(ruleId);
      const properties: Record<string, unknown> = {};
      if (d.code !== undefined) properties.code = d.code;
      if (d.raw !== undefined) properties.raw = d.raw;
      if (d.suggestion !== undefined) properties.suggestion = d.suggestion;
      if (d.fixable !== undefined) properties.fixable = d.fixable;
      return {
        ruleId,
        ...(index !== undefined ? { ruleIndex: index } : {}),
        level: syntax || d.severity === 'error' ? 'error' : 'warning',
        message: { text: d.message },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: {
                startLine: Math.max(1, d.line),
                startColumn: Math.max(1, d.column),
                ...(d.endLine !== undefined && d.endColumn !== undefined
                  ? { endLine: d.endLine, endColumn: d.endColumn }
                  : {}),
              },
            },
          },
        ],
        ...(d.related !== undefined
          ? {
              relatedLocations: d.related.map((r) => ({
                physicalLocation: {
                  artifactLocation: { uri },
                  region: {
                    startLine: Math.max(1, r.line),
                    startColumn: Math.max(1, r.column),
                  },
                },
                message: { text: r.message },
              })),
            }
          : {}),
        ...(Object.keys(properties).length > 0 ? { properties } : {}),
      };
    });
    if (reformatLine === undefined) return findings;
    return [
      ...findings,
      {
        ruleId: SARIF_FMT_RULE_ID,
        ruleIndex: ruleIndex.get(SARIF_FMT_RULE_ID),
        level: 'error',
        message: {
          text: 'mermaid-lint fmt would reformat this file; run mermaid-lint fix (or mermaid-lint fmt) to lay it out',
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: { startLine: Math.max(1, reformatLine), startColumn: 1 },
            },
          },
        ],
      },
    ];
  });

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'mermaid-lint',
            version: opts.version,
            informationUri: REPO_URL,
            rules,
          },
        },
        invocations: [
          {
            executionSuccessful: opts.readErrors.length === 0,
            ...(opts.readErrors.length > 0
              ? {
                  toolExecutionNotifications: opts.readErrors.map((e) => ({
                    level: 'error',
                    message: { text: `cannot read file: ${e.message}` },
                    locations: [
                      {
                        physicalLocation: {
                          artifactLocation: {
                            uri: artifactUri(e.path, opts.cwd),
                          },
                        },
                      },
                    ],
                  })),
                }
              : {}),
          },
        ],
        columnKind: 'utf16CodeUnits',
        results,
      },
    ],
  };
}
