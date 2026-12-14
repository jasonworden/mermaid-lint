# Matching your mermaid version

By default a diagram that the fast parser rejects is judged by the `mermaid`
that mermaid-lint ships (12.4.1). If your docs are rendered with a different
12.x, set `"mermaid": "project"` so the verdict comes from the `mermaid`
package your project installs:

```json
{ "mermaid": "project" }
```

- **12.x, or 13.x as an experiment.** Any other major is a config error
  (`project mermaid 11.4.0 is not supported; mermaid-lint supports 12.x (tested with 12.4.1) and 13.x (experimental)`).
  For 13, see [mermaid 13](#mermaid-13-experimental) below.
  A project with no resolvable `mermaid` is also a config error (CLI exit 2).
  It never falls back to the bundled copy.
- **Slower, and a note.** For any version other than the bundled one the fast
  parser is skipped and every diagram goes to `mermaid.parse()`. The CLI
  prints one line on stderr (`note: using project mermaid X (tested with 12.4.1); line numbers may be off where mermaid changed its preprocessing`),
  except under `--format json` or `sarif`. `--format json` (of the lint run and
  of `check`) reports the version in use as `versions.mermaid`, and
  `mermaid-lint doctor` shows it. `check` and `fix` validate with it too, and
  `--cache` keeps its results apart by version.
- **Formatting never uses it.** `fmt`, the Prettier plugin and the MCP
  `format_mermaid` tool are whitespace-only and never load `mermaid`.

Where `mermaid` is looked up depends on the surface:

| Surface | Setting comes from | `mermaid` is resolved from |
| --- | --- | --- |
| CLI, MCP server, VS Code | the config file (`.mermaidlintrc*`, `mermaid-lint.config.*`, `package.json#mermaidLint`) | the config file's directory, walking up through `node_modules` (`NODE_PATH` and global folders are ignored) |
| markdownlint, remark, textlint, Jest, Vitest | the adapter's own option; `.mermaidlintrc` is not read | `process.cwd()` |

```js
// markdownlint (.markdownlint-cli2.mjs): per-rule config, on every rule
import mermaid from '@mermaid-lint/markdownlint';
export default {
  customRules: ['@mermaid-lint/markdownlint'],
  config: {
    default: true,
    ...Object.fromEntries(
      mermaid.map((rule) => [rule.names[0], { mermaid: 'project' }]),
    ),
  },
};

// remark: plugin option
//   .use(remarkLintMermaid, { mermaid: 'project' })

// textlint (.textlintrc.js): rule option
//   rules: { '@mermaid-lint/textlint': { mermaid: 'project' } }

// Jest / Vitest
defineMermaidTests({ mermaid: 'project' });
```

markdownlint takes the option per rule, which is why the example sets it on
every registered rule (`mermaid.all` in place of `mermaid` if you register them
all): a rule without it uses the bundled copy, so setting it only on
`mermaid-syntax` leaves the semantic rules running a second, bundled validation.

Every adapter rejects a value other than `'bundled'` or `'project'` with an
error, rather than quietly using the bundled copy.

**Trust.** Resolving a project's `mermaid` runs that package's code.

- **MCP server:** honors `"mermaid": "project"` only when started with
  `--allow-js-config`, and never for a `path` outside the server's own
  directory.
- **VS Code:** honors it (and JavaScript configs) only in a trusted workspace,
  and only when the config file and the resolved `mermaid` are both inside the
  workspace folder. Otherwise it uses the bundled copy and defaults, with a
  warning. An invalid value shows a config-error diagnostic on each `.mmd`
  file and each Markdown file with a Mermaid block.

**Package managers.** Resolution uses Node's own algorithm from the base
directory (`createRequire(base).resolve('mermaid')`), then loads the entry.

- **npm, Yarn classic, Bun:** flat `node_modules`; works.
- **pnpm:** works when `mermaid` is a direct dependency of the package whose
  directory is the base. A copy that is only transitive is not found, which is
  an error rather than a fallback.
- **Yarn Berry (Plug'n'Play):** works when mermaid-lint runs under the PnP
  runtime (`yarn mermaid-lint`, `yarn markdownlint-cli2`). Run outside it,
  resolution fails with an error that names PnP and says to run through `yarn`.
- **Monorepos:** resolution walks up from the base directory, so a config in a
  workspace package finds that package's `mermaid`; a root config finds the
  root's (under pnpm, only a root direct dependency).

If the bundled `mermaid` itself fails to load (a broken install), validation
now throws instead of reporting a syntax error.

## mermaid 13 (experimental)

mermaid 13 is in beta upstream, and mermaid-lint still bundles 12. If your
project installs a mermaid 13, `"mermaid": "project"` validates with it:

```sh
npm install --save-dev mermaid@v13-beta
```

```json
{ "mermaid": "project" }
```

What is different from a 12.x project copy:

- **mermaid 13 alone gives the verdict.** The fast parser and the bundled
  mermaid 12 are not consulted, so a diagram can pass here and still fail in a
  renderer that runs 12 (GitHub, most docs sites), and the other way round.
  The differences found so far are listed in
  [#229](https://github.com/jasonworden/mermaid-lint/issues/229).
- **Messages are mermaid 13's own.** There is no `raw` text, suggestion or
  syntax quick-fix for a parse error, and only the first error mermaid reports
  is shown. Where 13 writes "at line N" for the line the error is on, the
  message says "here", since N counts within the diagram and not the file.
- **Its warnings are not reported.** The semantic rules, suppression
  directives, `--fix` and `fmt` work as they do on 12.
- **The CLI note changes** to `note: using project mermaid X; mermaid 13 support is experimental, and its verdicts can differ from mermaid 12's`.
- **Betas can break it.** It is tested against `13.0.0-beta.6`; upstream says
  APIs can change between builds. A build that no longer exports
  `createMermaid` is a config error.
