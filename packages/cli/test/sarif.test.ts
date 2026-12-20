import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ALL_RULE_IDS } from '@mermaid-lint/core';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';

const BIN = resolve(import.meta.dirname, '../dist/cli.js');
const { version } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
) as { version: string };

function run(args: string[], cwd: string, input?: string) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    input,
  });
}

/**
 * The official OASIS SARIF 2.1.0 schema (errata01), vendored so the test never
 * touches the network. It is a draft-04 schema; Ajv 8 speaks draft-07+, and the
 * only draft-04-ism the file uses is its top-level `id` / `$schema`, so those
 * two keys are dropped before compiling. Formats are not asserted by Ajv (that
 * needs ajv-formats); the URI shape is checked directly below instead.
 */
const validateSarif = (() => {
  const {
    $schema: _s,
    id: _id,
    ...schema
  } = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, 'fixtures/sarif-schema-2.1.0.json'),
      'utf8',
    ),
  );
  const ajv = new Ajv({ strict: false, validateFormats: false });
  return ajv.compile(schema);
})();

function expectValidSarif(stdout: string) {
  const sarif = JSON.parse(stdout);
  const ok = validateSarif(sarif);
  expect(validateSarif.errors ?? []).toEqual([]);
  expect(ok).toBe(true);
  return sarif;
}

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'mermaid-lint-sarif-'));
}

const SYNTAX = '```mermaid\nflowchart LR\n  A -->|broken\n```\n';
// `graph` → prefer-flowchart, a warn-severity rule that still parses.
const WARNING = '```mermaid\ngraph LR\n  A-->B\n```\n';

