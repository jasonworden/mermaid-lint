# Parsing / compiling vs. linting

> A short conceptual guide to *why* `mermaid-lint` is built the way it is, and
> to the two very different questions a tool can ask about a piece of source.
> Written for learning and reasoning about the codebase — not API reference.

## Two different questions

Every tool that "checks" source code is really asking one (or both) of two
questions, and they are not the same:

| Question | Discipline | Failure means | Analogy |
|---|---|---|---|
| **"Is this well-formed?"** | Parsing / compiling | The input does not conform to the grammar — the tool literally cannot build a model of it. | `gcc` rejecting `int x = ;` |
| **"Is this *good*?"** | Linting | The input parses fine, but violates a higher-level rule of style, clarity, or semantics. | ESLint flagging an unused variable |

A useful way to hold it: **parsing decides whether a program *exists*; linting
critiques a program that already exists.** You cannot meaningfully lint what you
cannot parse — so parsing comes first, and a parse failure short-circuits the
rest.

## How a compiler frontend frames it

Classic compiler construction splits the "front end" into stages:

```
source text
   │  lexing        → tokens          ("words")
   │  parsing       → AST / CST       ("sentences" — grammar checked here)
   │  semantic pass → annotated tree  ("meaning" — types, scopes, references)
   ▼
intermediate representation → … → output
```

- **Lexing + parsing** answer *"is it well-formed?"*. A syntax error is raised
  here. The output is a tree (AST = abstract, or CST = concrete/lossless).
- **Semantic analysis** runs *after* a successful parse and answers questions
  the grammar can't: "is this variable declared?", "do these types match?".

A **linter** is essentially a tool that stops after parsing, walks the tree, and
applies a library of *opinions* — rules that are not required for the program to
exist, but that catch bugs and enforce consistency. ESLint, markdownlint,
remark-lint, and textlint are all "parse, then walk the tree and complain".

## How `mermaid-lint` maps onto this

`mermaid-lint` validates Mermaid diagrams, and it deliberately separates the two
questions. The pipeline lives in
[`packages/core/src/validate.ts`](../packages/core/src/validate.ts):

```
diagram body
   │
   ├── 1. PARSE (well-formed?) ────────────────────────────────
   │      mermaid.js  (the real parser, authoritative)   validate13.ts
   │        parse(body) throws ──▶ syntax error  { message, line, col }
   │
   └── 2. LINT (any smells?) ──────────────────────────────────
          checkSemantics(block, rules)         semantic/ + rules.ts
            e.g. duplicate node IDs ──▶ finding  { rule, message, line, severity }
```

Two layers, two meanings:

