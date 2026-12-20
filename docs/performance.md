# Performance

mermaid-lint validates every diagram with mermaid.js itself: the bundled
mermaid 13, or the project's own 13.x. Its parser needs no DOM and nothing
runs in front of it, so the cost per diagram is about the same for every
diagram type.

## Benchmarks

Measured on this version's code (mermaid 13.0.0), Apple M5 Pro (64 GB),
Node.js 26. Each figure is the wall time of one CLI run over one Markdown
file.

### By diagram count

Test input: the given number of flowchart diagrams. About one third contain
duplicate-ID conflicts, and all are syntactically valid. Values are total
milliseconds with milliseconds per diagram in parentheses, the median of three
runs.

| Diagrams | Time |
|---|---|
| 10 | 101 ms (10.1 ms/d) |
| 50 | 109 ms (2.2 ms/d) |
| 200 | 129 ms (0.64 ms/d) |
| 1000 | 222 ms (0.22 ms/d) |
| 10000 | 1115 ms (0.11 ms/d) |
| 100000 | 9814 ms (0.10 ms/d) |

The fixed cost is about 100 ms of process startup and loading mermaid,
followed by about 0.1 ms per diagram.

### By diagram type

Test input: 10 or 1,000 valid diagrams of one type, or of a mix. Values are the
median of nine runs.

| Type | 10 diagrams | 1,000 diagrams |
|---|---|---|
| `flowchart` | 96 ms | 208 ms |
| `sequenceDiagram` | 90 ms | 185 ms |
| `stateDiagram-v2` | 92 ms | 193 ms |
| `erDiagram` | 98 ms | 189 ms |
| `gantt` | 91 ms | 185 ms |
| `pie` | 89 ms | 184 ms |
| `treeView-beta` | 92 ms | 197 ms |
| `classDiagram` | 100 ms | 212 ms |
| `mindmap` | 96 ms | 182 ms |
| Mixed, no class diagrams | 137 ms | 244 ms |
| Mixed, one class diagram in ten | 128 ms | 254 ms |

The mix is flowchart, sequence, state, ER, and pie diagrams, plus either gantt
or class. A mixed file loads more of mermaid's diagram packages, which is the
extra 40 ms or so in the last two rows.

No type stands apart. A file with parse errors costs about the same as a
valid one, since the same parser gives both verdicts.

## ESLint plugin

`@mermaid-lint/eslint-plugin`, a beta, lints with mermaid (the bundled copy by
default, or the project's) synchronously: `await mermaidLint.preload()` in the
ESLint config loads mermaid once, with every diagram type and theme, and each
file after that costs one pass of core, however many of the plugin's rules are
on. A Markdown file with no mermaid fence never calls mermaid. Tests in
`packages/eslint/test/performance.test.ts` count those calls, so a change that
breaks one of these fails CI.

Measured with mermaid 13.0.0 (the bundled copy, in a project with no
`mermaid` of its own), ESLint 10.17.0 and `@eslint/markdown` 9.0.0 on an
Apple M5 Pro (64 GB), Node.js 26.5, with `pnpm bench:eslint`. Other machines
will differ. The corpus is the 41 valid
parity fixtures as `.mmd` files, plus 200 Markdown files: 20 with two mermaid
fences each, 180 with none. Values are medians of seven runs. The two
`lintFiles` rows are warmed up and timed in alternation, so neither pays for
the other's warm-up: the plugin lints each file once whichever config is on,
and the two cost the same.

| Measure | Time |
|---|---|
| `preload()`, once per process | 206 ms |
| `lintFiles` over the corpus, `configs.recommended` | 62 ms |
| `lintFiles` over the corpus, `configs.all` | 62 ms |
| `lintFiles`, `configs.all`, with ESLint's `stats` timing on | 66 ms |
| of which in mermaid's `renderSync` (81 diagrams) | 12.9 ms |
| of which in the rest of the plugin's rules | 12.0 ms |
| of which in ESLint and `@eslint/markdown` | 40.9 ms |
| Turning the plugin on, per fence-free Markdown file | 0.06 ms |
| `eslint` over the corpus in a fresh process | 487 ms |
| `mermaid-lint` over the corpus in a fresh process | 267 ms |

The `lintFiles` rows run after `preload()`, in the process that called it,
which is where an editor's ESLint server spends its time. The three "of
which" rows split one run and sum to its total; that run times every rule
with ESLint's `stats` option, which adds a few milliseconds of its own, and
the first rule on each file runs core's pass. A fresh `eslint` process pays
its own startup, the plugin's import and the one-time `preload()` before
linting starts. `preload()` is the plugin's largest single cost, and it is
paid once per process, not per file.

Most of `renderSync`'s time is drawing the SVG, which the plugin discards:
on the same diagrams, each given a text mermaid has not seen before so no
cache answers, mermaid's async `parse` takes about a quarter of `renderSync`'s time
and gives the same verdicts. mermaid has no synchronous parse-only call,
so the plugin renders. Its semantic rules take a few milliseconds at most of
core's pass over the whole corpus (too little to separate from run-to-run
noise), so it runs every rule once and lets ESLint pick what
to report.

## Accuracy checks

There is one parser, mermaid's, so its verdict is the verdict and there is
nothing to hold in parity with it. Two checks guard what is built around it:

- `packages/core/test/parity.test.ts` pins mermaid's verdict on more than 40
  valid and 80 invalid fixtures across the diagram types, so a mermaid bump
  that changes one fails CI. A weekly job runs the same fixtures against the
  latest mermaid 13.x (`pnpm drift:mermaid`).
- `pnpm probe:sync` compares the synchronous path the ESLint plugin uses
  with the CLI's on a much wider corpus; see
  [The synchronous path](mermaid-version.md#the-synchronous-path).

Before mermaid-lint bundled mermaid 13 it put a fast parser in front of
mermaid 12 and had to prove the two agreed.
[Trusting a Fast Parser That Disagrees With the Official One](https://jasonworden.com/blog/trusting-a-fast-parser/)
is the account of that; none of it runs today.

## Reproduce

Build first (`pnpm -r build`); every script times the built packages.

```bash
pnpm bench
```

```bash
pnpm bench:types
```

```bash
pnpm bench:eslint
```

`pnpm bench` prints one run per size for the by-count table,
`pnpm bench:types` prints the by-type table (`pnpm bench:types --render` times
each cell with and without the
[render check](mermaid-version.md#render-check)), and `pnpm bench:eslint` prints the
ESLint plugin's table, with a few more rows: mermaid's `renderSync` and `parse`
alone, and core's pass with every rule on and off.
