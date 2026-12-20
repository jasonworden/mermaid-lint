# Configuration

mermaid-lint auto-discovers a config file in your project root. Supported names (in priority order):

- `mermaid-lint.config.js` / `.cjs` / `.mjs`
- `.mermaidlintrc` / `.mermaidlintrc.json`
- `.mermaidlintrc.js` / `.cjs` / `.mjs`
- `package.json` → `"mermaidLint"` field

CLI flags always override config values. A starter template is provided at [`mermaid-lint.config.example.js`](../mermaid-lint.config.example.js).

```js
// mermaid-lint.config.js
export default {
  // Glob patterns to validate (used when no CLI paths given and --all not set)
  files: ['docs/**/*.md', '**/*.mmd'],

  // Glob patterns to exclude
  ignore: ['node_modules/**', 'dist/**'],

  // Treat semantic warnings as errors — equivalent to --strict
  strict: false,

  // false disables ALL semantic rules — equivalent to --no-semantic
  semantic: true,

  // Per-rule severity ('off' | 'warn' | 'error'), layered over the defaults.
  // Most rules default to 'warn'; 'duplicate-ids' defaults to 'error', and a
  // few to 'off'.
  rules: {
    'prefer-flowchart': 'warn',  // legacy `graph` keyword → prefer `flowchart`
    'require-direction': 'warn', // `flowchart`/`graph` with no direction (defaults to TD)
    'no-experimental': 'warn',   // `*-beta` diagram types (unstable syntax)
    'duplicate-ids': 'error',    // same node id, conflicting labels (wrong output)
    // A mermaid 13 warning code, 'mermaid/' and mermaid's code, apart from
    // 'mermaid-warnings' (the switch for every code); see mermaid 13 → Warnings.
    'mermaid/STYLE_UNKNOWN_NODE': 'off',
  },

  // 'text' (default), 'json', or 'sarif'
  format: 'text',

  // Code-fence markers to recognize. Defaults to both, matching CommonMark:
  //   'backtick' → ```mermaid … ```
  //   'tilde'    → ~~~mermaid … ~~~
  // Restrict to ['backtick'] to ignore tilde fences.
  fences: ['backtick', 'tilde'],

  // `mermaid-lint fmt` settings: one indentation level, 1-8 spaces or 'tab'
  // (default 4). `--indent` overrides it.
  fmt: { indent: 4 },

  // Which mermaid gives the verdict when the fast parser rejects a diagram:
  // 'bundled' (default) is the copy mermaid-lint ships; 'project' is the one
  // your project installs. See "Matching your mermaid version".
  mermaid: 'bundled',

  // Also render each diagram mermaid 13 parses, as a renderer would — like
  // --render. Off by default; ignored on mermaid 12. See mermaid 13 → Render check.
  render: false,
};
```

Or as JSON in `.mermaidlintrc.json`:

```json
{
  "files": ["docs/**/*.md"],
  "ignore": ["dist/**"],
  "strict": true
}
```

Or inline in `package.json`:

```json
{
  "mermaidLint": {
    "ignore": ["dist/**"],
    "strict": true
  }
}
```

A `rules` key is a rule id or a mermaid 13 warning code: `mermaid/` and the
code mermaid gives it, in capitals (`mermaid/SANKEY_INVALID_VALUE`). A code's
setting wins over `mermaid-warnings` either way, and any well-formed code is
accepted, since a newer mermaid 13 may add codes; a malformed one
(`mermaid/foo`) is a config error. See [mermaid 13](mermaid-13.md#warnings).

A key that names a rule a release removed is not an error. The CLI prints a
`config warning:` line on stderr that says when the rule was removed and why,
and the entry does nothing. With `"venn-no-sets": "error"`, say:

```text
config warning: rules names "venn-no-sets": rule "venn-no-sets" was removed in 0.84.0 because mermaid warns about a diagram with no sets itself; `mermaid/VENN_EMPTY` reports it now; delete the entry
```

[Removed rules](semantic-rules.md#removed-rules) lists them all.

`fmt.indent` (1 to 8 spaces, or `"tab"`; default `4`) is one indentation
level for `mermaid-lint fmt`, and for everything that formats through it: the
Prettier plugin and the MCP `format_mermaid` and `tidy_mermaid` tools. The
default is 4 because that is what most diagrams already use: of the examples
in mermaid 13.0.0's own syntax docs that indent at all, about two thirds
indent by 4 and a third by 2, so 4 changes the fewest lines the first time
`fmt` runs on an existing project. It has two costs. Prettier's own default is
2, and the Prettier plugin reads `fmt.indent` rather than `tabWidth`, so a
project on Prettier's defaults gets 4-space diagrams beside 2-space Markdown,
JSON and YAML (a diagram's front matter included, which `fmt` leaves as
written). And nested blocks get wide sooner, which shows most in a diagram
fenced inside a list item. A project that minds either sets
`"fmt": { "indent": 2 }`.

`render` (`true` or `false`, default `false`) turns on the render check: on
mermaid 13, a diagram `parse` accepts is also rendered, so what only a render
rejects (a gantt task with no start) is an error, and mermaid's warnings with
no position are reported at the diagram's first line. It costs about 0.1 ms a
diagram. The `--render` flag turns it on for one run; there is no flag to turn
it off when the config sets it. On mermaid 12 the key is accepted and does
nothing. Every host that reads the config file (the CLI, the MCP server, VS
Code) applies it; the markdownlint, remark, textlint, Jest and Vitest
integrations take a `render` option of their own. See
[mermaid 13 → Render check](mermaid-13.md#render-check).

To have the verdict come from the `mermaid` your project installs instead of the bundled copy, see [Matching your mermaid version](mermaid-version.md). The bundled copy is mermaid 13; a project on mermaid 12 is linted on the legacy pipeline. See [mermaid 13](mermaid-13.md).
