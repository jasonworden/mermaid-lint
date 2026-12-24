# @mermaid-lint/jest

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

[Jest](https://jestjs.io) adapter for [mermaid-lint](https://github.com/jasonworden/mermaid-lint). Turns every Mermaid diagram in your docs into a test — your suite fails if a diagram has a syntax error (or, with `strict`, a semantic warning like a self-loop or duplicate id). Uses the official `mermaid.parse()` API.

**[Full docs and examples →](https://mermaidlint.com)**

## Install

```bash
npm install --save-dev @mermaid-lint/jest jest
```

## Usage

```ts
// mermaid.test.mjs
import { defineMermaidTests } from '@mermaid-lint/jest';

defineMermaidTests(); // auto-discovers git-tracked *.md / *.mdx / *.markdown / *.mdoc / *.markdoc / *.mmd / *.mermaid
```

`defineMermaidTests()` registers one test per discovered diagram (plus a guard that at least one diagram exists), so each diagram shows up individually in the Jest report.

Jest needs native ESM enabled, since this package is ESM-only:

```bash
NODE_OPTIONS=--experimental-vm-modules npx jest
```

## Options

It accepts the same discovery options as the CLI:

```ts
defineMermaidTests({ root: '/my/docs' }); // explicit root
defineMermaidTests({ all: true }); // scan the filesystem, not just git-tracked files
defineMermaidTests({ paths: ['docs/intro.md', 'README.md'] }); // explicit file paths
defineMermaidTests({ extensions: ['crv'] }); // discover extra extensions
```

| Option | Type | Description |
| --- | --- | --- |
| `root` | `string` | Directory to discover files from. |
| `all` | `boolean` | Scan the filesystem instead of only git-tracked files. |
| `paths` | `string[]` | Explicit file paths to validate (literal paths, not globs). |
| `ignore` | `string[]` | Globs to exclude. |
| `noGitignore` | `boolean` | Include gitignored files when scanning. |
| `extensions` | `string[]` | Extra file extensions to discover (beyond `.md`/`.mdx`/`.markdown`/`.mdoc`/`.markdoc`/`.mmd`/`.mermaid`). |
| `strict` | `boolean` | Also fail on `warning`-severity semantic findings (default: errors only). |
| `rules` | `object` | Per-rule severity overrides, e.g. `{ 'no-orphan-nodes': 'error' }`. |
| `mermaid` | `'bundled' \| 'project'` | Which `mermaid` gives the verdict when the fast parser rejects a diagram. `'project'` uses the `mermaid` installed in the current working directory's project, so a diagram is checked against the version your docs are rendered with (default `'bundled'`). Any other value throws when the tests are defined. |
| `render` | `boolean` | The render check: also render each diagram mermaid parses, so what only a render rejects (a gantt task with no start) fails the test, and mermaid's warnings with no position are reported at the diagram's first line (default `false`). Any value but a boolean throws when the tests are defined. See [Render check](https://github.com/jasonworden/mermaid-lint/blob/main/docs/mermaid-version.md#render-check). |

## Semantic checks

By default a diagram fails on syntax errors and `error`-severity semantic rules
(e.g. duplicate node ids). Pass `strict: true` to also fail on `warning`-severity
findings (self-loops, missing direction, …), or tune individual rules with
`rules`:

```ts
defineMermaidTests({ strict: true });
defineMermaidTests({ rules: { 'no-orphan-nodes': 'error' } });
```

## Programmatic use

Need the results without registering tests? `lintMermaidFiles` returns the
diagnostics per block so you can write your own assertions:

```ts
import { lintMermaidFiles } from '@mermaid-lint/jest';

const results = await lintMermaidFiles({ all: true }); // or { paths: ['README.md'] }
for (const { block, diagnostics } of results) {
  // diagnostics: syntax + semantic findings for this block
}
```

Requires `jest >= 27`. Discovery and validation are delegated to [`@mermaid-lint/core`](https://www.npmjs.com/package/@mermaid-lint/core).
