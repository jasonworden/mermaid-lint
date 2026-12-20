// Registers the browser host. Imported for its side effect by `browser.ts`.
//
// mermaid is browser code first and needs nothing from the page, so this is
// simpler than the Node host.
import { setHost } from './host.js';
import {
  type MermaidLike,
  type MermaidSource,
  MermaidSourceError,
} from './mermaid-types.js';

let _mermaid: Promise<MermaidLike> | undefined;

// An instance of its own, from mermaid 13's `createMermaid()`: the page's
// default instance and its configuration (theme, `securityLevel`) are never
// touched, and `parse` needs no `initialize`.
function loadMermaid(source: MermaidSource) {
  if (source.from !== 'bundled') {
    throw new MermaidSourceError(
      'mermaid is set to "project", but a browser has no project to resolve it from',
    );
  }
  _mermaid ??= import('mermaid')
    .then((mod) => {
      const create = (mod as { createMermaid?: () => unknown }).createMermaid;
      const mermaid = typeof create === 'function' ? create() : undefined;
      if (typeof (mermaid as MermaidLike | undefined)?.parse !== 'function') {
        throw new MermaidSourceError(
          'the bundled mermaid does not export createMermaid',
        );
      }
      return mermaid as MermaidLike;
    })
    .catch((err: unknown) => {
      _mermaid = undefined;
      throw err;
    });
  // Core depends on one exact mermaid 13, so that is the copy a bundler
  // resolves for this import.
  return _mermaid.then((mermaid) => ({ mermaid, major: 13 }));
}

setHost({
  loadMermaid: async (source) => loadMermaid(source),
});
