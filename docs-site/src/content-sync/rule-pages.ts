import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALL_RULE_IDS,
  type Diagnostic,
  RULE_GROUPS,
  type ResolvedRules,
  type RuleId,
  defaultSeverityOn,
  explainRule,
  lintDocument,
  overlappingMermaidWarnings,
  resolveRules,
  validateWithMermaidJS,
} from '@mermaid-lint/core';

const REPO = 'https://github.com/jasonworden/mermaid-lint';

/** A page the sync writes that has no Markdown source in the repo. */
export interface GeneratedPage {
  /** No leading or trailing slash, e.g. 'rules/duplicate-ids'. */
  slug: string;
  title: string;
  /** Plain text for the page's meta description. */
  description: string;
  /** Repo-relative path of the file to edit to change the page. */
  source: string;
  /** Markdown, without frontmatter. */
  body: string;
}

/**
 * Above the incorrect example's diagram. True whether the drawing is merely
 * wrong or is Mermaid's error graphic: a few diagrams parse and then fail in
 * the renderer.
 */
const DRAWS = 'Mermaid parses this without an error. This is what it draws:';

/** The name the examples are linted under, and shown with. */
const EXAMPLE_FILE = 'example.mmd';

/**
 * Every rule off but one, at its default severity on mermaid 13, which lints
 * the examples (`warn` when that is `off`), so an example's output shows this
 * rule's findings and no others. Configured through `resolveRules`, as a
 * user's `rules` would turn the rule on. Core's rule-examples.test.ts runs the
 * examples the same way.
 */
function onlyRule(ruleId: RuleId): ResolvedRules {
  const severity = defaultSeverityOn(ruleId, 13);
  return resolveRules({
    rules: Object.fromEntries(
      ALL_RULE_IDS.map((id) => [
        id,
        id !== ruleId ? 'off' : severity === 'off' ? 'warn' : severity,
      ]),
    ),
  });
}

/** One finding as `mermaid-lint` prints it, without color. */
function reportLine(d: Diagnostic): string {
  return `${EXAMPLE_FILE}:${d.line}:${d.column}: ${d.severity}: ${d.ruleId}: ${d.message}`;
}

/**
 * Every rule off but `mermaid-warnings`, at its default: what the bundled
 * mermaid 13 reports of its own for an example, by default.
 */
function onlyMermaidWarnings(): ResolvedRules {
  return resolveRules({
    rules: Object.fromEntries(
      ALL_RULE_IDS.filter((id) => id !== 'mermaid-warnings').map((id) => [
        id,
        'off',
      ]),
    ),
  });
}

/**
 * What `mermaid-lint` prints for `source` with only `ruleId` on, or under
 * `rules`. The source is linted as a real file, because
 * `click-target-not-found` resolves its targets beside the linted file and
 * stays quiet when that file is not on disk.
 */
