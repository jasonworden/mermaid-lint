// Registers the browser host. Imported for its side effect by `browser.ts`.
//
// Both engines are browser code first, so this is simpler than the Node host:
// merman's own entry loads its WASM, and mermaid finds a real DOM.
import { loadMermanWasmModule } from '@mermanjs/web-analysis';
import { type MermanResult, setHost } from './host.js';
import {
  type MermaidLike,
  type MermaidSource,
  MermaidSourceError,
} from './mermaid-types.js';

type MermanModule = Awaited<ReturnType<typeof loadMermanWasmModule>>;

let _merman: Promise<MermanModule> | undefined;

// The same wasm-bindgen module the Node host loads from disk, reached through
// the package's public entry, and called the same way (`validate(body)`), so
// both hosts get the same verdicts.
function loadMerman(): Promise<MermanModule> {
  _merman ??= (async () => {
    const module = await loadMermanWasmModule();
    await module.default();
    return module;
  })().catch((err: unknown) => {
    _merman = undefined;
    throw err;
  });
  return _merman;
}

async function validateWithMerman(body: string): Promise<MermanResult> {
  const merman = await loadMerman();
  try {
    const r = merman.validate(body) as unknown as MermanResult;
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

let _mermaid: Promise<MermaidLike> | undefined;

// `mermaid` is never initialized here. The page owns its configuration (theme,
// `securityLevel`), and this module must not loosen it: it shares the one
// mermaid instance the page renders with. `parse` needs no `initialize`.
function loadMermaid(source: MermaidSource) {
  if (source.from !== 'bundled') {
    throw new MermaidSourceError(
      'mermaid is set to "project", but a browser has no project to resolve it from',
    );
  }
  _mermaid ??= import('mermaid')
    .then((mod) => (mod.default ?? mod) as unknown as MermaidLike)
    .catch((err: unknown) => {
      _mermaid = undefined;
      throw err;
    });
  // `matchesBundled`: core depends on one exact mermaid version, so the copy a
  // bundler resolves for this import is the one merman was checked against.
  return _mermaid.then((mermaid) => ({ mermaid, matchesBundled: true }));
}

setHost({
  validateWithMerman,
  loadMermaid: async (source) => loadMermaid(source),
});
