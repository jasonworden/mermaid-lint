import {
  ALL_RULE_IDS,
  type Diagnostic,
  type FenceMarker,
  type ResolvedRules,
  type RuleId,
  coversMermaidWarnings,
  defaultSeverityOn,
  lintDocumentSync,
  overlappingMermaidWarnings,
  resolveRules,
} from '@mermaid-lint/core';
import { injectedComments } from './injected.js';
import { NOT_READY } from './language.js';
import { getHandle } from './state.js';

/**
 * Whether mermaid 13 reports a rule's defect itself, as a warning, and the
 * rule is `off` by default there for that reason (`venn-no-sets`, which
 * mermaid 13 reports as `mermaid/VENN_EMPTY`).
 */
function mermaid13ReportsIt(id: RuleId): boolean {
  return (
    defaultSeverityOn(id, 13) === 'off' &&
    defaultSeverityOn(id, 12) !== 'off' &&
    overlappingMermaidWarnings(id).length > 0
  );
}

/**
 * Every core rule at a reporting severity for the one shared pass. Each ESLint
 * rule then reports only its own findings, so ESLint's severity, not this
 * one, decides what the user sees. It is the shared pass's `rules`
 * configuration, adjusted per file by {@link rulesFor}, so a rule that is off
 * by default on mermaid 13 for being no defect there
 * (`frontmatter-must-be-first`) runs too.
 *
 * The rules mermaid 13 reports itself stay at their defaults, `off` on 13, so
 * `mermaid-lint/mermaid-warnings` reports each defect: a rule cannot read
 * another rule's ESLint severity, and with the rule on, core would drop
 * mermaid's warning for it, so `configs.recommended`, which turns the rule
 * off, would report the defect nowhere.
 */
const ALL_ON: Readonly<Record<string, 'error'>> = Object.fromEntries(
  ALL_RULE_IDS.filter((id) => !mermaid13ReportsIt(id)).map((id) => [
    id,
    'error',
  ]),
);

/**
 * The core rule ids whose ESLint rule is on for a source code object. ESLint
 * calls every enabled rule's `create` for a file before any listener runs, so
 * the set is complete by the time the first rule asks for the pass.
 */
const active = new WeakMap<object, Set<string>>();

/**
 * Record that the ESLint rule for core rule `id` is on for `sourceCode`.
 * Called from each rule's `create`.
 */
export function markActive(sourceCode: object, id: string): void {
  let ids = active.get(sourceCode);
  if (ids === undefined) {
    ids = new Set();
    active.set(sourceCode, ids);
  }
  ids.add(id);
}

/**
 * {@link ALL_ON} for one file: a rule whose finding stands in for a mermaid
 * warning (`coversMermaidWarnings`) is `off` when its ESLint rule is, so core
 * keeps the warning and `mermaid-lint/mermaid-warnings` reports it, as the CLI
 * does with that rule `off`. With the rule on, core leaves the warning out and
 * the rule reports the defect once.
 */
function rulesFor(ids: ReadonlySet<string> | undefined): ResolvedRules {
  // Through `resolveRules`, so a rule left out stays at its default for the
  // major that parses the block (see `ResolvedRules`).
  const rules: Record<string, 'error' | 'off'> = { ...ALL_ON };
  for (const id of ALL_RULE_IDS) {
    if (coversMermaidWarnings(id) && !mermaid13ReportsIt(id) && !ids?.has(id)) {
      rules[id] = 'off';
    }
  }
  return resolveRules({ rules });
}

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
 *   file is called; `'fence'` does too, for a processor's virtual file
 *   (`doc.md/0_0.mermaid`), on the text after the comment lines the
 *   processor put above the body, with every line moved down past them;
 *   `'markdown'` lints the mermaid fences in it.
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
  const injected =
    kind === 'fence' ? injectedComments(text) : { start: 0, lines: 0 };
  const result = lintDocumentSync(
    corePath,
    injected.start === 0 ? text : text.slice(injected.start),
    handle,
    fences ? { fences } : {},
    rulesFor(active.get(sourceCode)),
  );
  const diagnostics = [
    ...result.blocks.flatMap((b) => b.diagnostics),
    ...result.document,
  ];
  // Columns hold: the stripped comments are whole lines. A related location
  // is only written into the message, where a line counts from the fence as
  // mermaid's own "on line N" does, so it is not shifted.
  if (injected.lines > 0) {
    for (const d of diagnostics) d.line += injected.lines;
  }
  cache.set(sourceCode, diagnostics);
  return diagnostics;
}
