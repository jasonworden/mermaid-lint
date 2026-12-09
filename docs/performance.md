# Performance

mermaid-lint uses a two-tier parser:

- `@mermanjs/web-analysis` (Rust/WASM) handles the fast path.
- `mermaid.parse()` loads only when the fast path cannot settle a diagram: it
  reported an error, or the diagram is of a type whose fast-path verdict is not
  trusted. mermaid.js remains the authoritative fallback for final verdicts and
  precise line/column diagnostics.

This avoids paying the mermaid.js + jsdom startup cost for valid diagrams of
most types. [By diagram type](#by-diagram-type) lists the ones that still pay
it.

## Benchmarks

Measured on v0.53.3, Apple M5 Pro (64 GB), Node.js 26. Each figure is the wall
time of one CLI run over one Markdown file.

### By diagram count

Test input: the given number of flowchart diagrams. About one third contain
duplicate-ID conflicts, and all are syntactically valid. Values are total
milliseconds with milliseconds per diagram in parentheses, the median of three
runs.

| Diagrams | mermaid-lint v0.53.3 |
|---|---|
| 10 | 107 ms (10.7 ms/d) |
| 50 | 120 ms (2.4 ms/d) |
| 200 | 125 ms (0.6 ms/d) |
| 1000 | 254 ms (0.25 ms/d) |
| 10000 | 1454 ms (0.15 ms/d) |
| 100000 | 13481 ms (0.13 ms/d) |

The fixed cost is about 100 ms of process startup and WASM initialization,
followed by about 0.13 ms per diagram on the happy path.

### By diagram type

Test input: 10 or 1,000 valid diagrams of one type, or of a mix. Values are the
median of nine runs.

| Type | 10 diagrams | 1,000 diagrams |
|---|---|---|
| `flowchart` | 95 ms | 233 ms |
| `sequenceDiagram` | 72 ms | 202 ms |
| `stateDiagram-v2` | 72 ms | 217 ms |
| `erDiagram` | 71 ms | 204 ms |
| `gantt` | 71 ms | 118 ms |
| `pie` | 68 ms | 111 ms |
| `treeView-beta` | 69 ms | 118 ms |
| `classDiagram` | 338 ms | 3714 ms |
| `mindmap` | 308 ms | 1220 ms |
| Mixed, no class diagrams | 88 ms | 223 ms |
| Mixed, one class diagram in ten | 302 ms | 791 ms |

The mix is flowchart, sequence, state, ER, and pie diagrams, plus either gantt
or class.

Class and mindmap diagrams stand apart because they never take the fast path.
merman accepts malformed bodies of those types, and of `block`, `kanban`, and
`eventmodeling`, so a "valid" from it would report a broken diagram as clean;
mermaid.js is always consulted instead (see
[parsing-vs-linting.md](parsing-vs-linting.md)). A file containing any one such
diagram pays mermaid.js startup, about 240 ms here, plus roughly 3.5 ms per
class diagram or 1 ms per mindmap. That is why two class diagrams in a
twenty-diagram file cost about as much as ten of them alone.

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

## History

The fast path arrived in v0.5.0. These figures are from that release, on
different hardware (Apple M4 Max, 64 GB, Node.js 22), so compare the two
columns with each other and not with the tables above. Same flowchart input as
[By diagram count](#by-diagram-count).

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

Parser parity is enforced in CI. The test set includes more than 25 valid and
more than 20 invalid diagrams across major Mermaid diagram types. CI fails if
the pipeline reports any of the invalid ones as clean, which is what happens
when merman accepts a diagram that mermaid.js rejects and nothing double-checks
it.

That fixture set is small. Before changing the pinned merman version, run the
wider differential probe:

```bash
pnpm -r build
pnpm probe:parity
```

It builds a corpus from the parity fixtures and every Mermaid block in tracked
Markdown, plus mutations of each that usually break it: a line missing its last
character, a dropped closing bracket, the body cut in half, a repeated header,
and junk lines such as `@@@@` or `-->` inserted at the end and in the middle.
mermaid.js decides which bodies are really broken. The probe reports how many
broken bodies the full pipeline reports as clean (which must be 0; the script
exits 1 otherwise), how many valid ones merman needlessly rejects, and which
broken bodies raw merman accepts, by diagram type. Pass
`--merman <package-dir>` to compare other merman releases installed outside the
repo, and `--json <file>` for per-body verdicts; see the header of
`scripts/parity-probe.mjs`.

On the merman 0.12.2 pin, the corpus is 2,319 bodies, 1,856 of them broken. The
pipeline reports none of them as clean, and merman rejects 33 valid bodies, which
then take the slow path.

## Reproduce

Build first (`pnpm -r build`); both scripts time the built CLI.

```bash
pnpm bench
```

```bash
pnpm bench:types
```

`pnpm bench` prints one run per size for the by-count table, and
`pnpm bench:types` prints the by-type table.
