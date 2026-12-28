# mermaid-lint

<img src="https://raw.githubusercontent.com/jasonworden/mermaid-lint/main/packages/core/assets/favicon.svg" alt="" width="64" align="right">

Checks the Mermaid diagrams in your Markdown with mermaid.js itself, so a typo
fails your build instead of reaching a reader. It also fixes and formats them.

**[Full docs and examples →](https://mermaidlint.com)**

[![@mermaid-lint/cli downloads](https://img.shields.io/npm/dm/@mermaid-lint/cli?label=%40mermaid-lint%2Fcli%20downloads)](https://www.npmjs.com/package/@mermaid-lint/cli)

## Install

```bash
npm install --save-dev mermaid-lint
```

Then, from your project:

```bash
npx mermaid-lint          # lint every diagram in your git-tracked Markdown
npx mermaid-lint check    # lint, and check the layout: the one for CI
npx mermaid-lint fix      # fix and format what it can, in place
```

Installing it pins the version in your lockfile, so CI and your machine run the
same one. To try it first, `npx mermaid-lint` also works with nothing installed.

It needs Node.js 22.12 or later. Every command and option is in the
[CLI guide](https://mermaidlint.com/docs/cli/).

## The same tool as `@mermaid-lint/cli`

This package is [`@mermaid-lint/cli`](https://www.npmjs.com/package/@mermaid-lint/cli)
under a shorter name. It depends on the CLI at exactly its own version, runs it
and adds nothing, and the two are released together. If you already use
`@mermaid-lint/cli`, there is no need to switch.

The rule plugins and test adapters are packages of their own: see
[Packages](https://github.com/jasonworden/mermaid-lint#packages).
