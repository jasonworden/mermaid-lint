import { describe, expect, it } from 'vitest';
import {
  DEMO_SOURCES,
  buildDemoExample,
  buildDemoExamples,
} from '../src/home/demo-examples.js';

describe('home page demo examples', () => {
  it('each shows a finding on one line and a fix that changes only that line', async () => {
    const examples = await buildDemoExamples();
    expect(examples.map((e) => e.id)).toEqual(DEMO_SOURCES.map((s) => s.id));
    for (const example of examples) {
      expect(example.broken.findings, example.id).toHaveLength(1);
      const [finding] = example.broken.findings;
      expect(finding.location).toBe(
        `README.md:${finding.line}:${finding.location.split(':')[2]}`,
      );
      expect(example.fixed.changedLines, example.id).toEqual([finding.line]);
      expect(example.fixed.lines).toHaveLength(example.broken.lines.length);
      expect(example.fixed.diagram).not.toContain('```');
    }
  });

  it('marks what --fix repairs, and uses the hand fix for the rest', async () => {
    const byId = Object.fromEntries(
      (await buildDemoExamples()).map((e) => [e.id, e]),
    );
    expect(byId.arrow.fixable).toBe(true);
    expect(byId.arrow.broken.findings[0].suggestion).toBe(
      '  Lint -->|broken| Fix[Fix the diagram]',
    );
    expect(byId.colon.fixable).toBe(true);
    expect(byId.pie.fixable).toBe(false);
    expect(byId.pie.fixed.lines).toContain('  "Quotes" : 30');
  });

  it('rejects an example that is not broken', async () => {
    await expect(
      buildDemoExample({
        id: 'fine',
        label: 'Fine',
        markdown: '```mermaid\nflowchart LR\n  A --> B\n```\n',
      }),
    ).rejects.toThrow('no finding');
  });

  it('rejects an example whose fix still fails', async () => {
    await expect(
      buildDemoExample({
        id: 'bad',
        label: 'Bad',
        markdown: '```mermaid\npie\n  "A" 1\n```\n',
        fixedByHand: '```mermaid\npie\n  "A" 1\n  "B" : 2\n```\n',
      }),
    ).rejects.toThrow('still fails');
  });
});
