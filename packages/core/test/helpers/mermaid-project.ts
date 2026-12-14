import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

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

/**
 * Write a throwaway project whose `node_modules/mermaid` is the real mermaid
 * 13 that core installs for its tests (the `mermaid-13` dev dependency), and
 * return its directory. A junction, so Windows needs no privilege for it.
 */
export async function makeMermaid13Project(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
  await mkdir(join(dir, 'node_modules'));
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture', dependencies: { mermaid: '*' } }),
  );
  const real = dirname(
    createRequire(import.meta.url).resolve('mermaid-13/package.json'),
  );
  await symlink(real, join(dir, 'node_modules', 'mermaid'), 'junction');
  return dir;
}

/**
 * Write a throwaway project whose `node_modules/mermaid` is a 13.0.0 stub with
 * `indexMjs` as its entry, and return its directory.
 */
export async function makeStubMermaid13Project(
  indexMjs: string,
): Promise<string> {
  const dir = await makeMermaidProject({ version: '13.0.0' });
  await writeFile(join(dir, 'node_modules', 'mermaid', 'index.mjs'), indexMjs);
  return dir;
}
