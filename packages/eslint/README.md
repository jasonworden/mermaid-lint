# @mermaid-lint/eslint-plugin

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

An [ESLint](https://eslint.org) plugin that lints [Mermaid](https://mermaid.js.org/)
diagrams in Markdown and in `.mmd` / `.mermaid` files with mermaid 13: syntax
errors, plus mermaid-lint's semantic rules, one ESLint rule per check.

**[Full docs and examples →](https://mermaidlint.com)**

## Beta

This plugin is a **beta**, published as an npm prerelease under the `beta`
dist-tag. It validates on a synchronous path the CLI does not use, and that
path is held to the CLI's on every diagram in mermaid's own docs and a
generated corpus: with the CLI's render check on, the two agree on all of
them. Without it they differ in the [two ways](#known-difference-from-the-cli)
below. What is left before a stable release is listed in
[Leaving the beta](https://github.com/jasonworden/mermaid-lint/blob/main/docs/eslint-plugin-design.md#leaving-the-beta).

If mermaid's embedded-diagram pass fails to load (see
[Embedded diagrams after `preload`](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#embedded-diagrams-after-preload)),
a diagram that embeds another reports mermaid's "not loaded" error; it never
passes unchecked.

Which mermaid it lints with:

- By default it validates with the mermaid 13 that mermaid-lint bundles, as
  the CLI and the other integrations do, so your project needs no `mermaid`
  of its own. With `preload({ mermaid: "project" })` it uses the mermaid your
  project installs instead, under the rules every mermaid-lint integration
  shares: 13.x from 13.0.0. A project with no mermaid, with another major, or
  with a mermaid 13 prerelease (`13.0.0-beta.6`, say) gets an error from
  `preload()` and ESLint does not start.
- ESLint rules are synchronous, and loading mermaid is not. mermaid can
  validate synchronously once it is loaded, which is why your config awaits
  `preload()` once
  (see [Parsing vs. linting](https://github.com/jasonworden/mermaid-lint/blob/main/docs/parsing-vs-linting.md#why-this-distinction-drives-the-integration-design)).
- See [Matching your mermaid version](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md) for the
  version rules and what mermaid itself reports.

How it is built, and why each choice was made:
[ESLint plugin design](../../docs/eslint-plugin-design.md).

## Install

```bash
npm install --save-dev eslint @eslint/markdown @mermaid-lint/eslint-plugin@beta
```

Install the plugin with its `@beta` tag: its releases are published only under
`beta`, and `latest` points at an empty placeholder version that reserved the
name, so a plain `npm install @mermaid-lint/eslint-plugin` gets that instead.
`@eslint/markdown` is needed only to lint Markdown. `mermaid` is an optional
peer dependency: install it (`mermaid@13`) only to lint with your project's
own copy.

It needs ESLint 10 or newer. The package declares Node.js 22.12 or newer, as
every `@mermaid-lint/*` package does, but ESLint 10 needs Node.js 20.19+,
22.13+ or 24+, so on Node.js 22 use 22.13 or newer.

## Setup

```js
// eslint.config.mjs
import markdown from "@eslint/markdown";
import mermaidLint from "@mermaid-lint/eslint-plugin";

await mermaidLint.preload();

export default [
  { files: ["**/*.md"], plugins: { markdown }, language: "markdown/gfm" },
  ...mermaidLint.configs.recommended,
];
```

Then run `npx eslint .`.

- **`await mermaidLint.preload()` is required**, before the exported array.
  It loads mermaid 13 once per process, with every diagram type and theme,
  so each file after that is validated synchronously. Under ESLint's
  `--concurrency`, each worker thread loads the config, and so mermaid,
  once. Calling it again is harmless.
- **To lint with your project's own mermaid 13**, the one your site or docs
  render with, pass `mermaid: "project"`:

  ```js
  await mermaidLint.preload({ mermaid: "project", cwd: import.meta.dirname });
  ```

  It resolves `mermaid` from `cwd`, which defaults to the current directory
  (`process.cwd()`). An editor's ESLint server, or a run from the root of a
  monorepo, may start somewhere else, so pass the config's own directory as
  above. `mermaid: "bundled"` is the default, written out; any other value
  throws.
- **The `@eslint/markdown` line is yours to write.** `configs.recommended`
  turns the rules on for `**/*.md` and `**/*.markdown` but sets no language
  for them, so a project that already configures `@eslint/markdown` keeps its
  own setup. Without that line (or your own equivalent) ESLint parses those
  files as JavaScript; add `"**/*.markdown"` to its `files` to lint `.markdown`
  files too. `markdown/commonmark` works the same as `markdown/gfm`.
- `.mmd` and `.mermaid` files need nothing more: `configs.recommended` selects
  the plugin's own language for them.

Without `preload()`, every `.mmd` and `.mermaid` file, and every fence the
[processor](#processor-mode-and-its-limits) hands over, fails with a fatal
parse error that names the fix, and the first Markdown file in language mode
stops the run with a `mermaid-lint config error` that names it. No file
passes unchecked.

`preload()` is the plugin's largest single cost, about 210 ms, paid once per
process, not per file. A Markdown file with no mermaid fence never calls
mermaid. The measurements are in
[Performance](https://github.com/jasonworden/mermaid-lint/blob/main/docs/performance.md#eslint-plugin).

## Rules

Each check is its own ESLint rule, in the `mermaid-lint` namespace, named
after the [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core)
rule id:

| Rule | What it reports |
| --- | --- |
| `mermaid-lint/syntax` | mermaid rejects the diagram (it won't render), and every finding no other rule owns, such as an empty or unclosed fence |
| `mermaid-lint/<rule-id>` | one [semantic rule](https://mermaidlint.com/rules/), such as `mermaid-lint/no-self-loop` |
| `mermaid-lint/mermaid-warnings` | each warning mermaid 13 returns for a diagram it parses, whatever its code, the code leading the message (`warn` under `configs.recommended`; see [below](#one-rule-for-every-mermaid-warning-code)) |
| `mermaid-lint/suppression-malformed`, `mermaid-lint/suppression-unknown-rule`, `mermaid-lint/suppression-unused` | a broken, unknown or unused `mermaid-lint-disable` directive (`warn` under `configs.recommended`) |

Two configs:

- **`configs.recommended`**: `mermaid-lint/syntax` as `error`, and each
  semantic rule at core's default severity (`warn`, `error` or `off`).
- **`configs.all`**: every rule as `error`, as `strict` does in the CLI.

A rule that a release removed has no ESLint rule any more, so a config that
still names `mermaid-lint/venn-no-sets`, say, fails with ESLint's "Could not
find" error: delete the entry. Twelve were removed in 0.84.0, each because
mermaid reports the defect itself or no longer treats it as one;
[Removed rules](https://github.com/jasonworden/mermaid-lint/blob/main/docs/semantic-rules.md#removed-rules)
lists them, and what reports each defect now
(`mermaid-lint/mermaid-warnings`, for most).

Set any rule's severity in your config the usual way, for the files the
plugin lints:

```js
export default [
  // ...
  ...mermaidLint.configs.recommended,
  {
    files: ["**/*.mmd", "**/*.mermaid", "**/*.md"],
    rules: { "mermaid-lint/no-self-loop": "off", "mermaid-lint/no-orphan-nodes": "error" },
  },
];
```

Keep the `files`: an object without it applies to every file ESLint lints,
and `configs.recommended` defines the plugin for diagram and Markdown files
only, so ESLint would stop at the first JavaScript file with
`Could not find plugin "mermaid-lint"`.

The plugin lints each file once, however many of its rules are on; each rule
reports its own findings from that pass.

A syntax error is reported over the text mermaid names, from its first
character to its last, so an editor underlines the offending token and not
one character.

## Fixes and suggestions

`eslint --fix` writes the corrections `mermaid-lint --fix` writes, one line at
a time, and nothing else:

- **`mermaid-lint/syntax`** fixes the mechanical syntax mistakes (a short
  arrow `A->B`, a sequence message with no colon). mermaid reports a
  diagram's first syntax error only, so the fix on it corrects every such
  line of that diagram: one run fixes them all.
- **A rule with a fix of its own** corrects its own finding, and only when
  that rule is on: `mermaid-lint/sequence-link-label-cut`,
  `mermaid-lint/state-truncated-text`, `mermaid-lint/gantt-ignored-exclude`
  and `mermaid-lint/keyword-case-ignored`. A suppression directive holds the
  fix back where it holds the finding back.

Where mermaid-lint has a corrected line that is one reading of what you meant
(a lowercase direction `flowchart lr`, a label closed with the wrong
bracket), `--fix` leaves the file alone and the finding carries an ESLint
**suggestion**, which an editor offers as a quick fix.

Fixes work in both modes, the language and the
[processor](#processor-mode-and-its-limits). ESLint never closes an unclosed
fence or lays a diagram out; those are `mermaid-lint --fix` and
`mermaid-lint fmt`.

## Settings: `fences`

By default both backtick and tilde fences are linted in Markdown. To lint
only one kind, as the CLI's `fences` option does:

```js
export default [
  // ...
  { settings: { "mermaid-lint": { fences: ["backtick"] } } },
];
```

An unknown value stops the run with a `mermaid-lint config error`. The plugin
reads no `.mermaidlintrc`: like the markdownlint, remark and textlint
integrations, it takes its settings from its host's config only.

## What it lints in Markdown

With `@eslint/markdown`'s language (`markdown/gfm` or `markdown/commonmark`),
the plugin hands the whole document to mermaid-lint, so the result is the
CLI's on the same file and the same mermaid: the same fences, positions and
messages, `<!-- mermaid-lint-disable-file ... -->` directives, unclosed fences
and document-level findings. As in the CLI, a fence inside a blockquote and a
fence tagged `mmd` are not linted; only ` ```mermaid ` and ` ~~~mermaid `
fences are.

`@eslint/markdown`'s own rules run in the same pass, so prose and diagrams are
checked by one `eslint` run.

## Suppressing findings

- **mermaid-lint's own directives** work as everywhere else: `%%` comments
  inside a diagram (`%% mermaid-lint-disable-next-line no-self-loop: reason`)
  and, in Markdown, `<!-- mermaid-lint-disable-file <rules>: <reason> -->`.
  The [directive table](https://mermaidlint.com/rules/) lists them all.
- **ESLint's comments** work in Markdown:
  `<!-- eslint-disable mermaid-lint/no-self-loop -->` above a fence, or
  turning a rule off in config. A `.mmd` file has no ESLint comment syntax;
  use `%%` directives there.

## Processor mode and its limits

A project that lints JavaScript code blocks with `@eslint/markdown`'s
**processor** (`processor: "markdown/markdown"`) cannot also use its language
on the same files. Its mermaid fences still reach this plugin, one fence at a
time, as virtual files (`doc.md/0_0.mermaid`), and are linted, with these
differences from the language mode above. Each is pinned by a test in
`packages/eslint/test/processor.test.ts`.

- **Only code blocks are linted.** `@eslint/markdown`'s prose rules need its
  language, which a file linted through the processor does not have.
- **Extraction is the processor's**, not mermaid-lint's: there is no `fences`
  setting, and fences tagged `mmd` and fences inside a blockquote **are**
  linted (the language mode and the CLI skip both).
- **File-scope directives and document-level findings do not work.** The
  plugin sees one fence's body, so `<!-- mermaid-lint-disable-file ... -->`
  is ignored. `%%` directives inside the diagram work.
- **An unclosed fence** is linted as a body that runs to the end of the file,
  not reported as unclosed. An empty fence is reported on its closing line.
- **A finding with no line of its own** is reported on the diagram's first
  line, where the CLI and the language mode report it on the fence's opening
  line. An unknown diagram type is not one: it is reported on the keyword
  everywhere.
- **`<!-- eslint-disable ... -->` above a fence does not silence this
  plugin's rules.** The processor turns that comment (and `<!-- global ... -->`)
  into a `/* ... */` line at the top of the fence's body, and drops every
  message reported on such a line. The plugin strips those lines before
  mermaid sees the body, reads no directive from them, and reports every
  finding at its place in the fence, so a fence under such a comment reports
  exactly what it reports without one. `<!-- eslint-skip -->` above a fence
  does skip it, and `%%` directives inside it work.
- **A fence whose own first line is `/* eslint... */`** is stripped the same
  way, since the virtual file cannot tell it from an injected comment. The CLI
  and the language mode report mermaid's error on it.
- **A line number inside a message is not a document line.** Positions are
  mapped back to the Markdown file, but a message that cites a line in its
  own text ("... on line 4", or a related location written after it as
  "(line 2: ...)") counts from the fence's first line, and does not count an
  `<!-- eslint... -->` comment above it. Read the reported position, not the
  number in the text. Language mode has no such difference.

## Known difference from the CLI

The plugin validates with mermaid 13's `renderSync`, the only synchronous
call that gives mermaid's verdict, so it always renders. The CLI renders only
with its render check on (`"render": true` in the config, or `--render`);
with it, the two agree, which a test holds them to. Without it, the CLI
validates with `parse` alone, and two things differ:

- **Some gantt task defects** (a task with no start, a trailing comma after a
  task's last field, too many fields): `renderSync` rejects them and `parse`
  accepts them, because mermaid compiles gantt tasks when it renders. ESLint
  reports an error the CLI does not, and the diagram would not render.
- **mermaid's warnings with no position** (a dropped `style` property, an
  unknown gantt dependency): only a render returns them. ESLint reports each
  at the diagram's first line, as `mermaid-warnings`; the CLI does not.

See
[The synchronous path](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#the-synchronous-path)
and
[Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#render-check).

### `mermaid-warnings` and the shared pass

The plugin lints each file in one pass, and each ESLint rule reports only
its own findings. Core leaves a mermaid warning out where one of its own
rules reports the same defect on the same line (a repeated pie label is both
mermaid's `PIE_DUPLICATE_SLICE` and `pie-duplicate-label`), so the defect is
reported once. In that pass such a rule runs only when its ESLint rule is on:
turn `mermaid-lint/pie-duplicate-label` `off`, and
`mermaid-lint/mermaid-warnings` reports the defect as `PIE_DUPLICATE_SLICE`,
as the CLI does with that rule `off`. The pairs are
`MERMAID_WARNING_OVERLAPS` in `packages/core/src/mermaid-backend.ts`.

### One rule for every mermaid warning code

The CLI and core report each mermaid 13 warning under its own id,
`mermaid/` and mermaid's code (`mermaid/STYLE_UNKNOWN_NODE`), and their
`rules` map can set one code apart from the rest. ESLint's rules are a fixed
list, so here `mermaid-lint/mermaid-warnings` reports every code, once per
defect, with the code leading the message:

```text
3:9  warning  STYLE_UNKNOWN_NODE: Style applied to unknown node "pay". ...  mermaid-lint/mermaid-warnings
```

A warning that points elsewhere too (where a repeated name was first
declared, say) has each such place written after the message, as
`(line N: ...)`, `N` a line of the file: ESLint shows one message per
finding, with no related locations.

To turn single codes off, name them in the rule's `ignore` option, as mermaid
writes them:

```js
export default [
  // ...
  ...mermaidLint.configs.recommended,
  {
    files: ["**/*.mmd", "**/*.mermaid", "**/*.md"],
    rules: {
      "mermaid-lint/mermaid-warnings": ["warn", { ignore: ["STYLE_UNKNOWN_NODE"] }],
    },
  },
];
```

It is what `"mermaid/STYLE_UNKNOWN_NODE": "off"` is in the CLI's `rules`. A
code is either reported at the rule's severity or left out; one code cannot
have a severity of its own. A suppression directive naming the code
(`%% mermaid-lint-disable-next-line mermaid/STYLE_UNKNOWN_NODE: reason`)
still works, as does one naming `mermaid-warnings`.

## Not supported

- **MDX.**
- **Formatting.** Use `mermaid-lint fmt` or
  [`@mermaid-lint/prettier-plugin`](https://www.npmjs.com/package/@mermaid-lint/prettier-plugin).
- **`.mermaidlintrc`.** Settings come from the ESLint config only.
