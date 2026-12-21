import {
  ALL_RULE_IDS,
  type Diagnostic,
  type FenceMarker,
  type LineFix,
  type ResolvedRules,
  type RuleId,
  coversMermaidWarnings,
  lineFixes,
  lintDocumentSync,
  resolveRules,
} from '@mermaid-lint/core';
import { injectedComments } from './injected.js';
import { NOT_READY } from './language.js';
import { getHandle } from './state.js';

/**
 * Every core rule at a reporting severity for the one shared pass. Each ESLint
 * rule then reports only its own findings, so ESLint's severity, not this
 * one, decides what the user sees. It is the shared pass's `rules`
 * configuration, adjusted per file by {@link rulesFor}.
 */
const ALL_ON: Readonly<Record<string, 'error'>> = Object.fromEntries(
  ALL_RULE_IDS.map((id) => [id, 'error']),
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
  const rules: Record<string, 'error' | 'off'> = { ...ALL_ON };
  for (const id of ALL_RULE_IDS) {
    if (coversMermaidWarnings(id) && !ids?.has(id)) {
      rules[id] = 'off';
    }
  }
  return resolveRules({ rules });
}

/** How a file reaches core: which text, under which path. */
type Kind = 'diagram' | 'fence' | 'markdown';

/**
 * What core is handed for a file: the path that tells it how to read the
 * text, the text itself, and how many lines were taken off its top.
 *
 * Core reads a `.mmd` path as "the whole text is one diagram". Appending
 * keeps the directory, which rules that resolve relative paths read. A
 * processor's virtual file loses the comment lines the processor put above
 * the body.
 */
function coreInput(
  path: string,
  text: string,
  kind: Kind,
): { path: string; text: string; lines: number } {
  const injected =
    kind === 'fence' ? injectedComments(text) : { start: 0, lines: 0 };
  return {
    path: kind !== 'markdown' && !path.endsWith('.mmd') ? `${path}.mmd` : path,
    text: injected.start === 0 ? text : text.slice(injected.start),
    lines: injected.lines,
  };
}

/**
 * One rule on and every other off: that rule's fixes alone. With no rule,
 * every rule off.
 */
function onlyRule(id: RuleId | undefined): ResolvedRules {
  const rules: Record<string, 'error' | 'off'> = {};
  for (const other of ALL_RULE_IDS) {
    rules[other] = other === id ? 'error' : 'off';
  }
  return resolveRules({ rules });
}

/**
 * Core's line fixes for a file as it reaches core (`lineFixes`), keyed by
 * the line of the file ESLint has.
 */
function fixesFor(
  path: string,
  text: string,
  kind: Kind,
  fences: FenceMarker[] | undefined,
  options: { rules: ResolvedRules; syntax: boolean },
): Map<number, LineFix> {
  const input = coreInput(path, text, kind);
  const fixes = lineFixes(input.path, input.text, {
    ...options,
    ...(fences ? { fences } : {}),
  });
  if (input.lines === 0) return fixes;
  return new Map([...fixes].map(([line, fix]) => [line + input.lines, fix]));
}

/**
 * The fixes core has for one rule's findings in a file, keyed by file line
 * (`lineFixes`), for a rule in `FIXABLE_RULE_IDS`. The syntax fixes are not
 * among them: a syntax error carries its own corrected line.
 *
 * Turning the ESLint rule on is what turns its fix on, as for its finding; a
 * suppression directive holds the fix back where it holds the finding back.
 *
 * @param kind - As {@link diagnosticsFor} takes it.
 */
export function ruleFixesFor(
  id: RuleId,
  path: string,
  text: string,
  kind: Kind,
  fences: FenceMarker[] | undefined,
): Map<number, LineFix> {
  return fixesFor(path, text, kind, fences, {
    rules: onlyRule(id),
    syntax: false,
  });
}

/**
 * The syntax fixes core has for a file, keyed by file line, each with the
 * number of the diagram it is in (`LineFix.block`).
 *
 * mermaid reports one syntax error per diagram, the first. A fix for that
 * line alone would take one ESLint pass per broken line, and ESLint stops
 * after ten, so the fix on a fixable syntax error writes every syntax fix of
 * its diagram: what `mermaid-lint --fix` writes there.
 *
 * @param kind - As {@link diagnosticsFor} takes it.
 */
export function syntaxFixesFor(
  path: string,
  text: string,
  kind: Kind,
  fences: FenceMarker[] | undefined,
): Map<number, LineFix> {
  return fixesFor(path, text, kind, fences, {
    rules: onlyRule(undefined),
    syntax: true,
  });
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
  kind: Kind,
  fences: FenceMarker[] | undefined,
): Diagnostic[] {
  const cached = cache.get(sourceCode);
  if (cached) return cached;
  const handle = getHandle();
  if (handle === undefined) throw new Error(NOT_READY);
  const input = coreInput(path, text, kind);
  const result = lintDocumentSync(
    input.path,
    input.text,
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
  if (input.lines > 0) {
    for (const d of diagnostics) {
      d.line += input.lines;
      if (d.endLine !== undefined) d.endLine += input.lines;
    }
  }
  cache.set(sourceCode, diagnostics);
  return diagnostics;
}
