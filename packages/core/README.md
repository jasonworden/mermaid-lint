# @mermaid-lint/core

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

Core extraction, validation, and discovery utilities for [mermaid-lint](https://github.com/jasonworden/mermaid-lint) — the engine that finds Mermaid diagrams in Markdown (and `.mmd`) files, validates them, and reports diagnostics.

ESM-only. Requires **Node >= 22.12**.

## Install

```sh
npm install @mermaid-lint/core
```

## Public API

### Extraction

| Symbol | Signature | Description |
| --- | --- | --- |
| `extractMermaidBlocks` | `(path, text, options?) => Block[]` | Extract every Mermaid block from a Markdown document, or the whole file as one diagram when `path` ends in `.mmd`. |
| `Block` | `interface` | An extracted diagram: `{ path, line, col, body, type, fileDirectives? }`. |
| `ExtractOptions` | `interface` | `{ fences?: FenceMarker[] }` — which fence markers to recognize. |

### Validation

| Symbol | Signature | Description |
| --- | --- | --- |
| `validateBlock` | `(block, rules?, index?) => Promise<ValidationResult>` | Validate a `Block` end to end: structural checks, semantic warnings (at the given per-rule severities), fast Rust parser with a mermaid.js fallback. `index` is an optional pre-built `SuppressionIndex` (built from `block` when omitted) so callers that already have one (e.g. `blockToDiagnostics`) don't rebuild it. |
| `validateWithMermaidJS` | `(body) => Promise<{ ok: true } \| { ok: false; error: ValidationError }>` | Validate raw diagram source with the bundled mermaid.js parser, mermaid 13 (authoritative). |
| `ValidationResult` | `type` | `{ ok: true; warnings } \| { ok: false; error; warnings }`. |
| `ValidationError` | `interface` | `{ message, line?, col? }`. |
| `checkSemantics` | `(block, rules?, index?, major?) => SemanticWarning[]` | Run the semantic rule set (self-loops, duplicate ids, orphan nodes, sequence/class checks, …) at the given per-rule severities; skips rules resolved to `off`. Same optional pre-built `index` as `validateBlock`. `major` is the mermaid that validates the block (13 by default): a rule for mermaid 12 alone is skipped on 13. |
| `SemanticWarning` | `interface` | `{ rule, message, line?, col?, severity }`. `rule` is a rule id, or a mermaid 13 warning code (`mermaid/<CODE>`, see `isMermaidWarningId`) for a finding of `mermaid-warnings`; `col` is set only on such a finding, whose position mermaid gives. |

### Suppression directives

| Symbol | Signature | Description |
| --- | --- | --- |
| `parseBodyDirectives` | `(lines) => Directive[]` | Parse every `%%` suppression directive in a diagram body (next-line, range, diagram scope). |
| `parseFileDirectives` | `(text) => Directive[]` | Parse every `<!-- mermaid-lint-disable-file ... -->` directive in a Markdown document, with real document line numbers. Ignores directive syntax shown inside a fenced code block or an inline code span (documentation examples), so it never mistakes prose for a live directive. |
| `buildSuppressionIndex` | `(bodyLines, fileDirectives?) => SuppressionIndex` | Build the queryable suppression state for one diagram body plus any document-level directives attached to it. |
| `SuppressionIndex` | `interface` | `{ directives, isSuppressed(ruleId, line?), unused() }`. |
| `Directive` | `interface` | A parsed directive: `{ kind, rules, reason, line, problems }`. |
| `DirectiveKind` | `type` | `'range-start' \| 'range-end' \| 'next-line' \| 'diagram' \| 'file'`. |
| `DirectiveProblem` | `type` | A problem found while parsing a directive (missing reason, empty/unknown rules, an unmatched `enable`, `mermaid` named at line scope, or a keyword used at the wrong scope). |
| `SYNTAX_RULE_ID` | `'mermaid'` | The rule id reserved for syntax errors from the parser; the only id a directive can name to suppress a syntax error. |
| `RULE_IDS_EXCLUDED_FROM_ALL` | `ReadonlySet<string>` | Rule ids the `all` wildcard never covers: `SYNTAX_RULE_ID` and the three `suppression-*` meta-rules. Name them explicitly to suppress them. |

### Rules

| Symbol | Signature | Description |
| --- | --- | --- |
| `resolveRules` | `(opts?) => ResolvedRules` | Resolve `{ rules?, semantic? }` into a concrete severity for every rule, layered over `RULE_DEFAULTS` (`semantic: false` disables all). Build every map you pass to core with it: see `ResolvedRules` for how a hand-built one is read. |
| `RULE_DEFAULTS` | `ResolvedRules` | The default severity for every rule. Passed as is, it keeps `frontmatter-must-be-first` off on mermaid 13; a spread copy is a hand-built map (see `ResolvedRules`). |
| `defaultSeverityOn` | `(ruleId: RuleId, major: number) => RuleSeverity` | A rule's default severity when that mermaid major validates: `RULE_DEFAULTS`' value, or `off` for a rule that is off by default on that major (`frontmatter-must-be-first` on 13, and the seven rules whose defects mermaid 13 reports itself). |
| `overlappingMermaidWarnings` | `(ruleId: RuleId) => readonly MermaidWarningId[]` | The mermaid 13 warning ids that report what a rule reports (`['mermaid/VENN_EMPTY']` for `venn-no-sets`), empty for a rule no mermaid warning overlaps. A rule off by default on 13 that has one is a rule mermaid 13 reports in its place. |
| `coversMermaidWarnings` | `(ruleId: RuleId) => boolean` | Whether a finding of the rule stands in for a mermaid 13 warning, which core then leaves out (positioned warnings, and the render check's warnings with no position). An integration that lints once for several host rules turns such a rule `off` in that pass when the host has it off, so the warning is reported instead, as markdownlint and the ESLint plugin do. |
| `effectiveRules` | `(rules: ResolvedRules) => Record<MermaidMajor, Record<RuleId, RuleSeverity>>` | What a resolved map decides, as plain data: the severity every rule runs at on each mermaid major. Hash, compare or store this, never the map: which rules the user named is recorded off the map's entries (see `ResolvedRules`), and the CLI's `--cache` key uses it. |
| `ALL_RULE_IDS` | `RuleId[]` | Every known rule id. |
| `isRuleSeverity` | `(value) => value is RuleSeverity` | Type guard for `'off' \| 'warn' \| 'error'`. |
| `isRuleId` | `(value) => value is RuleId` | Type guard for a known rule id; narrow untrusted input before calling `explainRule`. |
| `explainRule` | `(ruleId: RuleId) => { defaultSeverity, docsScope, description, examples, docsUrl, majors?, offByDefaultOn? }` | Look up a semantic rule's default severity, docs scope, one-line description, example pair and docs page — the data behind `mermaid-lint explain <rule-id>`. `majors` lists the mermaid majors a rule runs on, when not every one; `offByDefaultOn` the majors it is `off` by default on, though it runs there when configured. |
| `RULE_GROUPS` | `readonly RuleGroup[]` | Every rule, grouped by diagram type as the [rules index](https://mermaidlint.com/rules/) lists them; each rule is in exactly one group. |
| `ruleDocsUrl` | `(ruleId: RuleId) => string` | The rule's page on mermaidlint.com. |
| `RuleId` | `type` | Union of rule ids (`'duplicate-ids' \| 'no-self-loop' \| …`). |
| `RuleSeverity` | `type` | `'off' \| 'warn' \| 'error'`. |
| `RulesConfig` | `type` | `Partial<Record<RuleId, RuleSeverity>>` — user overrides. |
| `ResolvedRules` | `type` | `Record<RuleId, RuleSeverity>` — a severity for every rule. `resolveRules` and `RULE_DEFAULTS` also record, out of sight, which rules the user named, so `frontmatter-must-be-first` stays off on mermaid 13 unless asked for, even at `error`, its mermaid 12 default. A map built any other way, a spread copy included, has no record and is read literally: it runs that rule on 13 at the severity it holds. |
| `RuleDocsScope` | `type` | A rule's documentation scope — the diagram type(s) it applies to, or `'all'` — as its docs page and `mermaid-lint explain` name it. |
| `RuleExample` | `type` | `{ incorrect, correct }` — a diagram a rule reports, and the same diagram fixed. |
| `RuleGroup` | `type` | `{ id, title, ruleIds }` — one group of `RULE_GROUPS`. |
| `EmittedSeverity` | `type` | `'warn' \| 'error'` — the severities a finding can carry. |

### Diagnostics adapter

| Symbol | Signature | Description |
| --- | --- | --- |
| `lintMarkdown` | `(path, text, options?, rules?) => Promise<Diagnostic[]>` | Main entry point for tool integrations: extract + validate a document, returning all diagnostics with absolute coordinates. |
| `blockToDiagnostics` | `(block, rules?) => Promise<Diagnostic[]>` | Validate one block and return its diagnostics with document-absolute coordinates. |
| `Diagnostic` | `interface` | `{ line, column, message, ruleId, severity }`. |
| `Severity` | `type` | `'error' \| 'warning'`. |

### Discovery

| Symbol | Signature | Description |
| --- | --- | --- |
| `discoverFiles` | `(opts?) => string[]` | Discover lintable files (git-tracked markdown family by default). |
| `DiscoverOptions` | `interface` | `{ root?, all?, paths?, ignore?, noGitignore?, extensions?, changedSince? }`. `changedSince: ref` keeps only files git reports as changed since the merge base of `ref` and `HEAD` (plus uncommitted and untracked files); `'HEAD'` gives just the uncommitted work. |
| `ChangedFilesError` | `class` | Thrown by `discoverFiles` when `changedSince` cannot be computed (not a git repo, unknown ref, no merge base). |

### File linting

| Symbol | Signature | Description |
| --- | --- | --- |
| `collectMermaidBlocks` | `(opts?) => Block[]` | Synchronously discover files and extract their Mermaid blocks (no validation) — useful when a caller must register work during a synchronous phase. |
| `lintMermaidFiles` | `(opts?) => Promise<MermaidBlockResult[]>` | Discover, extract, and validate; returns the diagnostics per block. The composable, returns-data entry point used by the jest/vitest adapters. |
| `selectFailures` | `(diagnostics, strict?) => Diagnostic[]` | The diagnostics that should fail a run: `error`-severity always; `warning`-severity only under `strict`. |
| `LintFilesOptions` | `interface` | `DiscoverOptions & { rules? }`. |
| `MermaidBlockResult` | `interface` | `{ block, diagnostics }`. |

### Type detection

| Symbol | Signature | Description |
| --- | --- | --- |
| `detectDiagramType` | `(body) => string` | Detect a diagram's type keyword (e.g. `'flowchart'`), or `'unknown'`. |
| `isKnownDiagramType` | `(word) => boolean` | Whether a keyword is exactly a Mermaid diagram type (case-sensitive, no typo tolerance). With `detectDiagramType`, tells a bare diagram from other text. |
| `DIAGRAM_TYPE_INFO` | `readonly DiagramTypeInfo[]` | One entry per header keyword Mermaid recognizes, aliases included (`graph`, `stateDiagram`, `agentflow-beta`, ...). |
| `getDiagramTypeInfo` | `(keyword) => DiagramTypeInfo \| undefined` | The entry for one header keyword (case-sensitive), or `undefined`, as for `detectDiagramType`'s `'unknown'`. |
| `DiagramTypeInfo` | `interface` | `{ keyword, type, label, docsSlug }`: the keyword, the canonical type its aliases share (`stateDiagram-v2` → `stateDiagram`), a readable name (`'state diagram'`), and its syntax page, `https://mermaid.js.org/syntax/<docsSlug>.html`. |

To label a rendered diagram and link to its syntax docs without keeping your own table:

```ts
import { detectDiagramType, getDiagramTypeInfo } from '@mermaid-lint/core';

const info = getDiagramTypeInfo(detectDiagramType(body));
if (info) {
  const caption = `A ${info.label} in Mermaid`;
  const href = `https://mermaid.js.org/syntax/${info.docsSlug}.html`;
}
```

The table matches the mermaid release core pins, and a test pins every `docsSlug` to that release's syntax pages.

### Engine versions

| Symbol | Signature | Description |
| --- | --- | --- |
| `getEngineVersions` | `() => EngineVersions` | The installed core, mermaid, and merman versions, resolved from core's own dependencies — for keying caches of lint results (the CLI's `--cache` uses it). |
| `EngineVersions` | `interface` | `{ core, mermaid, merman }`. |
| `loadMermaid` | `(source: MermaidSource) => Promise<LoadedMermaid>` | Load the mermaid a `MermaidSource` names (`mermaidSource(setting, dir)` builds one), once per entry file, and say which version it is and whether core is tested against it; throws `MermaidSourceError` if it cannot be used. The CLI's `doctor` and the MCP server report a project's mermaid with it. |
| `LoadedMermaid` | `interface` | `{ mermaid, version, entry, major, bundledVersion, matchesBundled, testedVersion, fastPath }`. |
| `MermaidLike` | `type` | The slice of mermaid's API the validator uses: `{ parse(text, opts) }`. |

### Config

| Symbol | Signature | Description |
| --- | --- | --- |
| `loadConfig` | `(cwd?) => Promise<MermaidLintConfig>` | Load config via lilconfig (`.mermaidlintrc*`, `mermaid-lint.config.*`, or `package.json#mermaidLint`). |
| `MermaidLintConfig` | `interface` | `{ files?, ignore?, strict?, semantic?, format?, extensions?, fences?, mermaid? }`. `mermaid` is `'bundled'` (default) or `'project'`, which validates with the `mermaid` the project installs, resolved from the config file's directory; 13.x from 13.0.0, or 12.x on the legacy pipeline. See [Matching your mermaid version](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md). |

### Fix

| Symbol | Signature | Description |
| --- | --- | --- |
| `fixText` | `(src, opts?) => string` | Auto-fix common Mermaid mistakes (arrow normalization, missing sequence colons, unclosed fences). |
| `FixOptions` | `interface` | `{ path?, fences? }`. |

### Format

| Symbol | Signature | Description |
| --- | --- | --- |
| `formatText` | `(src, opts?) => string` | Lay out every Mermaid diagram in a document (indentation by nesting, trailing whitespace, blank lines). Whitespace only; see [Formatting](https://github.com/jasonworden/mermaid-lint/blob/main/docs/cli.md#formatting). |
| `formatBlockBody` | `(body, opts?) => string` | The same for one diagram body. May change the line count, unlike `fixBlockBody`. |
| `fixAndFormat` | `(src, opts?) => FormatReport` | `fixText`, then `formatTextWithReport`: what `mermaid-lint fix` writes, and the MCP `tidy_mermaid` tool returns. Its `changes` are in lines of `src` and include the fixes. |
| `FormatOptions` | `interface` | `{ indent? }`: spaces (default `4`) or `'tab'`. `formatText` also takes `path?` and `fences?`. |

### Fences

| Symbol | Signature | Description |
| --- | --- | --- |
| `isFenceMarker` | `(value) => value is FenceMarker` | Type guard for a recognized fence-marker name. |
| `ALL_FENCE_MARKERS` | `readonly FenceMarker[]` | The default marker set: `['backtick', 'tilde']`. |
| `FenceMarker` | `type` | `'backtick' \| 'tilde'`. |

## Usage

### Lint a Markdown document

```ts
import { lintMarkdown } from '@mermaid-lint/core';
import { readFile } from 'node:fs/promises';

const path = 'README.md';
const text = await readFile(path, 'utf8');

const diagnostics = await lintMarkdown(path, text);
for (const d of diagnostics) {
  console.log(`${path}:${d.line}:${d.column} [${d.severity}] ${d.message} (${d.ruleId})`);
}
```

### Extract and validate blocks individually

```ts
import { extractMermaidBlocks, validateBlock } from '@mermaid-lint/core';

const blocks = extractMermaidBlocks('diagram.md', text);
for (const block of blocks) {
  const result = await validateBlock(block);
  if (!result.ok) {
    console.error(`Invalid ${block.type} block at line ${block.line}: ${result.error.message}`);
  }
  for (const warning of result.warnings) {
    console.warn(`${warning.rule}: ${warning.message}`);
  }
}
```

## In the browser

`@mermaid-lint/core/browser` exports the same functions for text already in
memory: `lintDocument`, `lintMarkdown`, `blockToDiagnostics`, `fixText`,
`formatText`, `fixAndFormat`, `validateConfig` and `explainRule`. The
[playground](https://mermaidlint.com/playground/) runs on it.

```js
import { lintDocument } from '@mermaid-lint/core/browser';

const { blocks } = await lintDocument('notes.md', text);
```

It needs a bundler, which resolves `mermaid` (13, as core depends on it) as it
would for any browser dependency. Nothing in it reads a file, so there is no config
loading, file discovery or `"mermaid": "project"`, and
`click-target-not-found` reports nothing. It never calls
`mermaid.initialize`: the page keeps its own `securityLevel` and theme.

## API reference

Full generated API reference: https://mermaidlint.com/api/
