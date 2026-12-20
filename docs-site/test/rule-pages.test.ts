import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

  // The examples are linted with the bundled mermaid 13. A rule for mermaid 12
  // alone reports nothing of its own there, and the page says what 13 does
  // instead.
  it('says when a rule runs on mermaid 12 alone, and what 13 reports', async () => {
    const rejected = (await rulePage('sankey-self-loop')).body;
    expect(rejected).toContain('reports the syntax error alone:');
    expect(rejected).toMatch(/```text\nexample\.mmd:\d+:\d+: error: mermaid: /);
    expect(rejected).not.toContain('warning: sankey-self-loop');

    expect((await rulePage('no-self-loop')).body).not.toContain(
      'runs only when',
    );
  });

  // frontmatter-must-be-first is off by default on the bundled mermaid 13
  // alone: the page runs it turned on, and says both defaults.
  it('says when a rule is off by default on mermaid 13 alone, and runs it turned on', async () => {
    const { body } = await rulePage('frontmatter-must-be-first');
    expect(body).toContain('| `off` (`error` on mermaid 12) |');
    expect(body).toContain('reports, with the rule set to `warn`:');
    expect(body).toMatch(
      /example\.mmd:2:1: warning: frontmatter-must-be-first: frontmatter is not the first thing in the diagram; mermaid 13 reads it/,
    );
    expect(body).toContain(
      'This rule is off by default with the bundled mermaid 13, and `error` by default',
    );
    expect(body).toContain('"frontmatter-must-be-first": "warn"');
    expect(body).not.toContain('runs only when');
  });

  // venn-no-sets is off by default on mermaid 13, which reports a venn with
  // no set itself (VENN_EMPTY): the page shows mermaid's finding first, then
  // the rule's, and names the code.
  it('shows what mermaid 13 reports for a rule it reports in its place', async () => {
    const { body } = await rulePage('venn-no-sets');
    expect(body).toContain('| `off` (`error` on mermaid 12) |');
    expect(body).toMatch(
      /this rule is off by default: mermaid reports the defect itself[\s\S]*```text\nexample\.mmd:\d+:\d+: error: mermaid\/VENN_EMPTY: /,
    );
    expect(body).toContain('reports, with the rule set to `warn`:');
    expect(body).toMatch(/warning: venn-no-sets: /);
    expect(body).toContain(
      'where mermaid reports the defect itself as `mermaid/VENN_EMPTY`',
    );
    expect(body).toContain('"venn-no-sets": "warn"');
    // frontmatter-must-be-first is no defect on 13, so no code is named.
    expect((await rulePage('frontmatter-must-be-first')).body).not.toContain(
      'mermaid reports the defect itself',
    );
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
