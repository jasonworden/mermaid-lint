# mermaid 13 (beta)

mermaid 13 is a rewrite of mermaid's parsers and is in beta upstream.
mermaid-lint still bundles mermaid 12, and validates with it by default. If
your project installs a mermaid 13, you can lint with that instead. This
support is experimental.

## Turning it on

Install a mermaid 13 in the project you lint, and set `"mermaid": "project"`
in your mermaid-lint config:

```sh
npm install --save-dev mermaid@v13-beta
```

```json
{ "mermaid": "project" }
```

Nothing else changes: the same setting picks a 12.x copy if that is what the
project installs. [Matching your mermaid version](mermaid-version.md) covers
where `mermaid` is looked up from, the adapter options (markdownlint, remark,
textlint, Jest, Vitest), and the trust rules of the MCP server and VS Code.

The ESLint plugin, [`@mermaid-lint/eslint-plugin`](../packages/eslint/README.md),
works only with mermaid 13 and needs no `"mermaid"` setting: it always lints
with the project's mermaid, which its config loads with
`await mermaidLint.preload()`. It validates through the synchronous path
described [below](#the-synchronous-path), so its verdicts can differ from the
CLI's on some gantt diagrams.

To check which version a run used, look for the note the CLI prints on stderr
(`note: using project mermaid 13.0.0-beta.6; mermaid 13 support is experimental, and its verdicts can differ from mermaid 12's`),
`versions.mermaid` in `--format json`, or `mermaid-lint doctor`.

## Which parser decides

**Only mermaid 13.** With a mermaid 13 project:

- The Rust/WASM fast parser (merman) is not run. Its verdicts were checked
  against mermaid 12 only.
- The bundled mermaid 12 is not loaded, and neither is jsdom.
- Every diagram goes to mermaid 13's `parse`, and its answer is the verdict.

This is faster than the default pipeline, not slower; see
[Performance](#performance).

The semantic rules are mermaid-lint's own and do not use a parser, so they
run as they do on 12.

### Why the fast parser is not used

merman exists because mermaid 12 is slow to start in Node: it needs jsdom, and
its first use costs about 225 ms. The default pipeline asks merman first and
loads mermaid 12 only when it has to. With mermaid 13 that reason is gone, and
keeping merman would make verdicts worse:

- **mermaid 13 is as fast as the shortcut.** It needs no DOM, starts in about
  the time merman does, and parses a diagram faster (see
  [Performance](#performance)).
- **merman follows mermaid 12.** Its verdicts were only checked against the
  bundled 12.4.1. A diagram it accepted on the fast path would get mermaid
  12's verdict in a run you asked mermaid 13 to judge, and the two disagree on
  some input (see [below](#verdicts-can-differ-from-mermaid-12)).
- **merman accepts some input mermaid rejects.** The default pipeline guards
  against that with a list of known cases, each found by comparing merman
  with mermaid 12. None of that list has been checked against 13.
- **It is the rule for 12.x too.** A project copy of any version other than
  the bundled one already skips the fast path, for the same reason.

The default pipeline is unchanged: without a mermaid 13 project, merman still
runs first.

## What is different

| | mermaid 12 (default) | mermaid 13 project |
| --- | --- | --- |
| Verdict | merman, then mermaid 12 | mermaid 13 |
| Error message | mermaid-lint's translation | mermaid 13's own |
| `raw` text, suggestion, syntax quick-fix | Yes | No |
| Errors reported per diagram | One | One (the first mermaid reports) |
| Semantic rules, suppression directives | Yes | Yes |
| `--fix`, `fmt`, the Prettier plugin | Yes | Yes |
| mermaid 13's own warnings | n/a | Not reported |

- **Line numbers in messages.** mermaid 13 writes "at line N" in some
  messages, counting within the diagram. Where N is the line the error is on,
  mermaid-lint writes "here" instead, because inside a Markdown fence N is not
  a line of the file. The diagnostic's own line and column are file positions,
  as always.
- **Unknown diagram types.** A block whose type mermaid 13 does not detect is
  reported at the block with mermaid's "No diagram type detected" message.

## Verdicts can differ from mermaid 12

A diagram that passes on 13 can fail in a renderer that still runs 12 (GitHub
and most docs sites, at the time of writing), and the other way round. Lint
with the version your diagrams are rendered with.

A comparison of `13.0.0-beta.5` with 12.4.1 over about 6,300 diagram bodies
found the two agree on 99.8% of verdicts. The differences found:

| Input | mermaid 12 | mermaid 13 |
| --- | --- | --- |
| C4 with an unclosed argument list (`Person(a, "b"`) | accepts | rejects |
| xychart with no plot | accepts | rejects |
| requirementDiagram with trailing whitespace | rejects | accepts |
| A `%%` comment above front matter | rejects | accepts |

The full findings are in
[#229](https://github.com/jasonworden/mermaid-lint/issues/229).

## The synchronous path

The ESLint plugin cannot await, so it validates with mermaid 13's `renderSync`
instead of `parse`. `scripts/sync13-probe.mjs` holds the two to each other on
a wider corpus than the parity fixtures: every Mermaid fence in mermaid's own
syntax docs, plus the corpus `pnpm probe:parity` builds (the fixtures, every
block in tracked Markdown, and their mutations). Both run on one mermaid 13,
and a difference in verdict, line, column or message is a disagreement.

Last run, on `mermaid@13.0.0-beta.6` and the docs at that tag
(`packages/docs`, commit `732e564`):

| Corpus | Bodies | Accepted | Rejected | Disagreements |
| --- | --- | --- | --- | --- |
| mermaid's syntax docs | 692 | 690 | 2 | 0 |
| Parity corpus | 8,087 | 1,876 | 6,211 | 7 |

The docs fence their examples as `mermaid-example`, which the extractor does
not read, so the probe reads that (and `mermaid-nocode`) as `mermaid`. The
probe lists the seven below as known and exits 1 only on a new disagreement,
so this run exits 0 (7 known, 0 new).

All seven are gantt diagrams that `renderSync` rejects and `parse` accepts: a
task with no start (`Task A : 20`), a trailing comma after a task's last field,
too many fields. mermaid compiles gantt tasks when it renders, not when it
parses, so only the render path reports them. The two paths agree on every
other diagram type. The synchronous path is the stricter one here: it reports
what a renderer would fail on, which the async path (and so the CLI and the
other adapters) does not. The ESLint plugin uses `renderSync`; the CLI and the
other adapters use `parse`; so on these gantt defects ESLint reports an error
the CLI does not. The difference is pinned in
`packages/core/test/validate13-sync.test.ts`, which fails if a mermaid release
changes either side.

To rerun it, build, clone the docs outside the repo, and pass the directory:

```sh
pnpm -r build
git clone --depth 1 --filter=blob:none --sparse \
  --branch mermaid@13.0.0-beta.6 https://github.com/mermaid-js/mermaid <dir>
git -C <dir> sparse-checkout set packages/docs
pnpm probe:sync13 <dir>/packages/docs
```

Use the tag that matches the `mermaid-13` version core installs. The docs are
data: nothing in the clone is run.

## Performance

mermaid 13 on its own was faster than the default pipeline (merman, then
mermaid 12) everywhere it was measured.

Warm, semantic rules off on both sides, median of 5 passes:

| Input | Bodies | merman + mermaid 12 | mermaid 13 | Speed-up |
| --- | --- | --- | --- | --- |
| Real valid diagrams | 583 | 460 ms (0.79 ms each) | 20 ms (0.03 ms each) | 23× |
| All valid, mutated ones included | 2,166 | 3,656 ms (1.69 ms each) | 44 ms (0.02 ms each) | 83× |
| Broken | 4,086 | 6,332 ms (1.55 ms each) | 77 ms (0.02 ms each) | 82× |

Cold start, import plus one flowchart, median of 7 processes:

| | Time |
| --- | --- |
| Default pipeline, fast path only (merman) | 35 ms |
| Default pipeline, first diagram that falls back to mermaid 12 (loads jsdom) | 225 ms |
| mermaid 13 | 35 ms |

How to read these:

- **Measured on `mermaid@13.0.0-beta.5`**, against mermaid-lint 0.58.0
  (mermaid 12.4.1, merman 0.12.2), on an Apple M5 Pro with Node 26.5. They
  have not been re-measured on a later beta or a later mermaid-lint, which
  sends more diagrams to mermaid 12 than 0.58.0 did.
- **The corpus overstates the gain for most repos.** It covers every diagram
  type about evenly, and many types always go to mermaid 12. A repo of valid
  flowcharts and sequence diagrams mostly takes the fast path, where the
  difference is about 0.09 ms against 0.03 ms per diagram.
- **What you would notice** is the 225 ms load of mermaid 12, paid once per
  process by the first diagram that needs it, and files with many class, block
  or mindmap diagrams.
- **CLI wall time was not measured.** Process start and file discovery are the
  same for both.

## Limits

- **Betas can break it.** It is tested against `13.0.0-beta.6`, and upstream
  says APIs can change between builds. A build that no longer exports
  `createMermaid` is a config error, not a silent fallback to 12.
- **12.x and 13.x only.** Any other major is a config error.
- **The ESLint plugin is 13 only.** Its `preload()` rejects a project on
  mermaid 12; ESLint cannot await mermaid 12's `parse`.
- **Not in the browser.** The [playground](https://mermaidlint.com/playground/)
  and `@mermaid-lint/core/browser` validate with mermaid 12.
- **Not the default yet.** mermaid-lint will move to 13 once it is the
  `latest` release and the major renderers have moved; the plan is in
  [#229](https://github.com/jasonworden/mermaid-lint/issues/229).
