// The legacy mermaid 12 pipeline (merman, then mermaid 12 on jsdom), for the
// tests that pin it. Core's default is the bundled mermaid 13, so a test of
// the 12 pipeline has to ask for it: these are core's own functions with
// `mermaid` defaulting to a project that installs the real mermaid 12.
//
// A test file about the legacy pipeline imports from here instead of from
// `src/`, and reads as it did when 12 was the default.
import type { Block } from '../../src/extract.js';
import {
  type Diagnostic,
  type LintOptions,
  lintMarkdown as lintMarkdownWith,
} from '../../src/markdown-adapter.js';
import type { MermaidSource } from '../../src/mermaid-source.js';
import type { ResolvedRules } from '../../src/rules.js';
import type { SuppressionIndex } from '../../src/suppress.js';
import {
  type ValidateOptions,
  type ValidationResult,
  validateBlock as validateBlockWith,
  validateWithMermaidJS as validateWithMermaidJSWith,
} from '../../src/validate.js';
import { makeMermaid12Project } from './mermaid-project.js';

/** A project source for the real mermaid 12, made once per test file. */
export const MERMAID_12: MermaidSource = {
  from: 'project',
  baseDir: await makeMermaid12Project(),
};

export function validateWithMermaidJS(
  body: string,
  options: ValidateOptions = {},
): ReturnType<typeof validateWithMermaidJSWith> {
  return validateWithMermaidJSWith(body, { mermaid: MERMAID_12, ...options });
}

export function validateBlock(
  block: Block,
  rules?: ResolvedRules,
  index?: SuppressionIndex,
  options: ValidateOptions = {},
): Promise<ValidationResult> {
  return validateBlockWith(block, rules, index, {
    mermaid: MERMAID_12,
    ...options,
  });
}

export function lintMarkdown(
  filePath: string,
  text: string,
  options: LintOptions = {},
  rules?: ResolvedRules,
): Promise<Diagnostic[]> {
  return lintMarkdownWith(
    filePath,
    text,
    { mermaid: MERMAID_12, ...options },
    rules,
  );
}
