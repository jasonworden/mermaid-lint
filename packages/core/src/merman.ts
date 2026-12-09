import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const _require = createRequire(import.meta.url);

/**
 * The slice of merman's wasm-bindgen glue this module calls.
 *
 * Declared here rather than imported because the glue is not in the package's
 * `exports` map, so TypeScript cannot resolve its types — see `loadGlue`.
 */
interface MermanGlue {
  default(init: { module_or_path: BufferSource }): Promise<unknown>;
  validate(source: string, optionsJson?: string | null): unknown;
}

let _gluePromise: Promise<MermanGlue> | null = null;

/**
 * Load merman's WASM and the wasm-bindgen glue that drives it.
 *
 * `@mermanjs/web-analysis` publishes a facade (its `.` export) that refuses to
 * initialize outside a browser, and upstream's Node packages (`@mermanjs/node`,
 * `@mermanjs/node-wasm`) only render — neither exposes `validate`. The WASM
 * itself has no such restriction, so this skips the facade and loads the glue
 * directly.
 *
 * Only the `.wasm` file is a public export (`./wasm`). The glue is found as its
 * sibling on disk, which is a layout assumption, not an API: that is why the
 * dependency is pinned to an exact version, and why `merman.test.ts` asserts
 * the shape of what comes back. Bump the version deliberately and expect that
 * test to be the first thing to fail if upstream moves the file.
 */
function loadGlue(): Promise<MermanGlue> {
  if (!_gluePromise) {
    _gluePromise = (async () => {
      const wasmPath = _require.resolve('@mermanjs/web-analysis/wasm');
      const gluePath = join(dirname(wasmPath), 'merman_wasm.js');
      const [glue, wasmBytes] = await Promise.all([
        import(pathToFileURL(gluePath).href) as Promise<MermanGlue>,
        readFile(wasmPath),
      ]);
      await glue.default({ module_or_path: wasmBytes });
      return glue;
    })().catch((e) => {
      _gluePromise = null;
      throw e;
    });
  }
  return _gluePromise;
}

/** @internal */
export interface MermanResult {
  valid: boolean;
  code_name: string;
  error?: string;
}

/** @internal */
export function isMermanUnsupported(r: MermanResult): boolean {
  return (
    r.code_name === 'MERMAN_NO_DIAGRAM' ||
    r.code_name === 'MERMAN_UNSUPPORTED_OPERATION'
  );
}

/** @internal */
export async function validateWithMerman(body: string): Promise<MermanResult> {
  const glue = await loadGlue();
  try {
    const r = glue.validate(body) as {
      valid: boolean;
      code_name: string;
      error?: string;
    };
    return {
      valid: r.valid,
      code_name: r.code_name,
      error: r.error || undefined,
    };
  } catch {
    return {
      valid: false,
      code_name: 'MERMAN_PANIC',
      error: 'merman panicked',
    };
  }
}
