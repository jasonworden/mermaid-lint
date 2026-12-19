import { lintDocument, resolveRules } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import { summarizeDocument } from '../src/lint-file.js';
import {
  type Tally,
  addFile,
  createTally,
  formatRollup,
  shouldShowDoctorHint,
} from '../src/stats.js';

const rules = resolveRules({});

async function tallyOf(files: Record<string, string>): Promise<Tally> {
  const t = createTally();
  for (const [path, text] of Object.entries(files)) {
    const result = await lintDocument(path, text, {}, rules);
    addFile(t, path, summarizeDocument(path, text, result));
  }
  return t;
}

const fence = (body: string) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;

function withRules(
  errors: Record<string, number>,
  warnings: Record<string, number> = {},
): Tally {
  const t = createTally();
  t.errorsByRule = errors;
  t.warningsByRule = warnings;
  return t;
}

describe('addFile', () => {
  it('counts diagrams, types, files with diagrams', async () => {
    const t = await tallyOf({
      'a.md': `${fence('flowchart LR\n  A --> B')}\n${fence('flowchart TD\n  C --> D')}`,
      'b.md': 'just prose\n',
    });
    expect(t.diagrams).toBe(2);
    expect(t.types.flowchart).toBe(2);
    expect(t.filesScanned).toBe(2);
    expect(t.filesWithDiagrams).toBe(1);
    expect(t.diagramsByFile).toEqual({ 'a.md': 2 });
  });

  it('remembers the first file each type appears in', async () => {
    const t = await tallyOf({
      'a.md': fence('flowchart LR\n  A --> B'),
      'b.md': `${fence('flowchart LR\n  A --> B')}\n${fence('sequenceDiagram\n  A->>B: hi')}`,
    });
    expect(t.firstPathByType).toEqual({
      flowchart: 'a.md',
      sequenceDiagram: 'b.md',
    });
  });

  it('picks the largest diagram by body lines, first wins ties', async () => {
    const t = await tallyOf({
      'a.md': fence('flowchart LR\n  A --> B'),
      'b.md': fence('flowchart LR\n  A --> B\n  B --> C\n  C --> D'),
      'c.md': fence('flowchart LR\n  A --> B\n  B --> C\n  C --> D'),
    });
    expect(t.largest).toMatchObject({ path: 'b.md', lines: 4, line: 1 });
  });

  it('buckets parse errors under mermaid and warnings by rule', async () => {
    const t = await tallyOf({
      'bad.md': fence('flowchart LR\n  A -->|broken'),
      'warn.md': fence('flowchart LR\n  A --> A'),
    });
    expect(t.errorsByRule.mermaid).toBe(1);
    expect(t.warningsByRule['no-self-loop']).toBe(1);
  });

  it('counts suppressions and stale across block and document scope', async () => {
    const t = await tallyOf({
      'a.md': `<!-- mermaid-lint-disable-file duplicate-ids: y -->\n\n${fence('flowchart LR\n  %% mermaid-lint-disable-next-line no-self-loop: x\n  A --> B')}`,
    });
    expect(t.suppressions).toBe(2);
    expect(t.stale).toBe(2);
    expect(t.suppressionsByRule).toEqual({
      'no-self-loop': 1,
      'duplicate-ids': 1,
    });
  });

  it('counts a file directive in a diagram-less file once', async () => {
    const t = await tallyOf({
      'a.md': '<!-- mermaid-lint-disable-file duplicate-ids: y -->\n\nprose\n',
    });
    expect(t.suppressions).toBe(1);
    expect(t.suppressionsByRule).toEqual({ 'duplicate-ids': 1 });
  });

  it('counts an unknown rule id toward the total but not by rule', async () => {
    const t = await tallyOf({
      'a.md': `<!-- mermaid-lint-disable-file duplicat-ids: typo -->\n\n${fence('flowchart LR\n  %% mermaid-lint-disable-next-line no-self-loop, nope: x\n  A --> A')}`,
    });
    expect(t.suppressions).toBe(2);
    expect(t.suppressionsByRule).toEqual({ 'no-self-loop': 1 });
  });

  it('counts a directive naming a mermaid warning code by that code', async () => {
    const t = await tallyOf({
      'a.md': fence(
        'flowchart LR\n  A --> B\n  %% mermaid-lint-disable-next-line mermaid/STYLE_UNKNOWN_NODE: x\n  style ghost fill:#cfc',
      ),
    });
    expect(t.suppressionsByRule).toEqual({ 'mermaid/STYLE_UNKNOWN_NODE': 1 });
    expect(t.warningsByRule).not.toHaveProperty(['mermaid/STYLE_UNKNOWN_NODE']);
  });

  it('counts a file directive once however many blocks the file has', async () => {
    const t = await tallyOf({
      'a.md': `<!-- mermaid-lint-disable-file duplicate-ids: y -->\n\n${fence('flowchart LR\n  A --> B')}\n${fence('flowchart LR\n  C --> D')}`,
    });
    expect(t.suppressionsByRule['duplicate-ids']).toBe(1);
  });

  it('treats .mmd as one whole-file diagram', async () => {
    const text = 'flowchart LR\n  A --> B\n  B --> C';
    const t = await tallyOf({ 'x.mmd': text });
    expect(t.diagrams).toBe(1);
    expect(t.largest?.lines).toBe(text.split('\n').length);
  });
});

describe('formatRollup', () => {
  it('is null for zero or one rule', () => {
    expect(formatRollup(withRules({}))).toBeNull();
    expect(formatRollup(withRules({}, { a: 5 }))).toBeNull();
  });

  it('lists two rules', () => {
    expect(formatRollup(withRules({}, { a: 3, b: 1 }))).toBe(
      '  most common: a ×3, b ×1',
    );
  });

  it('truncates past three rules with an ellipsis', () => {
    expect(formatRollup(withRules({}, { a: 4, b: 3, c: 2, d: 1 }))).toBe(
      '  most common: a ×4, b ×3, c ×2, …',
    );
  });

  it('breaks ties by rule id ascending and merges errors with warnings', () => {
    expect(formatRollup(withRules({ b: 1 }, { a: 1, c: 1 }))).toBe(
      '  most common: a ×1, b ×1, c ×1',
    );
    expect(formatRollup(withRules({ a: 1 }, { a: 2, b: 2 }))).toBe(
      '  most common: a ×3, b ×2',
    );
  });
});

describe('shouldShowDoctorHint', () => {
  const base = {
    isTTY: true,
    quiet: false,
    ci: undefined,
    diagrams: 1,
    fix: false,
  };
  it('is true only when interactive with diagrams and no --quiet/--fix/CI', () => {
    expect(shouldShowDoctorHint(base)).toBe(true);
    expect(shouldShowDoctorHint({ ...base, isTTY: false })).toBe(false);
    expect(shouldShowDoctorHint({ ...base, quiet: true })).toBe(false);
    expect(shouldShowDoctorHint({ ...base, ci: 'true' })).toBe(false);
    expect(shouldShowDoctorHint({ ...base, diagrams: 0 })).toBe(false);
    expect(shouldShowDoctorHint({ ...base, fix: true })).toBe(false);
  });
  it('treats an empty CI as unset', () => {
    expect(shouldShowDoctorHint({ ...base, ci: '' })).toBe(true);
  });
});
