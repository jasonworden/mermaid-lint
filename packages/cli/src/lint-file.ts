import {
  type DocumentLintResult,
  type FenceMarker,
  type MermaidSource,
  type ResolvedRules,
  isDiagramFile,
  lintDocument,
  parseBodyDirectives,
  parseFileDirectives,
} from '@mermaid-lint/core';
import {
  type CachedBlock,
  type CachedFile,
  type LintCache,
  hashContent,
} from './cache.js';
import { countDirectives } from './stats.js';

/**
 * What decides a file's verdict besides its text, its rules and fences: which
 * `mermaid` validates it, and whether the render check is on.
 */
export interface Engine {
  mermaid: MermaidSource;
  render: boolean;
}

/**
 * Reduce a {@link lintDocument} result to what the formatters and the tally
 * read: the findings, plus each block's line count and suppression counts.
 */
export function summarizeDocument(
  path: string,
  text: string,
  result: DocumentLintResult,
): CachedFile {
  const blocks = result.blocks.map(({ block, diagnostics }): CachedBlock => {
    const bodyLines = block.body.split('\n');
    return {
      line: block.line,
      col: block.col,
      type: block.type,
      diagnostics,
      lines: bodyLines.length,
      suppressions: countDirectives(parseBodyDirectives(bodyLines)),
    };
  });
  // Every block carries the file-scope directives. A diagram-less Markdown
  // file has no block to carry them, so parse them here — only when the text
  // could hold one, to keep the common path free. `.mmd` has none.
  const fileDirectives =
    result.blocks.length > 0
      ? (result.blocks[0].block.fileDirectives ?? [])
      : !isDiagramFile(path) && text.includes('<!--')
        ? parseFileDirectives(text)
        : [];
  return {
    blocks,
    document: result.document,
    fileSuppressions: countDirectives(fileDirectives),
  };
}

/**
 * Lint one file's contents into the results the formatters and the tally read.
 *
 * With a cache, a file whose contents hash to the stored entry is answered
 * from it, and a fresh result is stored for the next run. The cache holds
 * exactly what this returns, so a replayed run formats the same bytes, and
 * counts the same totals, as a fresh one.
 */
export async function lintContent(
  filePath: string,
  text: string,
  rules: ResolvedRules,
  fences: readonly FenceMarker[],
  engine: Engine,
  cache?: LintCache,
): Promise<CachedFile> {
  const hash = cache ? hashContent(text) : '';
  const hit = cache?.get(filePath, hash);
  if (hit) return hit;
  const result = summarizeDocument(
    filePath,
    text,
    await lintDocument(
      filePath,
      text,
      { fences, mermaid: engine.mermaid, render: engine.render },
      rules,
    ),
  );
  cache?.set(filePath, hash, result);
  return result;
}
