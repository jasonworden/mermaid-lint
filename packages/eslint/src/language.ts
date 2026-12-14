import type {
  File,
  Language,
  OkParseResult,
  ParseResult,
  SourceLocation,
  SourceRange,
} from '@eslint/core';
import { TextSourceCodeBase, VisitNodeStep } from '@eslint/plugin-kit';
import { getHandle } from './state.js';

/** The message every not-preloaded path reports. */
export const NOT_READY =
  'mermaid-lint is not ready: add `await mermaidLint.preload()` to your ESLint config before the exported array';

/**
 * The whole file as one node. The language does no parsing: the rules hand
 * the text to core, which validates it with mermaid.
 */
export interface DiagramNode {
  type: 'Diagram';
  loc: SourceLocation;
  range: SourceRange;
}

type Options = {
  LangOptions: Record<string, never>;
  RootNode: DiagramNode;
  SyntaxElementWithLoc: DiagramNode;
  ConfigNode: never;
};

/** A diagram file's source code: its text, and the root node to visit. */
export class DiagramSourceCode extends TextSourceCodeBase<Options> {
  *traverse(): Iterable<VisitNodeStep> {
    yield new VisitNodeStep({ target: this.ast, phase: 1, args: [this.ast] });
    yield new VisitNodeStep({ target: this.ast, phase: 2, args: [this.ast] });
  }
}

function diagramNode(text: string): DiagramNode {
  const lines = text.split(/\r?\n/);
  return {
    type: 'Diagram',
    loc: {
      start: { line: 1, column: 1 },
      end: { line: lines.length, column: lines[lines.length - 1].length + 1 },
    },
    range: [0, text.length],
  };
}

/**
 * The language for `.mmd` and `.mermaid` files, and for the fences
 * `@eslint/markdown`'s processor hands out as virtual files: the whole text
 * is one diagram. Lines and columns are 1-based, as core's are.
 *
 * Before `preload()` has resolved, `parse` fails the file: a fatal error no
 * rule setting or directive can hide, so a diagram never passes unchecked.
 */
export const mermaidLanguage: Language<{
  LangOptions: Record<string, never>;
  Code: DiagramSourceCode;
  RootNode: DiagramNode;
  Node: DiagramNode;
}> = {
  fileType: 'text',
  lineStart: 1,
  columnStart: 1,
  nodeTypeKey: 'type',
  validateLanguageOptions() {},
  parse(file: File): ParseResult<DiagramNode> {
    if (getHandle() === undefined) {
      return {
        ok: false,
        errors: [{ message: NOT_READY, line: 1, column: 1 }],
      };
    }
    return { ok: true, ast: diagramNode(String(file.body)) };
  },
  createSourceCode(file: File, input: OkParseResult<DiagramNode>) {
    return new DiagramSourceCode({ text: String(file.body), ast: input.ast });
  },
};
