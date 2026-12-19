// A throwaway project whose `node_modules/mermaid` is the mermaid 12 core
// tests its legacy pipeline against (the dev-only `mermaid-12`), as
// `makeMermaid12Project` does for core's tests. Core bundles mermaid 13, so a
// script that measures the legacy pipeline (merman, then mermaid 12 on jsdom)
// names this project as its mermaid source.
import { mkdir, mkdtemp, realpath, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * @param {string} root The repository root.
 * @returns {Promise<{ from: 'project', baseDir: string }>} The mermaid source
 *   to pass as `{ mermaid }`.
 */
export async function mermaid12Source(root) {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'mermaid-12-')));
  await mkdir(join(project, 'node_modules'));
  const real = dirname(
    createRequire(join(root, 'packages/core/package.json')).resolve(
      'mermaid-12/package.json',
    ),
  );
  await symlink(real, join(project, 'node_modules', 'mermaid'), 'junction');
  return { from: 'project', baseDir: project };
}
