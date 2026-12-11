// SPIKE (#229, #184): mermaid-lint's semantic rules as extra diagnostics on
// upstream's language service.
//
// `createLanguageService({ facets })` and `startServer(connection, { facets })`
// take rows that replace a first-party row of the same `type`. Each row here is
// upstream's own, with its facet's `parse` wrapped to append what
// `checkSemantics` finds. Everything else the facet does (hover, completion,
// rename, symbols) is passed through untouched.
import { firstPartyFacets } from '@mermaid-js/language-service';

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function withRules(core, facet) {
  return {
    ...facet,
    // The facet contract asks for a pure, synchronous parse with diagnostics
    // in source order. `checkSemantics` is synchronous and keeps no state.
    parse(text, options) {
      const result = facet.parse(text, options);
      // Rules read a diagram that parsed; on a syntax error the parser's own
      // diagnostics are the whole story, as in `validateBlock`.
      if (result.diagnostics.some((d) => d.severity === 'error')) return result;
      const starts = lineStarts(text);
      const lines = text.split('\n');
      const extra = core
        .checkSemantics({
          path: 'document.mmd',
          line: 1,
          col: 1,
          body: text,
          type: core.detectDiagramType(text),
        })
        .map((warning) => {
          // A rule reports a line and no column, so the range is the line's
          // text without its indentation.
          const index = (warning.line ?? 1) - 1;
          const raw = lines[index] ?? '';
          const indent = raw.length - raw.trimStart().length;
          return {
            severity: warning.severity === 'error' ? 'error' : 'warning',
            code: `mermaid-lint/${warning.rule}`,
            message: warning.message,
            range: {
              start: starts[index] + indent,
              end: starts[index] + raw.trimEnd().length,
            },
          };
        });
      if (!extra.length) return result;
      return {
        ...result,
        diagnostics: [...result.diagnostics, ...extra].sort(
          (a, b) => a.range.start - b.range.start,
        ),
      };
    },
  };
}

/** Upstream's facet rows, each with mermaid-lint's rules added to its parse. */
export function rulesFacets(core) {
  return firstPartyFacets
    .filter((row) => row.load)
    .map((row) => ({
      ...row,
      load: async () => withRules(core, await row.load()),
    }));
}
