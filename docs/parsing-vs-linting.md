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
   │      mermaid.js  (the real parser, authoritative)   mermaid-backend.ts
   │        parse(body) throws ──▶ syntax error  { message, line, col }
   │
   └── 2. LINT (any smells?) ──────────────────────────────────
          checkSemantics(block, rules)         semantic/ + rules.ts
            e.g. duplicate node IDs ──▶ finding  { rule, message, line, severity }
```

Two layers, two meanings:

1. **Parsing / "does it compile?"** — Stage 1 is **mermaid.js itself**, which
   is authoritative (it's the same parser the renderer uses): the bundled
   mermaid 13, or the project's own 13.x under `"mermaid": "project"`. Its
   `parse` needs no DOM and starts fast, so every diagram goes straight to it
   ([`mermaid-backend.ts`](../packages/core/src/mermaid-backend.ts)), and
   nothing else gives a verdict. A failure here is a **syntax error**
   (`severity: 'error'`) — the diagram is malformed and would not render.

   One parser means there is nothing to keep in agreement with it. What can
   still drift is mermaid itself, between releases, so
   `packages/core/test/parity.test.ts` pins its verdict on every fixture
   under `test/fixtures/parity/`, and a weekly job runs them against the
   latest mermaid 13.x. See
   [Matching your mermaid version](mermaid-version.md) for which mermaid
   decides.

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
`parse` returns a Promise. That single fact decides which host linters
`mermaid-lint` can plug into:

| Host | Rule model | Can it run our parser? |
|---|---|---|
| **markdownlint** | async custom rules | ✅ yes |
| **remark-lint** | async transforms | ✅ yes |
| **textlint** | rule may return a Promise | ✅ yes |
| **ESLint** | **synchronous** rules only | ✅ yes, by another route — the config awaits a one-time load, then mermaid validates synchronously ([`@mermaid-lint/eslint-plugin`](../packages/eslint/README.md); [#39](https://github.com/jasonworden/mermaid-lint/issues/39)) |
| **Biome** | GritQL *pattern matching*, or **synchronous** JavaScript rules (Developer Preview) | ❌ no — it lints Markdown with its own rules, but its plugins can't target Markdown ([#38](https://github.com/jasonworden/mermaid-lint/issues/38)) |

The pattern to notice: a host linter can only delegate to `mermaid-lint` if its
*own* rule execution model can await an async parse. ESLint and Biome treat a
rule as a synchronous tree-walk (the "lint" half of the picture) and have no
hook for "go parse this embedded sub-language with an async parser first".
That's not a Mermaid limitation — it's the parsing/linting boundary showing up
in tooling architecture.

ESLint has one way around it. An ESLint config file can `await`, so
`await mermaidLint.preload()` loads mermaid (the copy mermaid-lint bundles, or
the project's) once, before any rule runs. After that load, mermaid's
`renderSync` validates a diagram synchronously, with no DOM, so the rules
never wait. See
[The synchronous path](mermaid-version.md#the-synchronous-path), and
[ESLint plugin design](eslint-plugin-design.md) for the decisions behind the
plugin.

## Takeaways

- **Parse before you lint.** Well-formedness is a precondition for every other
  check; a parse error is categorically different from a style warning.
- **Errors vs. warnings mirror compile-vs-lint.** In `mermaid-lint`, syntax =
  error (won't render), semantics = warning (renders, but suspect). The split
  is a default, not a law: a semantic rule may be `error` when the finding is
  unambiguous. `duplicate-ids` is an `error` because a conflicting label is
  silently dropped, and nothing in the parse says so.
- **Async parsing is the architectural pivot.** Whether a linter can host
  `mermaid-lint` comes down to whether its rule model can await the parse.
  ESLint cannot, and works only because the parse no longer needs awaiting
  there: after a one-time async preload in its config, mermaid validates
  synchronously.
