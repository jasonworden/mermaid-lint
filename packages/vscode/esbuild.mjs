import { build } from 'esbuild';

await build({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'dist/extension.cjs',
  // `vscode` is provided by the host. `@mermaid-lint/core` is kept external,
  // NOT bundled: bundling it has not been tried. Leaving
  // core external lets it load from node_modules exactly as the CLI and test
  // suite do, where mermaid resolves normally. The bundle then contains only the thin
  // extension glue. (A self-contained publishable .vsix would ship core's
  // node_modules alongside dist/ — see README; publishing is out of scope here.)
  external: ['vscode', '@mermaid-lint/core'],
  logLevel: 'info',
});
