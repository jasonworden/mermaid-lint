// The shape of `--format json`: every field the report can carry, and its
// type. Scripts read this report, so a field that goes away or changes type
// breaks them without any other test noticing.
//
// If this fails, the report's shape changed. A field removed, renamed or
// retyped is a breaking change: `!` in the pull request's title and a
// `## Breaking changes` section (see CONTRIBUTING.md). A field added is not;
// add it here and to docs/json-output.md.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './cli-helpers.js';

/** Every `path: type` in `value`; array items share one path, `[]`. */
function shape(value: unknown, path: string, into: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    into.add(`${path}: array`);
    for (const item of value) shape(item, `${path}[]`, into);
  } else if (value !== null && typeof value === 'object') {
    into.add(`${path}: object`);
    for (const [key, item] of Object.entries(value)) {
      // The histogram's keys are diagram types, not fields.
      const name = path === 'summary.types' ? '*' : key;
      shape(item, path === '' ? name : `${path}.${name}`, into);
    }
  } else {
    into.add(`${path}: ${value === null ? 'null' : typeof value}`);
  }
  return into;
}

const fence = (body: string) => `\`\`\`mermaid\n${body}\`\`\`\n`;

describe('--format json', () => {
  it('carries these fields, of these types', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-shape-'));
    writeFileSync(
      join(dir, '.mermaidlintrc.json'),
      JSON.stringify({ rules: { 'no-experimental': 'off' } }),
    );
    writeFileSync(
      join(dir, 'doc.md'),
      [
        // A file directive that suppresses nothing: a document-level finding.
        '<!-- mermaid-lint-disable-file self-loop -->\n',
        // Parses, with a finding of our own.
        fence('flowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n'),
        // A syntax error `--fix` can correct: `suggestion` and `fixable`.
        fence('sequenceDiagram\n  Alice->>Bob hello there\n'),
        // A syntax error with a range: `endLine` and `endColumn`.
        fence('flowchart XX\n  A --> B\n'),
        // A mermaid warning with a related location.
        fence('venn-beta\n  set A\n  set B\n  set A\n'),
      ].join('\n'),
    );
    const r = run(['--format', 'json', 'doc.md'], dir);
    expect(r.status).toBe(1);

    // In the report's own order, for reading beside docs/json-output.md.
    const expected = [
      'files: array',
      'files[]: object',
      'files[].path: string',
      'files[].diagrams: array',
      'files[].diagrams[]: object',
      'files[].diagrams[].line: number',
      'files[].diagrams[].column: number',
      'files[].diagrams[].type: string',
      'files[].diagrams[].ok: boolean',
      'files[].diagrams[].error: object',
      'files[].diagrams[].error.message: string',
      'files[].diagrams[].error.line: number',
      'files[].diagrams[].error.column: number',
      'files[].diagrams[].error.endLine: number',
      'files[].diagrams[].error.endColumn: number',
      'files[].diagrams[].error.code: string',
      'files[].diagrams[].error.suggestion: string',
      'files[].diagrams[].error.fixable: boolean',
      'files[].diagrams[].warnings: array',
      'files[].diagrams[].warnings[]: object',
      'files[].diagrams[].warnings[].ruleId: string',
      'files[].diagrams[].warnings[].message: string',
      'files[].diagrams[].warnings[].line: number',
      'files[].diagrams[].warnings[].column: number',
      'files[].diagrams[].warnings[].severity: string',
      'files[].diagrams[].warnings[].related: array',
      'files[].diagrams[].warnings[].related[]: object',
      'files[].diagrams[].warnings[].related[].line: number',
      'files[].diagrams[].warnings[].related[].column: number',
      'files[].diagrams[].warnings[].related[].message: string',
      'files[].warnings: array',
      'files[].warnings[]: object',
      'files[].warnings[].ruleId: string',
      'files[].warnings[].message: string',
      'files[].warnings[].line: number',
      'files[].warnings[].column: number',
      'files[].warnings[].severity: string',
      'summary: object',
      'summary.files: number',
      'summary.diagrams: number',
      'summary.ok: number',
      'summary.errors: number',
      'summary.warnings: number',
      'summary.types: object',
      'summary.types.*: number',
      'version: string',
      'versions: object',
      'versions.core: string',
      'versions.mermaid: string',
    ];
    const found = shape(JSON.parse(r.stdout), '', new Set());
    found.delete(': object');
    expect([...found].sort()).toEqual([...expected].sort());
  });
});
