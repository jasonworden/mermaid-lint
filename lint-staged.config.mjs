import { existsSync } from 'node:fs';

// Our own CLI, from this checkout's build, so a commit is checked by the code
// it ships with. Run before `pnpm -r build` and it can't be: skip with a note,
// and leave the check to CI's `pnpm lint:mermaid`.
const cli = 'packages/cli/dist/cli.js';

export default {
  '*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,json,jsonc}': 'biome check --write',
  // `--changed` rather than the staged paths lint-staged would append: it
  // applies .mermaidlintrc.json's `ignore` (the deliberately broken test
  // fixtures) and exits 0 when nothing is left, where naming only ignored
  // files exits 2. lint-staged hides unstaged edits while this runs, so the
  // changed files are the staged ones; `fmt` rewrites them and lint-staged
  // stages the result.
  '*.{md,mdx,markdown,mdoc,markdoc,mmd,mermaid}': () => {
    if (!existsSync(cli)) {
      console.warn(
        `mermaid-lint: ${cli} not built; skipping. Run \`pnpm -r build\`.`,
      );
      return [];
    }
    return [`node ${cli} fmt --changed`, `node ${cli} --changed`];
  },
};
