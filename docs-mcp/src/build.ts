// Writes the docs and their search index to dist/, for the Worker to bundle:
//   pnpm -r build && pnpm docs-site:build && pnpm docs-mcp:build
// Needs a Node that runs TypeScript, as .nvmrc's does.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildDocs } from './build-index.ts';
import type { IndexData } from './docs.ts';
import { SITE_DIST, readPages } from './read-pages.ts';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));

const sources = readPages(SITE_DIST);
if (sources.length === 0) {
  console.error(
    `No Markdown pages in ${SITE_DIST}. Run pnpm docs-site:build first.`,
  );
  process.exit(1);
}

const { text, postings, pages, sections, terms, offsets } = buildDocs(sources);
const data: IndexData = { pages, sections, terms, offsets };

mkdirSync(dist, { recursive: true });
writeFileSync(`${dist}docs.txt`, text);
writeFileSync(`${dist}index.txt`, JSON.stringify(data));
writeFileSync(`${dist}postings.bin`, postings);
console.log(
  `docs-mcp: ${pages.length} pages, ${sections.length} sections, ${terms.length} terms`,
);
