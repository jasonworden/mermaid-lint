// `@mermaid-lint/core` is ESM-only and is not bundled (see `esbuild.mjs`). The
// VS Code host loads the extension entry as CommonJS, so core is marked
// `external` in esbuild and loaded here through a single cached dynamic
// `import()` — the standard CJS→ESM bridge. core and mermaid then resolve from
// node_modules at runtime, exactly as the CLI and the test suite do.
let cached: Promise<typeof import('@mermaid-lint/core')> | null = null;

export function loadCore(): Promise<typeof import('@mermaid-lint/core')> {
  if (!cached) cached = import('@mermaid-lint/core');
  return cached;
}
