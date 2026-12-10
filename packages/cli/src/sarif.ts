import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  type RuleSeverity,
  SYNTAX_RULE_ID,
  explainRule,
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

function sarifRules(): SarifRule[] {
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
      const { defaultSeverity, description } = explainRule(id);
      return {
        id,
        shortDescription: { text: description },
        helpUri: `${DOCS_URL}/semantic-rules.md#rule-reference`,
        defaultConfiguration: defaultConfiguration(defaultSeverity),
      };
    }),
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
}): object {
  const rules = sarifRules();
  const ruleIndex = new Map(rules.map((r, i) => [r.id, i]));

  const results = opts.files.flatMap(({ path, diagnostics }) => {
    const uri = artifactUri(path, opts.cwd);
    return diagnostics.map((d) => {
      const syntax = d.ruleId === SYNTAX_RULE_ID;
      const ruleId = syntax ? SARIF_SYNTAX_RULE_ID : d.ruleId;
      const index = ruleIndex.get(ruleId);
      const properties: Record<string, unknown> = {};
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
              },
            },
          },
        ],
        ...(Object.keys(properties).length > 0 ? { properties } : {}),
      };
    });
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
