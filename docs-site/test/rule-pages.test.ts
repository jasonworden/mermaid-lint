import { ALL_RULE_IDS, explainRule } from '@mermaid-lint/core';
import { describe, expect, it } from 'vitest';
import {
  exampleOutput,
  rulePage,
  rulePages,
} from '../src/content-sync/rule-pages';

describe('rule pages', () => {
  it('generates one page per rule, at rules/<id>', async () => {
    const pages = await rulePages();
    expect(pages.map((page) => page.slug)).toEqual(
      ALL_RULE_IDS.map((ruleId) => `rules/${ruleId}`),
    );
    for (const page of pages) {
      expect(page.title).toBe(page.slug.slice('rules/'.length));
      expect(page.description).not.toContain('`');
    }
  });

  it("shows both examples, the linter's output and the rule's summary", async () => {
    const { body, source } = await rulePage('duplicate-ids');
    const { examples, description } = explainRule('duplicate-ids');

    expect(body).toContain(`${description}.`);
    expect(body).toContain(
      `## Incorrect\n\n\`\`\`mmd title="example.mmd"\n${examples.incorrect}\n\`\`\``,
    );
    expect(body).toContain(
      `## Correct\n\n\`\`\`mmd title="example.mmd"\n${examples.correct}\n\`\`\``,
    );
    // Rendered too: mermaid.js accepts both, which is why the rule exists.
    expect(body).toContain(`\`\`\`mermaid\n${examples.incorrect}\n\`\`\``);
    expect(body).toContain(`\`\`\`mermaid\n${examples.correct}\n\`\`\``);
    expect(body).toMatch(
      /```text\nexample\.mmd:\d+:\d+: error: duplicate-ids: /,
    );
    expect(body.startsWith('[← All rules](/rules/#rule-reference)\n')).toBe(
      true,
    );
    expect(body).toContain('| Flowchart |');
    expect(source).toBe('packages/core/src/rule-examples/flowchart.ts');
  });

  it('prints findings as mermaid-lint does, in position order', async () => {
    const { examples } = explainRule('pie-zero-value');
    const output = await exampleOutput('pie-zero-value', examples.incorrect);
    expect(output).toMatch(/^example\.mmd:\d+:\d+: warning: pie-zero-value: /);
    expect(await exampleOutput('pie-zero-value', examples.correct)).toBe('');
  });

  it('runs a rule that is off by default at warn, and says how to turn it on', async () => {
    const { body } = await rulePage('require-acc-title');
    expect(body).toContain('This rule is off by default.');
    expect(body).toContain('"require-acc-title": "warn"');
    expect(body).toMatch(/example\.mmd:\d+:\d+: warning: require-acc-title: /);
  });

  it('offers no suppression directive for the rules about directives', async () => {
    expect((await rulePage('suppression-unused')).body).not.toContain(
      'mermaid-lint-disable-next-line suppression-unused',
    );
    expect((await rulePage('no-self-loop')).body).toContain(
      '%% mermaid-lint-disable-next-line no-self-loop: <reason>',
    );
  });
});
