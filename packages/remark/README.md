# @mermaid-lint/remark

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

[remark-lint](https://github.com/remarkjs/remark-lint) plugin that validates Mermaid diagrams in Markdown using the official `mermaid.parse()` API — catches real syntax errors, not just missing diagram-type keywords.

**[Full docs and examples →](https://mermaidlint.com)**

## Install

```bash
npm install --save-dev @mermaid-lint/remark remark-lint
```

## Usage

Programmatic:

```ts
import { remark } from 'remark';
import remarkLint from 'remark-lint';
import remarkLintMermaid from '@mermaid-lint/remark';

const result = await remark()
  .use(remarkLint)
  .use(remarkLintMermaid)
  .process(markdown);

// result.messages contains any Mermaid validation errors
```

Or in `.remarkrc.mjs`, to run from the command line (`npx remark --frail .`):

```js
export default {
  plugins: ['remark-lint', '@mermaid-lint/remark'],
};
```

## Options

Enable `strict` to treat semantic warnings (e.g. duplicate node IDs) as messages too — by default only syntax errors are reported:

```js
export default {
  plugins: ['remark-lint', ['@mermaid-lint/remark', { strict: true }]],
};
```

Tune individual rules with `rules` (the same severity map as the CLI's `rules`
config) — enable an off-by-default rule or silence one:

```js
export default {
  plugins: [
    'remark-lint',
    ['@mermaid-lint/remark', { rules: { 'no-orphan-nodes': 'error', 'no-self-loop': 'off' } }],
  ],
};
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `strict` | `boolean` | `false` | Also report semantic warnings, not just syntax errors. |
| `rules` | `Record<string, 'off' \| 'warn' \| 'error'>` | `{}` | Per-rule severity overrides, layered over the built-in defaults. |
| `fmt` | `boolean \| { indent?: number \| 'tab' }` | `false` | Also report each diagram `mermaid-lint fmt` would change. Report-only. |
| `mermaid` | `'bundled' \| 'project'` | `'bundled'` | Which `mermaid` gives the verdict when the fast parser rejects a diagram. `'project'` uses the `mermaid` installed in the directory the linter runs from, the current working directory. Not read from `.mermaidlintrc`. Any other value throws. |
| `render` | `boolean` | `false` | The render check: also render each diagram mermaid 13 parses, so what only a render rejects (a gantt task with no start) is an error and mermaid's warnings with no position are reported at the diagram's first line. No effect on mermaid 12. Not read from `.mermaidlintrc`. Any value but a boolean throws. See [Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-13.md#render-check). |

### Reporting unformatted diagrams (`fmt`)

Set `fmt` to report each Mermaid block that
[`mermaid-lint fmt`](https://www.npmjs.com/package/@mermaid-lint/cli) would
change, once, at the block's opening fence:

```js
export default {
  plugins: ['remark-lint', ['@mermaid-lint/remark', { fmt: { indent: 2 } }]],
};
```

`true` uses `fmt`'s default indent of 4 spaces; `{ indent }` sets it (1 to 8
spaces, or `'tab'`). The plugin does not read `.mermaidlintrc`, so set it to the
same `fmt.indent`. A diagram `fmt` leaves alone (a type it does not lay out, or
one it declines, such as a block whose `end`s do not balance) is never reported.

It only reports: `remarkMermaidFix` never formats, because formatting can change
a block's line count. Run `mermaid-lint fmt` to lay the diagram out.

## Autofix

remark has no lint-fixer API, so fixing is a **separate transformer**,
`remarkMermaidFix`, rather than part of the lint rule. It mechanically corrects
Mermaid blocks — normalizing flowchart/graph arrows (`->` → `-->`) and inserting
missing sequence-message colons, always, plus the fixes of five semantic rules
(`state-truncated-text`, `gantt-ignored-exclude`, `keyword-case-ignored`,
`sequence-link-label-cut`, and on mermaid 12 `quadrant-color-without-hash`), the same set `mermaid-lint --fix` applies — and
never changes diagram meaning.

Each rule-backed fix applies only where the lint rule would report it, so pass
the transformer the lint rule's `strict`, `rules` and `mermaid`: the rule must
not be `off`, a warning needs `strict: true` (without it the lint rule reports
only errors, so only `state-truncated-text`'s fix applies), a rule that runs on
one mermaid major only fixes only there (`quadrant-color-without-hash` needs
`mermaid: 'project'` on a project that installs mermaid 12), and a suppression
directive covering the line holds the fix back too.

```js
import { remark } from 'remark';
import remarkLintMermaid, { remarkMermaidFix } from '@mermaid-lint/remark';

const options = { strict: true };
// Report and fix in one pipeline:
const result = await remark()
  .use(remarkLintMermaid, options)
  .use(remarkMermaidFix, options)
  .process(markdown);
// String(result) now has the corrected Mermaid blocks.
```

Because a transformer only takes effect when remark serializes the tree, fixes
apply when you run remark with **`--output`** (`npx remark file.md --output`), and
the transformer is inert in pure-lint runs. Note that `remark --output` already
reserializes the **whole** document through `remark-stringify` (normalizing
bullets, emphasis, fence style, etc.) on every run — this is inherent to remark
and not introduced by the fixer, which only changes the Mermaid fence bodies.

> remark uses its own CommonMark parser to find ` ```mermaid ` blocks, then delegates validation to [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core). Requires `remark-lint >= 9` and `unified >= 11`.
