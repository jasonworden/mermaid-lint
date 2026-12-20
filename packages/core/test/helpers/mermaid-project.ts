import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface MermaidProjectOptions {
  version: string;
  /** `parse` resolves when the text includes this; otherwise it throws. */
  accept?: string;
  /** `createMermaid()` returns an object with no `parse`. */
  noParse?: boolean;
}

/**
 * Write a throwaway project whose `node_modules/mermaid` is a stub shaped as
 * mermaid 13 is (`createMermaid()` giving an instance with `parse`), and
 * return its directory. A real temp dir rather than a committed fixture,
 * because the root `.gitignore` ignores `node_modules`.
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
    : `    async parse(text) {
      if (text.includes(${JSON.stringify(opts.accept ?? '')})) return {};
      throw Object.assign(new Error('stub rejects this'), {
        shortMessage: 'stub rejects this',
        line: 1,
        column: 1,
      });
    },
`;
  await writeFile(
    join(pkgDir, 'index.mjs'),
    `export function createMermaid() {
  return {
${parse}  };
}
`,
  );
  return dir;
}

/**
 * Write a throwaway project whose `node_modules/mermaid` is a real mermaid
 * that core installs, and return its directory. A junction, so Windows needs
 * no privilege for it.
 */
async function linkRealMermaid(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-lint-')));
  await mkdir(join(dir, 'node_modules'));
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture', dependencies: { mermaid: '*' } }),
  );
  const real = dirname(
    createRequire(import.meta.url).resolve('mermaid/package.json'),
  );
  await symlink(real, join(dir, 'node_modules', 'mermaid'), 'junction');
  return dir;
}

/**
 * A throwaway project that installs the real mermaid 13: the copy core
 * bundles, reached as a project's own.
 */
export function makeRealMermaidProject(): Promise<string> {
  return linkRealMermaid();
}

/**
 * A throwaway project on mermaid 12, which core refuses: a stub with the
 * version of the last mermaid 12 core linted with. It is never imported.
 */
export function makeUnsupportedMermaidProject(): Promise<string> {
  return makeMermaidProject({ version: '12.4.1' });
}

/**
 * Write a throwaway project whose `node_modules/mermaid` is a 13.0.0 stub with
 * `indexMjs` as its entry, and return its directory.
 */
export async function makeStubMermaidProject(
  indexMjs: string,
): Promise<string> {
  const dir = await makeMermaidProject({ version: '13.0.0' });
  await writeFile(join(dir, 'node_modules', 'mermaid', 'index.mjs'), indexMjs);
  return dir;
}
