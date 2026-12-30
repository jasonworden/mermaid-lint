# @mermaid-lint/textlint

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

A [textlint](https://textlint.org) rule that validates ` ```mermaid ` blocks as part of a textlint run. Uses the official `mermaid.parse()` API — catches real syntax errors, not just missing diagram-type keywords.

textlint awaits a Promise returned from a rule, so — unlike ESLint, whose rules are synchronous — it runs the async validator (mermaid.js itself), the same engine the CLI uses. (ESLint can lint diagrams too, with [`@mermaid-lint/eslint-plugin`](https://www.npmjs.com/package/@mermaid-lint/eslint-plugin): mermaid 13 validates synchronously once it is loaded.)

**[Full docs and examples →](https://mermaidlint.com)**

## Install

```bash
npm install --save-dev textlint @textlint/textlint-plugin-markdown @mermaid-lint/textlint
```

## Usage

```js
// .textlintrc.js
module.exports = {
  plugins: ['@textlint/markdown'],
  rules: {
    '@mermaid-lint/textlint': true,
  },
};
```

Run it: `npx textlint "**/*.md"`.

## Options

Pass `{ strict: true }` to also report semantic warnings (e.g. duplicate node IDs) in addition to syntax errors:

```js
rules: {
  '@mermaid-lint/textlint': { strict: true },
},
```

Tune individual rules with `rules` (the same severity map as the CLI's `rules`
config) — enable an off-by-default rule or silence one:

```js
rules: {
  '@mermaid-lint/textlint': { rules: { 'no-orphan-nodes': 'error', 'no-self-loop': 'off' } },
},
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `strict` | `boolean` | `false` | Also report semantic warnings, not just syntax errors. |
| `rules` | `Record<string, 'off' \| 'warn' \| 'error'>` | `{}` | Per-rule severity overrides, layered over the built-in defaults. |
| `fmt` | `boolean \| { indent?: number \| 'tab' }` | `false` | Also report each diagram `mermaid-lint fmt` would change. Report-only. |
| `mermaid` | `'bundled' \| 'project'` | `'bundled'` | Which `mermaid` gives the verdict when the fast parser rejects a diagram. `'project'` uses the `mermaid` installed in the directory the linter runs from, the current working directory. Not read from `.mermaidlintrc`. Any other value throws. |
| `render` | `boolean` | `false` | The render check: also render each diagram mermaid parses, so what only a render rejects (a gantt task with no start) is an error and mermaid's warnings with no position are reported at the diagram's first line. Not read from `.mermaidlintrc`. Any value but a boolean throws. See [Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#render-check). |

### Reporting unformatted diagrams (`fmt`)

Set `fmt` to report each Mermaid block that
[`mermaid-lint fmt`](https://www.npmjs.com/package/@mermaid-lint/cli) would
change, once, at the block's opening fence:

```js
rules: {
  '@mermaid-lint/textlint': { fmt: { indent: 2 } },
},
```

`true` uses `fmt`'s default indent of 4 spaces; `{ indent }` sets it (1 to 8
spaces, or `'tab'`). The rule does not read `.mermaidlintrc`, so set it to the
same `fmt.indent`. A diagram `fmt` leaves alone (a type it does not lay out, or
one it declines, such as a block whose `end`s do not balance) is never reported.

It only reports: the finding carries no fix, so `textlint --fix` never formats,
because formatting can change a block's line count. Run `mermaid-lint fmt` to
lay the diagram out.

## Autofix (`--fix`)

The rule is a textlint **fixer**, so `textlint --fix` corrects mechanical mistakes
inside your Mermaid blocks alongside your other textlint fixes:

```bash
npx textlint --fix "**/*.md"
```

It applies the same meaning-preserving corrections as the CLI's `--fix`:

- normalize flowchart/graph arrows (`->` → `-->`)
- insert a missing sequence-message colon (`A->>B msg` → `A->>B: msg`)
- put a space after a state note's `:`, write a `;` in a state diagram's text
  as `#59;`, rewrite a gantt `excludes` word
  mermaid ignores, rewrite a keyword's case, put the `@` into a sequence
  `link`, and move a block diagram's pipe label inside its edge: the fixes of
  `state-truncated-text`, `state-semicolon`, `gantt-ignored-exclude`, `keyword-case-ignored`,
  `sequence-link-label-cut` and `block-stray-node`

The first two always apply. Each of the others applies only where the rule
reports its finding with the same options: the rule is not `off` in `rules`,
a warning needs `strict: true` (without it only errors are reported, so only
the fixes of `state-truncated-text` and `state-semicolon` apply), and no suppression directive covers
the line. Other semantic findings (self-loops, duplicate ids, …) are reported
but never auto-changed. List-indented fences are a no-op (textlint de-indents the block
body, so it can't be matched back to source) — use
[`mermaid-lint --fix`](https://www.npmjs.com/package/@mermaid-lint/cli) for those.

> **Why textlint and not ESLint?** ESLint rules must be synchronous, so they cannot run Mermaid's async parser. The exception is mermaid 13, which validates synchronously once loaded: [`@mermaid-lint/eslint-plugin`](https://www.npmjs.com/package/@mermaid-lint/eslint-plugin) lints with it. See the [parsing-vs-linting explainer](https://github.com/jasonworden/mermaid-lint/blob/main/docs/parsing-vs-linting.md) and tracking issues [#39](https://github.com/jasonworden/mermaid-lint/issues/39) (ESLint) and [#38](https://github.com/jasonworden/mermaid-lint/issues/38) (Biome).

Requires `textlint >= 13`. Validation is delegated to [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core).