1. **Parsing / "does it compile?"** — Stage 1 is **mermaid.js itself**, which
   is authoritative (it's the same parser the renderer uses). By default that
   is the bundled mermaid 13, whose `parse` needs no DOM and starts fast, so
   every diagram goes straight to it
   ([`validate13.ts`](../packages/core/src/validate13.ts)). A failure here is a
   **syntax error** (`severity: 'error'`) — the diagram is malformed and would
   not render.

   **The legacy mermaid 12 pipeline is two-tier.** A project that installs
   mermaid 12 and sets `"mermaid": "project"` runs it (see
   [mermaid 13](mermaid-13.md#linting-with-mermaid-12)). mermaid 12 is slow to
   start in Node (it needs jsdom), so **merman**
   ([`merman.ts`](../packages/core/src/merman.ts)), a fast Rust/WASM parser,
   runs first; when it can't give a confident *valid* verdict, `mermaid-lint`
   falls back to mermaid 12. The rest of this item is about that pipeline.

   The asymmetry between the two tiers is worth stating plainly, because only
   one direction is safe. merman **rejecting** a valid diagram costs nothing but
   the fallback, which then overrules it. merman **accepting** an invalid one is
   unrecoverable: the fast path returns before mermaid.js is ever consulted, so
   a diagram that cannot render is reported as clean. That is why the fast path
   asks a second question before trusting a `valid` verdict — see
   `mermanVerdictIsTrustworthy` in
   [`validate.ts`](../packages/core/src/validate.ts). The gaps
   ([#153](https://github.com/jasonworden/mermaid-lint/issues/153),
   [#387](https://github.com/jasonworden/mermaid-lint/pull/387)) are of three
   kinds.

   - **A whole diagram type.** Where merman is loose in many unrelated ways,
     the type never takes the fast path: class diagrams (a line of stray
     punctuation is skipped rather than rejected), `block`, `mindmap`,
     `kanban`, `eventmodeling`, `agentflow`, C4, `quadrantChart`, `xychart`,
     `requirementDiagram`, `ishikawa`, `radar-beta`, `treemap`, `wardley-beta`,
     and the railroad family. The header is matched by prefix and without
     regard to letter case, as mermaid detects it.
   - **A construct, in any type.** A diagram that uses one of these goes to
     mermaid.js: a `%%{...}%%` directive, a frontmatter block, a `@{...}` data
     block, a `click` statement, an `accTitle` or `accDescr` in anything but
     the plain `accTitle: text` form, a `%%` comment that is empty or follows
     other text on its line, an empty string (`""`), whitespace other than a
     space or a tab, a carriage return without a line feed, and an id that
     names a member of every JavaScript object (`constructor`, `__proto__`).
     merman also trims each line before reading it and most of mermaid's
     grammars do not, so a line ending in a space, a tab, a comma or a colon
     counts as such a construct.
   - **One recognizable shape.** Only that shape defects and the type keeps
     its fast path: a flowchart direction outside `TB TD BT RL LR v ^ < >`, a
     `subgraph` title whose `[` is never closed, a header line that appears
     twice, and a `classDef`/`style`/`linkStyle`/`class` statement in anything
     but its plain form (too few arguments, a stray quote, a misplaced `;`, or
     a place after a `;` on another statement's line). The types most people
     write are never listed as untrusted, so each has a few more shapes of its
     own:
     - flowchart: an empty label (`A[]`), a space between an id and its shape
       (`A [x]`), a `subgraph` with no name or with a comma or parenthesis in
       it, the word `call` outside a label, a keyword in a style value
       (`fill:default`), a `linkStyle` with a leading-zero edge number or with
       a `#` color before its closing `;`;
     - gitGraph: a `branch` name that starts with a digit or a keyword
       (`branch 1`, `branch commit`);
     - state: two colons on a line (`note left of A : a:b`), a floating
       `note "text" as N`, a note not written `note left of <id>` or
       `note right of <id>`, a `classDef` name that is not a plain word or
       starts with `default`;
     - sequence: a `-` glued to `x`, `X` or `|` after an arrowhead
       (`A ->> -x: b`);
     - ER: a colon followed by a digit (`A ||--o{ B : 12`, `A:::12`), a dot in
       a `classDef` or `style` statement;
     - gantt: any mention of `topAxis`.

     Most of these tests are broader than the defect they look for, so some
     valid diagrams take the fallback as well.

   That check is a floor, not a proof — it cannot cover a gap nobody has hit
   yet. The backstop is `parity.test.ts`, which asserts the *pipeline* rejects
   every fixture in `test/fixtures/parity/invalid/`. Adding a diagram type there
   is what makes the next false positive a CI failure instead of silence.

2. **Linting / "is it good?"** — Stage 2,
   [`checkSemantics`](../packages/core/src/semantic/index.ts), runs a set of rules over
   a diagram that *does* parse: the legacy `graph` keyword, a missing direction,
   experimental diagram types, duplicate IDs with conflicting labels, duplicate or
   self-looping edges, empty node labels, orphaned nodes, unbalanced sequence
   activations, and duplicate class methods, among similar smells. Each
   rule carries a **per-rule severity** resolved from
   [`rules.ts`](../packages/core/src/rules.ts) (`off` | `warn` | `error`),
   following [Biome's model](https://biomejs.dev/linter/): most rules default to
   `warn` (the diagram renders, but something is suboptimal), while a rule whose
   violation is unambiguously wrong (e.g. `duplicate-ids`, where a conflicting
   label is silently dropped) defaults to `error`. `warn` findings are advisory
   and only fail the run under `strict`; `error` findings fail it outright.
   Users tune any rule via the `rules` config key or suppress one in-diagram
   with `%% mermaid-lint-disable-next-line <rule>: <reason>` (see the README
   for the full directive table).

The shared [`markdown-adapter.ts`](../packages/core/src/markdown-adapter.ts)
normalizes both into one `Diagnostic` shape (`error` | `warning`), so every
integration reports them consistently.

## Why this distinction drives the integration design

The parse step is **asynchronous**: mermaid.js is imported dynamically and its
`parse` returns a Promise (and mermaid 12 also needs a DOM, for which
`mermaid-lint` bootstraps `jsdom`). That single fact decides which host
linters `mermaid-lint` can plug into:

| Host | Rule model | Can it run our parser? |
|---|---|---|
| **markdownlint** | async custom rules | ✅ yes |
| **remark-lint** | async transforms | ✅ yes |
| **textlint** | rule may return a Promise | ✅ yes |
| **ESLint** | **synchronous** rules only | ⚠️ mermaid 13 only — the config awaits a one-time load, then mermaid 13 validates synchronously ([`@mermaid-lint/eslint-plugin`](../packages/eslint/README.md), a beta); mermaid 12 can't run inside a rule ([#39](https://github.com/jasonworden/mermaid-lint/issues/39)) |
| **Biome** | GritQL *pattern matching*; no Markdown linting yet | ❌ no — can't invoke an external async validator ([#38](https://github.com/jasonworden/mermaid-lint/issues/38)) |

The pattern to notice: a host linter can only delegate to `mermaid-lint` if its
*own* rule execution model can await an async parse. ESLint and Biome treat a
rule as a synchronous tree-walk (the "lint" half of the picture) and have no
hook for "go parse this embedded sub-language with a heavyweight async parser
first". That's not a Mermaid limitation — it's the parsing/linting boundary
showing up in tooling architecture.

ESLint has one way around it, and only for mermaid 13. An ESLint config file
can `await`, so `await mermaidLint.preload()` loads mermaid 13 (the copy
mermaid-lint bundles, or the project's) once, before any rule runs. After that load, mermaid 13's `renderSync`
validates a diagram synchronously, with no DOM, so the rules never wait.
mermaid 12 has no such call: it needs jsdom and an async `parse`, so ESLint
still cannot host it, and won't until ESLint rules can be async. See
[mermaid 13](mermaid-13.md#the-synchronous-path), and
[ESLint plugin design](eslint-plugin-design.md) for the decisions behind the
plugin.

## Takeaways

- **Parse before you lint.** Well-formedness is a precondition for every other
  check; a parse error is categorically different from a style warning.
- **Errors vs. warnings mirror compile-vs-lint.** In `mermaid-lint`, syntax =
  error (won't render), semantics = warning (renders, but suspect). The split
  is a default, not a law: a semantic rule may be `error` when the finding is
  unambiguous. `frontmatter-must-be-first` is the sharpest case — for several
  diagram types the parser accepts the diagram, but it will not render at all,
  so the only layer that can catch it is the semantic one. (mermaid 12 moved
  most types the other way: their parsers now reject it, and the rule steps
  aside for the syntax error. mermaid 13 reads front matter below a comment
  and draws the diagram, so there the rule is `off` by default, a portability
  check to turn on.)
- **Async parsing is the architectural pivot.** Whether a linter can host
  `mermaid-lint` comes down to whether its rule model can await the parse — the
  same reason `textlint` works with mermaid 12 and `ESLint` cannot. ESLint
  works only where the parse no longer needs awaiting: with mermaid 13, after
  a one-time async preload in its config.
