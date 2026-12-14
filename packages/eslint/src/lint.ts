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
 * The opening of a comment `@eslint/markdown`'s processor injects, matched as
 * it matches them. Sticky: it tests only at `lastIndex`.
 */
const INJECTED = /\/\*\s*(?:eslint\b|global\s)/y;

/**
 * `@eslint/markdown`'s processor puts each `<!-- eslint... -->` or
 * `<!-- global ... -->` comment directly above a fence on lines of its own
 * before the body, as `/* ... *\/`. mermaid fails on such a line, and the
 * processor drops every message on one, so a broken fence would pass.
 * Blanking those lines keeps the line count, so every position holds.
 * Only the leading lines are read, and only when the text opens with `/*`.
 */
function blankInjectedComments(text: string): string {
  let start = 0;
  for (;;) {
    INJECTED.lastIndex = start;
    if (!INJECTED.test(text)) break;
    const close = text.indexOf('*/', start + 2);
    if (close === -1 || text[close + 2] !== '\n') break;
    start = close + 3;
  }
  if (start === 0) return text;
  return text.slice(0, start).replace(/[^\n]/g, '') + text.slice(start);
}

/**
 * Core's diagnostics for one file, in file coordinates: block diagnostics,
 * then document-level ones. Computed once per `sourceCode`.
 *
 * @param kind - `'diagram'` lints the whole text as one diagram, whatever the
 *   file is called; `'fence'` does too, for a processor's virtual file
 *   (`doc.md/0_0.mermaid`), after blanking the comment lines the processor
 *   put above the body; `'markdown'` lints the mermaid fences in it.
 * @throws {Error} if `preload()` has not resolved.
 */
export function diagnosticsFor(
  sourceCode: object,
  path: string,
  text: string,
  kind: 'diagram' | 'fence' | 'markdown',
  fences: FenceMarker[] | undefined,
): Diagnostic[] {
  const cached = cache.get(sourceCode);
  if (cached) return cached;
  const handle = getHandle();
  if (handle === undefined) throw new Error(NOT_READY);
  // Core reads a `.mmd` path as "the whole text is one diagram". Appending
  // keeps the directory, which rules that resolve relative paths read.
  const corePath =
    kind !== 'markdown' && !path.endsWith('.mmd') ? `${path}.mmd` : path;
  const result = lintDocumentSync(
    corePath,
    kind === 'fence' ? blankInjectedComments(text) : text,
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
