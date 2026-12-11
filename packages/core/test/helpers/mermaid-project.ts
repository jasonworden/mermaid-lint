import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface MermaidProjectOptions {
  version: string;
  /** `parse` resolves when the text includes this; otherwise it throws. */
  accept?: string;
  throwOnInit?: boolean;
  noParse?: boolean;
}

/**
 * Write a throwaway project whose `node_modules/mermaid` is a stub, and return
 * its directory. A real temp dir rather than a committed fixture, because the
 * root `.gitignore` ignores `node_modules`.
 */
export async function makeMermaidProject(
  opts: MermaidProjectOptions,
): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
  const pkgDir = join(dir, 'node_modules', 'mermaid');
  await mkdir(pkgDir, { recursive: true });
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture', dependencies: { mermaid: '*' } }),
  );
  await writeFile(
    join(pkgDir, 'package.json'),
    JSON.stringify({
      name: 'mermaid',
      version: opts.version,
      type: 'module',
      exports: { '.': { default: './index.mjs' } },
    }),
  );
  const parse = opts.noParse
    ? ''
    : `  async parse(text) {
    if (text.includes(${JSON.stringify(opts.accept ?? '')})) return {};
    throw Object.assign(new Error('Parse error on line 1:\\nstub'), {
      hash: { loc: { first_line: 1, first_column: 0 } },
    });
  },
`;
  await writeFile(
    join(pkgDir, 'index.mjs'),
    `export default {
  initialize() {
${opts.throwOnInit ? "    throw new Error('boom');\n" : ''}  },
${parse}};
`,
  );
  return dir;
}