export async function exampleOutput(
  ruleId: RuleId,
  source: string,
  rules: ResolvedRules = onlyRule(ruleId),
): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-rule-page-'));
  try {
    const path = join(dir, EXAMPLE_FILE);
    writeFileSync(path, `${source}\n`);
    const { blocks, document } = await lintDocument(
      path,
      `${source}\n`,
      {},
      rules,
    );
    return [...blocks.flatMap((b) => b.diagnostics), ...document]
      .sort((a, b) => a.line - b.line || a.column - b.column)
      .map(reportLine)
      .join('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A fence long enough to hold `text`, whatever backtick runs it contains. */
function fence(lang: string, text: string): string {
  const longest = Math.max(
    2,
    ...[...text.matchAll(/`+/g)].map((run) => run[0].length),
  );
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

/** The source as a code block and, when mermaid.js accepts it, the diagram. */
async function example(source: string, rendersAs: string): Promise<string> {
  const code = fence(`mmd title="${EXAMPLE_FILE}"`, source);
  if (!(await validateWithMermaidJS(source)).ok) return code;
  return `${code}\n\n${rendersAs}\n\n${fence('mermaid', source)}`;
}

/**
 * The files that hold a group's rules and their tests. Most groups are a
 * diagram type's module under `semantic/rules/`; two are not.
 */
const GROUP_SOURCES: Readonly<Record<string, { rule: string; tests: string }>> =
  {
    suppressions: {
      rule: 'packages/core/src/suppress.ts',
      tests: 'packages/core/test/suppress.test.ts',
    },
    // `mermaid-warnings` reports what mermaid 13 returns; its logic lives in
    // the mermaid 13 backend, not in a semantic rule module.
    mermaid: {
      rule: 'packages/core/src/validate13.ts',
      tests: 'packages/core/test/validate13.test.ts',
    },
  };

function sourceFiles(groupId: string): { rule: string; tests: string } {
  return (
    GROUP_SOURCES[groupId] ?? {
      rule: `packages/core/src/semantic/rules/${groupId}.ts`,
      tests: `packages/core/test/semantic/${groupId}.test.ts`,
    }
  );
}

/** The page for one rule, at `rules/<ruleId>`. */
export async function rulePage(ruleId: RuleId): Promise<GeneratedPage> {
  const {
    defaultSeverity,
    docsScope,
    description,
    examples,
    majors,
    offByDefaultOn,
  } = explainRule(ruleId);
  const group = RULE_GROUPS.find((g) => g.ruleIds.includes(ruleId));
  if (!group) throw new Error(`rule "${ruleId}" is in no group`);
  const output = await exampleOutput(ruleId, examples.incorrect);
  // The examples are linted with the bundled mermaid 13, where a rule for
  // mermaid 12 alone does not run: the page says so and shows what 13 reports.
  const mermaid12Only = majors !== undefined && !majors.includes(13);
  if (output === '' && !mermaid12Only) {
    throw new Error(`rule "${ruleId}" does not report its incorrect example`);
  }
  const files = sourceFiles(group.id);
  // Off by default on the bundled mermaid 13 though not on 12: the page says
  // both, and how to turn it on.
  const offOn13 = defaultSeverity !== 'off' && offByDefaultOn?.includes(13);
  const enabled =
    defaultSeverityOn(ruleId, 13) === 'off' ? 'warn' : defaultSeverity;
  // Off by default on 13 because mermaid 13 reports the defect itself: the
  // page shows what the bundled mermaid reports by default, and names the
  // codes that report it.
  const codes = offOn13 ? overlappingMermaidWarnings(ruleId) : [];
  const codeList = codes.map((c) => `\`${c}\``).join(', ');
  let byMermaid = '';
  if (codes.length > 0) {
    const fromMermaid = await exampleOutput(
      ruleId,
      examples.incorrect,
      onlyMermaidWarnings(),
    );
    const shown = [...fromMermaid.matchAll(/: (mermaid\/[A-Z][A-Z0-9_]*): /g)];
    if (
      shown.length === 0 ||
      shown.some(([, id]) => !(codes as readonly string[]).includes(id))
    ) {
      throw new Error(
        `rule "${ruleId}" is off on mermaid 13, but mermaid's ${codeList} do not report its incorrect example`,
      );
    }
    byMermaid = `With the bundled mermaid 13 this rule is off by default: mermaid reports the defect itself, and \`mermaid-lint\` reports it under mermaid's code (see [\`mermaid-warnings\`](/rules/mermaid-warnings/)):\n\n${fence('text', fromMermaid)}\n\n`;
  }
  const reported = mermaid12Only
    ? `This rule runs only when \`mermaid-lint\` lints with a project's mermaid 12 (see [mermaid 13](/docs/configuration/mermaid-13/#semantic-rules)). With the bundled mermaid 13, \`mermaid-lint\` reports ${output === '' ? 'nothing: mermaid 13 draws this diagram as written.' : `the syntax error alone:\n\n${fence('text', output)}`}`
    : `${byMermaid}\`mermaid-lint\` reports${defaultSeverity === 'off' || offOn13 ? `, with the rule set to \`${enabled}\`` : ''}:\n\n${fence('text', output)}`;
  const turnOn = `Turn it on in your [config](/docs/configuration/) with \`"warn"\` or \`"error"\`:\n\n${fence('json', `{\n  "rules": {\n    "${ruleId}": "warn"\n  }\n}`)}`;
  const configure =
    defaultSeverity === 'off'
      ? `This rule is off by default. ${turnOn}`
      : codes.length > 0
        ? `This rule is off by default with the bundled mermaid 13, where mermaid reports the defect itself as ${codeList}, and \`${defaultSeverity}\` by default when \`mermaid-lint\` lints with a project's mermaid 12 (see [mermaid 13](/docs/configuration/mermaid-13/#rules-mermaid-13-reports-in-their-place)). A config entry or suppression directive naming this rule does not affect mermaid's findings; name the code instead. ${turnOn}\n\nTurned on, it reports in place of mermaid's warning on each line it reports, so the defect is still reported once.`
        : offOn13
          ? `This rule is off by default with the bundled mermaid 13, and \`${defaultSeverity}\` by default when \`mermaid-lint\` lints with a project's mermaid 12 (see [mermaid 13](/docs/configuration/mermaid-13/#semantic-rules)). ${turnOn}`
          : `It is \`${defaultSeverity}\` by default. Change that in your [config](/docs/configuration/) with \`"off"\`, \`"warn"\` or \`"error"\`:\n\n${fence('json', `{\n  "rules": {\n    "${ruleId}": "off"\n  }\n}`)}`;
  const suppress =
    group.id === 'suppressions'
      ? ''
      : `\n\nTo silence one finding and keep the rule on, put a [suppression directive](/rules/#suppressions) above the line, with a reason:\n\n${fence('text', `%% mermaid-lint-disable-next-line ${ruleId}: <reason>`)}`;
  // `mermaid-warnings` reports each mermaid code under its own id, which a
  // config or a directive names to act on that code alone.
  const code =
    ruleId === 'mermaid-warnings'
      ? output.match(/: (mermaid\/[A-Z][A-Z0-9_]*): /)?.[1]
      : undefined;
  if (ruleId === 'mermaid-warnings' && code === undefined) {
    throw new Error('mermaid-warnings reports no mermaid/<CODE> id');
  }
  const perCode =
    code === undefined
      ? ''
      : `\n\nEach finding's id is \`mermaid/\` and mermaid's own code (\`${code}\` above), so one code can be set apart from the rest. Its own setting wins over \`mermaid-warnings\` either way: a code set to \`"warn"\` is reported while the rule is \`"off"\`.\n\n${fence('json', `{\n  "rules": {\n    "${code}": "off"\n  }\n}`)}\n\nA directive naming the code silences that code alone, and one naming \`mermaid-warnings\` every code:\n\n${fence('text', `%% mermaid-lint-disable-next-line ${code}: <reason>`)}\n\nmarkdownlint and the ESLint plugin have a fixed list of rules, so there every code is reported by \`mermaid-warnings\`, with the code before its message, and no setting turns one code off; a directive naming the code still does.`;

  const body = `[← All rules](/rules/#rule-reference)

| Default | Applies to | Group |
|---|---|---|
| ${offOn13 ? `\`off\` (\`${defaultSeverity}\` on mermaid 12)` : `\`${defaultSeverity}\``} | ${docsScope} | [${group.title}](/rules/${group.id}/) |

${description}.

## Incorrect

${await example(examples.incorrect, DRAWS)}

${reported}

## Correct

${await example(examples.correct, 'The fixed diagram:')}

## Configure

${configure}${suppress}${perCode}

## See also

- \`mermaid-lint explain ${ruleId}\` prints this rule's summary and examples in a terminal.
- [All ${group.title} rules](/rules/${group.id}/), and [all rules](/rules/#rule-reference) by diagram type.
- The rule's [source](${REPO}/blob/main/${files.rule}) and [tests](${REPO}/blob/main/${files.tests}).
`;

  return {
    slug: `rules/${ruleId}`,
    title: ruleId,
    description: `${description.replaceAll('`', '')}.`,
    source: `packages/core/src/rule-examples/${group.id}.ts`,
    body,
  };
}

/** One page per rule, in `ALL_RULE_IDS` order. */
export async function rulePages(): Promise<GeneratedPage[]> {
  const pages: GeneratedPage[] = [];
  // One at a time: each lint can load mermaid.js's parser for a diagram type.
  for (const ruleId of ALL_RULE_IDS) pages.push(await rulePage(ruleId));
  return pages;
}
