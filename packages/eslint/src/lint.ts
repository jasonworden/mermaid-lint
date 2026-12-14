import {
  ALL_RULE_IDS,
  type Diagnostic,
  type FenceMarker,
  type ResolvedRules,
  lintDocumentSync,
} from '@mermaid-lint/core';
import { NOT_READY } from './language.js';
import { getHandle } from './state.js';

/**
 * Every core rule at a reporting severity for the one shared pass. Each ESLint
 * rule then reports only its own findings, so ESLint's severity, not this
 * one, decides what the user sees.
 */
const ALL_ON: ResolvedRules = Object.fromEntries(
  ALL_RULE_IDS.map((id) => [id, 'error']),
) as ResolvedRules;

/**
 * Core's pass per source code object. ESLint gives every rule the same object
 * for a file, so the first rule to run lints the file and the rest read this.
 */
const cache = new WeakMap<object, Diagnostic[]>();

/**
 * Core's diagnostics for one file, in file coordinates: block diagnostics,
 * then document-level ones. Computed once per `sourceCode`.
 *
 * @param kind - `'diagram'` lints the whole text as one diagram, whatever the
 *   file is called (a processor's virtual file may be `doc.md/0_0.mermaid`);
 *   `'markdown'` lints the mermaid fences in it.
 * @throws {Error} if `preload()` has not resolved.
 */
export function diagnosticsFor(
  sourceCode: object,
  path: string,
  text: string,
  kind: 'diagram' | 'markdown',
  fences: FenceMarker[] | undefined,
): Diagnostic[] {
  const cached = cache.get(sourceCode);
  if (cached) return cached;
  const handle = getHandle();
  if (handle === undefined) throw new Error(NOT_READY);
  // Core reads a `.mmd` path as "the whole text is one diagram". Appending
  // keeps the directory, which rules that resolve relative paths read.
  const corePath =
    kind === 'diagram' && !path.endsWith('.mmd') ? `${path}.mmd` : path;
  const result = lintDocumentSync(
    corePath,
    text,
    handle,
    fences ? { fences } : {},
    ALL_ON,
  );
  const diagnostics = [
    ...result.blocks.flatMap((b) => b.diagnostics),
    ...result.document,
  ];
  cache.set(sourceCode, diagnostics);
  return diagnostics;
}
