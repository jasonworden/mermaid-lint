# Matching your mermaid version

By default every diagram is judged by the `mermaid` that mermaid-lint ships
(13.0.0). If your docs are rendered with a different release, set
`"mermaid": "project"` so the verdict comes from the `mermaid` package your
project installs:

```json
{ "mermaid": "project" }
```

## The version policy

- **Pinned by default.** mermaid-lint lints with the exact mermaid it ships,
  13.0.0, and every release is tested against that copy. So a verdict does
  not change when a project updates its own `mermaid`, and a project with no
  `mermaid` installed is linted the same way.
- **A hint when yours differs.** With no `mermaid` setting at all, the CLI
  reads the version of the `mermaid` your project installs (only its
  `package.json`; it never loads it), looked up where `"project"` would look.
  When that version is not the bundled one, it prints one line on stderr,
  except under `--format json` or `sarif`:
  - one it can lint with: `note: this project installs mermaid X; linting with the bundled 13.0.0. Set "mermaid": "project" to lint with yours, or "bundled" to silence this note`;
  - one it cannot: `note: this project installs mermaid X, which mermaid-lint cannot lint with; linting with the bundled 13.0.0. Set "mermaid": "bundled" to silence this note`.

  Writing `"mermaid": "bundled"` silences it. `mermaid-lint doctor` reports
  the same fact (`mermaid.installed` in `--format json`). Only the CLI says
  this: the adapters, the MCP server, VS Code and the ESLint plugin do not.
- **A floor for mermaid 13.** `"project"` takes 13.0.0 or any later 13.x. A
  13 prerelease is a config error
  (`project mermaid 13.0.0-beta.6 is a prerelease and is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0) and 12.x (legacy, tested with 12.4.1)`),
  because mermaid-lint relies on behavior only 13.0.0 and later have.
- **`"project"` is the opt-in.** Set it when your docs are rendered by a
  mermaid other than the bundled one and you want that mermaid's verdict.
- **mermaid 12 is legacy until v1.** A project on 12.x is linted on the legacy
  pipeline, which gets fixes, not features, and is removed at mermaid-lint v1.

## Using `"project"`

- **13.x from 13.0.0, or 12.x on the legacy pipeline.** Any other major is a
  config error
  (`project mermaid 11.4.0 is not supported; mermaid-lint supports 13.x from 13.0.0 (tested with 13.0.0) and 12.x (legacy, tested with 12.4.1)`),
  and so is a 13 prerelease.
  A project on mermaid 12 is validated the way mermaid-lint worked before it
  moved to 13; see [mermaid 13](mermaid-13.md#linting-with-mermaid-12).
  A project with no resolvable `mermaid` is also a config error (CLI exit 2).
  It never falls back to the bundled copy.
- **A note.** For any version other than the bundled one the CLI prints one
  line on stderr, except under `--format json` or `sarif`:
  - another 13.x: `note: using project mermaid X (tested with 13.0.0)`;
  - 12.4.1: `note: using project mermaid 12.4.1 on the legacy mermaid 12 pipeline; its verdicts can differ from mermaid 13's, the default`;
  - another 12.x: `note: using project mermaid X on the legacy mermaid 12 pipeline (tested with 12.4.1); line numbers may be off where mermaid changed its preprocessing`.

  `--format json` (of the lint run and of `check`) reports the version in use
  as `versions.mermaid`, and `mermaid-lint doctor` shows it. `check` and `fix`
  validate with it too, and `--cache` keeps its results apart by version.
- **Formatting never uses it.** `fmt`, the Prettier plugin and the MCP
  `format_mermaid` tool are whitespace-only and never load `mermaid`.

Where `mermaid` is looked up depends on the surface:

| Surface | Setting comes from | `mermaid` is resolved from |
| --- | --- | --- |
| CLI, MCP server, VS Code | the config file (`.mermaidlintrc*`, `mermaid-lint.config.*`, `package.json#mermaidLint`) | the config file's directory, walking up through `node_modules` (`NODE_PATH` and global folders are ignored) |
| markdownlint, remark, textlint, Jest, Vitest | the adapter's own option; `.mermaidlintrc` is not read | `process.cwd()` |
| ESLint plugin (beta) | `preload()`'s option; `.mermaidlintrc` is not read | `preload()`'s `cwd`, or `process.cwd()`; mermaid 13 only |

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

// ESLint (eslint.config.mjs)
await mermaidLint.preload({ mermaid: 'project', cwd: import.meta.dirname });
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
