# Performance

mermaid-lint validates every diagram with mermaid.js itself. By default that
is the bundled mermaid 13, whose parser needs no DOM: there is no jsdom to
start and no second parser in front of it, and the cost per diagram is about
the same for every diagram type.

A project on mermaid 12 (`"mermaid": "project"`) runs the legacy two-tier
pipeline instead, which is slower for some diagram types; see
[Legacy pipeline (mermaid 12)](#legacy-pipeline-mermaid-12).

## Benchmarks

Measured on this version's code (mermaid 13.0.0), Apple M5 Pro (64 GB),
Node.js 26. Each figure is the wall time of one CLI run over one Markdown
file.

### By diagram count

Test input: the given number of flowchart diagrams. About one third contain
duplicate-ID conflicts, and all are syntactically valid. Values are total
milliseconds with milliseconds per diagram in parentheses, the median of three
runs.

| Diagrams | mermaid 13 (default) |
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

No type stands apart. On the legacy pipeline class diagrams and mindmaps cost
20 times more than the rest, because they always went to mermaid 12 (see
below). A file with parse errors costs about the same as a valid one, since
the same parser gives both verdicts.

## Legacy pipeline (mermaid 12)

A project that installs mermaid 12 and sets `"mermaid": "project"` is linted
by the pipeline mermaid-lint used before it bundled mermaid 13:

- `@mermanjs/web-analysis` (Rust/WASM) handles the fast path, when the
  project's mermaid is exactly 12.4.1.
- `mermaid.parse()` loads only when the fast path cannot settle a diagram: it
  reported an error, or the diagram is of a type whose fast-path verdict is not
  trusted. mermaid 12 remains the authoritative fallback for final verdicts and
  precise line/column diagnostics.

This avoids paying the mermaid 12 + jsdom startup cost for valid diagrams of
the most used types (flowchart, sequence, state, ER, gantt, pie and a few
more), written without the constructs the fast path does not trust. The
by-type table below lists what still pays it; 15 of the 32 types always do.

Measured on v0.54.0 (mermaid 12.4.1 bundled), same hardware and Node.js as
above.

### Legacy: by diagram count

Test input: the given number of flowchart diagrams. About one third contain
duplicate-ID conflicts, and all are syntactically valid. Values are total
milliseconds with milliseconds per diagram in parentheses, the median of three
runs.

| Diagrams | mermaid-lint v0.54.0 |
|---|---|
| 10 | 94 ms (9.4 ms/d) |
| 50 | 115 ms (2.3 ms/d) |
| 200 | 119 ms (0.6 ms/d) |
| 1000 | 238 ms (0.24 ms/d) |
| 10000 | 1450 ms (0.15 ms/d) |
| 100000 | 13196 ms (0.13 ms/d) |

The fixed cost is about 100 ms of process startup and WASM initialization,
followed by about 0.13 ms per diagram on the happy path.

### Legacy: by diagram type

Test input: 10 or 1,000 valid diagrams of one type, or of a mix. Values are the
median of nine runs.

| Type | 10 diagrams | 1,000 diagrams |
|---|---|---|
| `flowchart` | 93 ms | 234 ms |
| `sequenceDiagram` | 73 ms | 202 ms |
| `stateDiagram-v2` | 72 ms | 220 ms |
| `erDiagram` | 71 ms | 207 ms |
| `gantt` | 73 ms | 120 ms |
| `pie` | 69 ms | 113 ms |
| `treeView-beta` | 70 ms | 119 ms |
| `classDiagram` | 347 ms | 4788 ms |
| `mindmap` | 306 ms | 1677 ms |
| Mixed, no class diagrams | 80 ms | 220 ms |
| Mixed, one class diagram in ten | 302 ms | 912 ms |

The mix is flowchart, sequence, state, ER, and pie diagrams, plus either gantt
or class.

Class and mindmap diagrams stand apart because they never take the fast path.
merman accepts malformed bodies of those types, and of `block`, `kanban`,
`eventmodeling`, `agentflow`, C4, `quadrantChart`, `xychart`,
`requirementDiagram`, `ishikawa`, `radar-beta`, `treemap`, `wardley-beta` and
the railroad family, so a "valid" from it would report a broken
diagram as clean; mermaid.js is always consulted instead (see
[parsing-vs-linting.md](parsing-vs-linting.md)). A file containing any one such
diagram pays mermaid.js startup, about 240 ms here, plus roughly 4.5 ms per
class diagram or 1.4 ms per mindmap. That is why two class diagrams in a
twenty-diagram file cost about as much as ten of them alone.

The same goes for a diagram of any type that uses a construct merman reads
loosely: a directive, frontmatter, a `@{...}` data block, a `click`, an
`accDescr { }` block and a few rarer ones, listed in
[parsing-vs-linting.md](parsing-vs-linting.md).

Those two per-diagram costs are mermaid's own, and mermaid 12 raised them: on
mermaid 11.16 (v0.53.3) the same benchmark measured about 3.5 ms per class
diagram and 1 ms per mindmap. Startup and every fast-path row were unchanged.

For files with parse errors, both runtimes load as well. That path is slower by
design because mermaid.js provides the canonical parser verdict and error
locations.

A narrow subset of that path costs more still. Some failures are not parse
errors at all — a diagram module's own post-parse checks, such as mindmap's
"only one root" or gitGraph's unknown-branch `checkout` — and mermaid attaches
no position to them. mermaid-lint recovers one by re-parsing prefixes of the
diagram to find the line that first provokes the same error, which costs
`log2(lines)` extra parses (about ten for a thousand-line diagram). It runs only
for errors that carry no position from any other signal, and never for a valid
diagram.

## ESLint plugin

`@mermaid-lint/eslint-plugin`, a beta, lints with mermaid 13 (the bundled copy by
default, or the project's), synchronously: `await mermaidLint.preload()` in the
ESLint config loads mermaid once, with every diagram type and theme, and each
file after that costs one pass of core, however many of the plugin's rules are
on. A Markdown file with no mermaid fence never calls mermaid, and the run
never loads jsdom, merman or mermaid 12. Tests in
`packages/eslint/test/performance.test.ts` count those calls, so a change that
breaks one of these fails CI.

Measured with mermaid 13.0.0 (the bundled copy, in a project with no
`mermaid` of its own), ESLint 10.17.0 and `@eslint/markdown` 9.0.0 on an
Apple M5 Pro (64 GB), Node.js 26.5, with `pnpm bench:eslint`. Other machines
will differ. The corpus is the 34 valid
parity fixtures as `.mmd` files, plus 200 Markdown files: 20 with two mermaid
fences each, 180 with none. Values are medians of seven runs. The two
`lintFiles` rows are warmed up and timed in alternation, so neither pays for
the other's warm-up: the plugin lints each file once whichever config is on,
and the two cost the same.

| Measure | Time |
|---|---|
| `preload()`, once per process | 211 ms |
| `lintFiles` over the corpus, `configs.recommended` | 51 ms |
| `lintFiles` over the corpus, `configs.all` | 52 ms |
| `lintFiles`, `configs.all`, with ESLint's `stats` timing on | 58 ms |
| of which in mermaid's `renderSync` (74 diagrams) | 10.8 ms |
| of which in the rest of the plugin's rules | 5.3 ms |
| of which in ESLint and `@eslint/markdown` | 41.7 ms |
| Turning the plugin on, per fence-free Markdown file | 0.04 ms |
| `eslint` over the corpus in a fresh process | 506 ms |
| `mermaid-lint` over the corpus in a fresh process | 274 ms |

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
cache answers, mermaid 13's async `parse` takes about a quarter of `renderSync`'s time
and gives the same verdicts. mermaid 13 has no synchronous parse-only call,
so the plugin renders. Its semantic rules take a few milliseconds at most of
core's pass over the whole corpus (too little to separate from run-to-run
noise), so it runs every rule once and lets ESLint pick what
to report.

## History

The fast path arrived in v0.5.0. These figures are from that release, on
different hardware (Apple M4 Max, 64 GB, Node.js 22), so compare the two
columns with each other and not with the tables above. Same flowchart input as
[By diagram count](#by-diagram-count). Both columns are the mermaid 12 era.

| Diagrams | mermaid-lint v0.3.0 | mermaid-lint v0.5.0 |
|---|---|---|
| 10 | - | 108 ms (10.8 ms/d) |
| 50 | 407 ms (8.1 ms/d) | 121 ms (2.4 ms/d) |
| 200 | 553 ms (2.8 ms/d) | 159 ms (0.8 ms/d) |
| 1000 | 1018 ms (1.0 ms/d) | 260 ms (0.3 ms/d) |
| 10000 | 6643 ms (0.7 ms/d) | 1699 ms (0.2 ms/d) |
| 100000 | 62734 ms (0.63 ms/d) | 15590 ms (0.16 ms/d) |

v0.5.0 was 3.4-4.0x faster than v0.3.0 on this benchmark: mermaid.js's fixed
startup cost was replaced by WASM initialization for valid diagrams.

## Accuracy Checks

On mermaid 13 there is one parser, so there is nothing to hold in parity: its
verdict is mermaid's. `parity13.test.ts` pins its verdicts on the fixtures
below, so a mermaid bump that changes one fails CI.

The rest of this section is about the legacy mermaid 12 pipeline, where a fast
parser answers first. Its parity is enforced in CI. The test set includes more
than 30 valid and more than 40 invalid diagrams across major Mermaid diagram
types. CI fails if the pipeline reports any of the invalid ones as clean, which
is what happens when merman accepts a diagram that mermaid 12 rejects and
nothing double-checks it.

[Trusting a Fast Parser That Disagrees With the Official One](https://jasonworden.com/blog/trusting-a-fast-parser/)
walks through how these checks were built and what they found.

That fixture set is small. Before changing the pinned merman version, run the
wider differential probe:

```bash
pnpm -r build
pnpm probe:parity
```

It builds a corpus from the parity fixtures and every Mermaid block in tracked
Markdown, plus mutations of each that usually break it: a line missing its last
character, a dropped closing bracket, the body cut in half, a repeated header,
junk lines such as `@@@@` or `-->` inserted at the end and in the middle, a
space, tab, `;` or `,` appended to a line, a whitespace-only line, styling
or `click` statements cut short, and a hex color in a styling statement
rewritten as `rgb(1,2,3)`. mermaid 12 decides which bodies are really
broken. The probe reports how many
broken bodies the full pipeline reports as clean (which must be 0; the script
exits 1 otherwise), how many valid ones merman needlessly rejects, and which
broken bodies raw merman accepts, by diagram type. Pass
`--merman <package-dir>` to compare other merman releases installed outside the
repo, and `--json <file>` for per-body verdicts; see the header of
`scripts/parity-probe.mjs`.

The mermaid 13 synchronous path has a probe of its own,
`pnpm probe:sync13`; see [mermaid 13](mermaid-13.md#the-synchronous-path).

On the merman 0.12.2 pin with mermaid 12.4.1, the corpus is 5,656 bodies, 4,052
of them broken. The pipeline reports none of them as clean, and merman rejects
49 valid bodies, which then take the slow path. Raw merman accepts 943 of the
broken ones, most of them through a trailing character it trims and mermaid
does not; the guard in `validate.ts` is what stands between that number and
the 0.

Rerun it after a mermaid bump as well as a merman one. The two parsers track
upstream syntax on separate schedules, so either can move the other's false
accepts: mermaid 12 made valid three constructs merman already accepted, and
began rejecting others merman still lets through.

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
[render check](mermaid-13.md#render-check)), and `pnpm bench:eslint` prints the
ESLint plugin's table, with a few more rows: mermaid's `renderSync` and `parse`
alone, and core's pass with every rule on and off.
