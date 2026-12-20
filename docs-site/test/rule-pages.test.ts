import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALL_RULE_IDS, REMOVED_RULES, explainRule } from '@mermaid-lint/core';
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

  it("links every page's source and tests to files that exist", async () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const blob = 'https://github.com/jasonworden/mermaid-lint/blob/main/';
    for (const page of await rulePages()) {
      const links = [
        ...page.body.matchAll(/\[(source|tests)\]\(([^)]+)\)/g),
      ].map(([, label, url]) => ({ label, url }));
      expect(
        links.map((l) => l.label),
        page.slug,
      ).toEqual(['source', 'tests']);
      for (const { url } of links) {
        expect(url.startsWith(blob), url).toBe(true);
        const file = url.slice(blob.length);
        expect(existsSync(`${root}${file}`), `${page.slug}: ${file}`).toBe(
          true,
        );
      }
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
    expect(body).toContain('| [Flowchart](/rules/flowchart/) |');
    expect(source).toBe('packages/core/src/rule-examples/flowchart.ts');
  });

  it("shows mermaid-warnings' output under the code's own id, and how to set one code", async () => {
    const { body } = await rulePage('mermaid-warnings');
    expect(body).toMatch(
      /```text\nexample\.mmd:\d+:\d+: warning: mermaid\/STYLE_UNKNOWN_NODE: Style applied/,
    );
    expect(body).not.toContain('(STYLE_UNKNOWN_NODE)');
    expect(body).toContain('"mermaid/STYLE_UNKNOWN_NODE": "off"');
    expect(body).toContain(
      '%% mermaid-lint-disable-next-line mermaid/STYLE_UNKNOWN_NODE: <reason>',
    );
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

  // A rule that is off by default is run turned on, and the page says so.
  it('says when a rule is off by default, and runs it turned on', async () => {
    const { body } = await rulePage('no-orphan-nodes');
    expect(body).toContain('| `off` |');
    expect(body).toContain('reports, with the rule set to `warn`:');
    expect(body).toMatch(/example\.mmd:\d+:\d+: warning: no-orphan-nodes: /);
    expect(body).toContain('This rule is off by default.');
    expect(body).toContain('"no-orphan-nodes": "warn"');

    const on = (await rulePage('no-self-loop')).body;
    expect(on).not.toContain('off by default');
    expect(on).not.toContain('with the rule set to');
  });

  it('names no mermaid major on any page', async () => {
    for (const page of await rulePages()) {
      expect(page.body, page.slug).not.toMatch(
        /on mermaid 1[23]\)|runs only when|bundled mermaid 13/,
      );
    }
  });

  it('writes no page for a removed rule', async () => {
    const slugs = (await rulePages()).map((page) => page.slug);
    for (const ruleId of Object.keys(REMOVED_RULES)) {
      expect(slugs, ruleId).not.toContain(`rules/${ruleId}`);
    }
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