describe('--format sarif', () => {
  it('emits schema-valid SARIF 2.1.0 for a syntax error and a semantic warning', () => {
    const tmp = tmpDir();
    mkdirSync(join(tmp, 'docs'));
    writeFileSync(join(tmp, 'docs', 'bad.md'), SYNTAX);
    writeFileSync(join(tmp, 'warn.md'), WARNING);
    const r = run(
      ['--format', 'sarif', join(tmp, 'docs', 'bad.md'), join(tmp, 'warn.md')],
      tmp,
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toBe('');
    const sarif = expectValidSarif(r.stdout);

    // Normalize the one value that moves with every release, and leave the
    // rule catalog to its own test below so adding a rule doesn't churn this.
    const driver = sarif.runs[0].tool.driver;
    expect(driver.version).toBe(version);
    driver.version = '<version>';
    driver.rules = '<rules>';
    expect(sarif).toMatchSnapshot();
  });

  it('describes the tool and lists mermaid-syntax plus every semantic rule', () => {
    const tmp = tmpDir();
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    const r = run(['--format', 'sarif', join(tmp, 'ok.md')], tmp);
    expect(r.status).toBe(0);
    const sarif = expectValidSarif(r.stdout);
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs).toHaveLength(1);
    const { driver } = sarif.runs[0].tool;
    expect(driver.name).toBe('mermaid-lint');
    expect(driver.version).toBe(version);
    expect(driver.informationUri).toBe(
      'https://github.com/jasonworden/mermaid-lint',
    );
    const ids = driver.rules.map((rule: { id: string }) => rule.id);
    expect(ids).toEqual(['mermaid-syntax', ...ALL_RULE_IDS]);
    // The syntax rule links to the error-message guide; every semantic rule
    // links to its own page on the docs site.
    expect(driver.rules[0].helpUri).toBe(
      'https://github.com/jasonworden/mermaid-lint/blob/main/docs/error-messages.md',
    );
    for (const rule of driver.rules.slice(1)) {
      expect(rule.helpUri).toBe(`https://mermaidlint.com/rules/${rule.id}/`);
    }
    for (const rule of driver.rules) {
      expect(rule.shortDescription.text).not.toBe('');
    }
    const config = (id: string) =>
      driver.rules.find((rule: { id: string }) => rule.id === id)
        .defaultConfiguration;
    expect(config('duplicate-ids')).toEqual({ level: 'error' });
    expect(config('no-orphan-nodes')).toEqual({
      level: 'warning',
      enabled: false,
    });
    // A removed rule is not listed.
    expect(ids).not.toContain('xychart-no-series');
    expect(ids).not.toContain('frontmatter-must-be-first');
    expect(config('zenuml-late-alias')).toEqual({ level: 'warning' });
    expect(sarif.runs[0].results).toEqual([]);
  });

  it('lists a rule for each mermaid warning code a result names, documented by mermaid-warnings', () => {
    const tmp = tmpDir();
    writeFileSync(
      join(tmp, 'warn.md'),
      '```mermaid\nflowchart LR\n  A --> B\n  style ghost fill:#cfc\n  %% mermaid-lint-disable-next-line require-acc-title: a test\n```\n\n```mermaid\npie\n  accTitle: P\n  "a" : 1\n  %% mermaid-lint-disable-next-line pie-duplicate-label: a test\n  "a" : 2\n```\n',
    );
    const r = run(['--format', 'sarif', join(tmp, 'warn.md')], tmp);
    const sarif = expectValidSarif(r.stdout);
    const { results } = sarif.runs[0];
    const { rules } = sarif.runs[0].tool.driver;
    const codes = results
      .map((res: { ruleId: string }) => res.ruleId)
      .filter((id: string) => id.startsWith('mermaid/'))
      .sort();
    expect(codes).toEqual([
      'mermaid/PIE_DUPLICATE_SLICE',
      'mermaid/STYLE_UNKNOWN_NODE',
    ]);
    const ids = rules.map((rule: { id: string }) => rule.id);
    expect(ids).toEqual(['mermaid-syntax', ...ALL_RULE_IDS, ...codes]);
    for (const res of results) {
      expect(rules[res.ruleIndex].id).toBe(res.ruleId);
    }
    for (const code of codes) {
      expect(rules[ids.indexOf(code)]).toEqual({
        id: code,
        shortDescription: {
          text: `The mermaid 13 warning ${code.slice('mermaid/'.length)}, reported by the rule mermaid-warnings`,
        },
        helpUri: 'https://mermaidlint.com/rules/mermaid-warnings/',
        defaultConfiguration: { level: 'warning' },
      });
    }
  });

  // Two codes are errors by default (core's `mermaidWarningDefault`), as
  // the rules they replaced were; their rule entries must say so.
  it("gives a code's rule entry that code's own default level", () => {
    const tmp = tmpDir();
    writeFileSync(
      join(tmp, 'venn.md'),
      '```mermaid\nvenn-beta\n  title Empty\n```\n\n```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n',
    );
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      '{"rules":{"no-experimental":"off","require-acc-title":"off"}}',
    );
    const r = run(['--format', 'sarif', join(tmp, 'venn.md')], tmp);
    const sarif = expectValidSarif(r.stdout);
    const { results } = sarif.runs[0];
    const { rules } = sarif.runs[0].tool.driver;
    const level = (id: string) =>
      rules.find((rule: { id: string }) => rule.id === id)
        ?.defaultConfiguration;
    expect(level('mermaid/VENN_EMPTY')).toEqual({ level: 'error' });
    expect(level('mermaid/VENN_DUPLICATE')).toEqual({ level: 'warning' });
    // Each result's own level agrees with its rule's default here, since
    // the config sets neither code.
    for (const id of ['mermaid/VENN_EMPTY', 'mermaid/VENN_DUPLICATE']) {
      const result = results.find(
        (res: { ruleId: string }) => res.ruleId === id,
      );
      expect(result?.level, id).toBe(level(id)?.level);
    }
  });

  it('gives a result with related locations schema-valid relatedLocations', () => {
    const tmp = tmpDir();
    // A repeated venn set: the finding at body line 4 (file line 5), first
    // declared at body line 2 (file line 3).
    writeFileSync(
      join(tmp, 'venn.md'),
      '```mermaid\nvenn-beta\n  set A\n  set B\n  set A\n```\n',
    );
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      '{"rules":{"no-experimental":"off","require-acc-title":"off"}}',
    );
    const r = run(['--format', 'sarif', join(tmp, 'venn.md')], tmp);
    const sarif = expectValidSarif(r.stdout);
    const [result] = sarif.runs[0].results;
    expect(result.ruleId).toBe('mermaid/VENN_DUPLICATE');
    expect(result.locations[0].physicalLocation.region).toEqual({
      startLine: 5,
      startColumn: 3,
    });
    expect(result.relatedLocations).toEqual([
      {
        physicalLocation: {
          artifactLocation: { uri: 'venn.md' },
          region: { startLine: 3, startColumn: 3 },
        },
        message: { text: 'First declared here: `set A`.' },
      },
    ]);
  });

  it('maps a syntax error to an error-level mermaid-syntax result at its 1-based position', () => {
    const tmp = tmpDir();
    writeFileSync(join(tmp, 'bad.md'), SYNTAX);
    const r = run(['--format', 'sarif', join(tmp, 'bad.md')], tmp);
    expect(r.status).toBe(1);
    const sarif = expectValidSarif(r.stdout);
    const json = JSON.parse(
      run(['--format', 'json', join(tmp, 'bad.md')], tmp).stdout,
    );
    const { error } = json.files[0].diagrams[0];
    const [result] = sarif.runs[0].results;
    expect(result.ruleId).toBe('mermaid-syntax');
    expect(result.level).toBe('error');
    expect(result.message.text).toBe(error.message);
    const { artifactLocation, region } = result.locations[0].physicalLocation;
    expect(artifactLocation.uri).toBe('bad.md');
    expect(region.startLine).toBe(error.line);
    expect(region.startColumn).toBe(error.column);
    expect(region.startLine).toBeGreaterThanOrEqual(1);
    expect(region.startColumn).toBeGreaterThanOrEqual(1);
  });

  it('maps semantic severity onto level: warn → warning, error → error', () => {
    const tmp = tmpDir();
    writeFileSync(join(tmp, 'warn.md'), WARNING);
    writeFileSync(
      join(tmp, 'dup.md'),
      '```mermaid\nflowchart LR\n  A[Start] --> B\n  A[Begin] --> C\n```\n',
    );
    const r = run(
      ['--format', 'sarif', join(tmp, 'warn.md'), join(tmp, 'dup.md')],
      tmp,
    );
    expect(r.status).toBe(1);
    const sarif = expectValidSarif(r.stdout);
    const byRule = Object.fromEntries(
      sarif.runs[0].results.map((res: { ruleId: string }) => [res.ruleId, res]),
    );
    expect(byRule['prefer-flowchart'].level).toBe('warning');
    expect(byRule['duplicate-ids'].level).toBe('error');
    expect(
      byRule['duplicate-ids'].locations[0].physicalLocation.region.startLine,
    ).toBe(4);
    // ruleIndex points back into driver.rules.
    const { rules } = sarif.runs[0].tool.driver;
    for (const res of sarif.runs[0].results) {
      expect(rules[res.ruleIndex].id).toBe(res.ruleId);
    }
  });

  it('reports document-level findings at the directive, and counts them toward the exit code', () => {
    const tmp = tmpDir();
    // A file-scope directive that suppresses nothing: a document-level
    // suppression-unused finding, owned by no diagram.
    writeFileSync(
      join(tmp, 'stale.md'),
      `# Stale\n\n<!-- mermaid-lint-disable-file duplicate-ids: stale -->\n\n${'```mermaid\nflowchart LR\n  A --> B\n```\n'}`,
    );
    const r = run(['--format', 'sarif', 'stale.md'], tmp);
    expect(r.status).toBe(0);
    const sarif = expectValidSarif(r.stdout);
    const { results, tool } = sarif.runs[0];
    expect(results).toHaveLength(1);
    const [result] = results;
    expect(result.ruleId).toBe('suppression-unused');
    expect(tool.driver.rules[result.ruleIndex].id).toBe('suppression-unused');
    expect(result.level).toBe('warning');
    expect(result.locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: 'stale.md' },
      region: { startLine: 3, startColumn: 1 },
    });
    expect(run(['--format', 'sarif', '--strict', 'stale.md'], tmp).status).toBe(
      1,
    );
  });

  it('keeps the text/json exit codes: warnings alone exit 0, --strict makes them exit 1', () => {
    const tmp = tmpDir();
    writeFileSync(join(tmp, 'warn.md'), WARNING);
    expect(run(['--format', 'sarif', join(tmp, 'warn.md')], tmp).status).toBe(
      0,
    );
    expect(
      run(['--format', 'sarif', '--strict', join(tmp, 'warn.md')], tmp).status,
    ).toBe(1);
  });

  it('writes artifact URIs relative to the cwd, with forward slashes and percent-encoding', () => {
    const tmp = tmpDir();
    mkdirSync(join(tmp, 'my docs'));
    writeFileSync(join(tmp, 'my docs', 'a#1.md'), SYNTAX);
    const r = run(['--format', 'sarif', join('my docs', 'a#1.md')], tmp);
    const sarif = expectValidSarif(r.stdout);
    const { uri } =
      sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation;
    expect(uri).toBe('my%20docs/a%231.md');
    expect(uri).not.toContain('\\');
  });

  it('gives stdin input the artifact URI "stdin"', () => {
    const r = run(['-', '--format', 'sarif'], '.', SYNTAX);
    expect(r.status).toBe(1);
    const sarif = expectValidSarif(r.stdout);
    const [result] = sarif.runs[0].results;
    expect(result.locations[0].physicalLocation.artifactLocation.uri).toBe(
      'stdin',
    );
    expect(result.ruleId).toBe('mermaid-syntax');
  });

  it('accepts --format=sarif and format: "sarif" in config', () => {
    const tmp = tmpDir();
    writeFileSync(
      join(tmp, 'ok.md'),
      '```mermaid\nflowchart LR\n  A-->B\n```\n',
    );
    expectValidSarif(run(['--format=sarif', join(tmp, 'ok.md')], tmp).stdout);
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ format: 'sarif' }),
    );
    expectValidSarif(run([join(tmp, 'ok.md')], tmp).stdout);
  });

  it('rejects an unknown format and names sarif among the choices', () => {
    const r = run(['--format', 'xml'], '.');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--format must be text, json, or sarif');
    const tmp = tmpDir();
    writeFileSync(
      join(tmp, '.mermaidlintrc.json'),
      JSON.stringify({ format: 'xml' }),
    );
    const c = run([], tmp);
    expect(c.status).toBe(2);
    expect(c.stderr).toContain('"text", "json", or "sarif"');
  });

  describe('check --format sarif', () => {
    const MESSY = 'flowchart TD\nsubgraph S\nA --> B\nend\n';
    const CLEAN = 'flowchart LR\n    A --> B\n';

    it('adds a schema-valid mermaid-format result at the first changed line', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-check-sarif-'));
      writeFileSync(join(dir, 'a.mmd'), MESSY);
      writeFileSync(join(dir, 'b.mmd'), CLEAN);
      const r = run(['check', '--format', 'sarif', 'a.mmd', 'b.mmd'], dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toBe('');
      const sarif = expectValidSarif(r.stdout);
      const [runLog] = sarif.runs;
      const rules = runLog.tool.driver.rules.map((x: { id: string }) => x.id);
      expect(rules).toContain('mermaid-format');
      expect(runLog.results).toHaveLength(1);
      const [result] = runLog.results;
      expect(result.ruleId).toBe('mermaid-format');
      expect(result.level).toBe('error');
      expect(rules[result.ruleIndex]).toBe('mermaid-format');
      expect(result.locations[0].physicalLocation).toEqual({
        artifactLocation: { uri: 'a.mmd' },
        region: { startLine: 2, startColumn: 1 },
      });
    });

    it('keeps the lint results, and exits 0 when all is valid and formatted', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-check-sarif-'));
      writeFileSync(join(dir, 'b.mmd'), CLEAN);
      const r = run(['check', '--format', 'sarif', 'b.mmd'], dir);
      expect(r.status).toBe(0);
      expect(expectValidSarif(r.stdout).runs[0].results).toEqual([]);

      writeFileSync(join(dir, 'bad.mmd'), 'flowchart LR\n    A -> B\n');
      const bad = run(['check', '--format', 'sarif', 'bad.mmd'], dir);
      expect(bad.status).toBe(1);
      const results = expectValidSarif(bad.stdout).runs[0].results;
      expect(results.map((x: { ruleId: string }) => x.ruleId)).toEqual([
        'mermaid-syntax',
      ]);
    });

    it('lists no mermaid-format rule in the lint run', () => {
      const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-check-sarif-'));
      writeFileSync(join(dir, 'a.mmd'), MESSY);
      const r = run(['--format', 'sarif', 'a.mmd'], dir);
      const rules = JSON.parse(r.stdout).runs[0].tool.driver.rules.map(
        (x: { id: string }) => x.id,
      );
      expect(rules).not.toContain('mermaid-format');
    });
  });
});
