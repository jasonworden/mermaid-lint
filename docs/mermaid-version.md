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
  With a 13.x the fast parser and the bundled mermaid 12 are not used at
  all; see [mermaid 13 (beta)](mermaid-13.md).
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
