import {
  type MermaidLintConfig,
  type MermaidSource,
  fixText,
  mermaidMajorOf,
} from '@mermaid-lint/core';
import {
  type ValidateResult,
  configRules,
  documentPath,
  validateMermaid,
} from './validate.js';

/**
 * Input to {@link fixMermaid}.
 *
 * @public
 */
export interface FixInput {
  /**
   * Mermaid source: a bare diagram, or Markdown containing one or more
   * fenced `mermaid` blocks.
   */
  diagram: string;
  /**
   * The file the text is from, or will be written to. As in
   * `validateMermaid`, only its extension is used here: `.mmd` is one whole
   * diagram, anything else is Markdown. The file is neither read nor written.
   */
  path?: string;
  /**
   * Whether warnings fail the `validation` of the corrected text. Defaults
   * to the config's `strict`, else `false`. It changes no fix.
   */
  strict?: boolean;
}

/**
 * One line {@link fixMermaid} changed or added.
 *
 * @public
 */
export interface FixChange {
  /** 1-indexed line of the corrected text. */
  line: number;
  /** The line of the input it replaced; absent for a line that was added. */
  before?: string;
  /** The line as it is in the corrected text. */
  after: string;
}

/**
 * The result of {@link fixMermaid}.
 *
 * @public
 */
export interface FixResult {
  /** The whole corrected text: the input itself when nothing was fixed. */
  fixed: string;
  /** Whether `fixed` differs from the input. */
  changed: boolean;
  /** Each line that was rewritten or added, in order. */
  changes: FixChange[];
  /**
   * `validateMermaid`'s verdict on `fixed`, so one call says whether the
   * corrected text is valid. Errors the autofixer cannot fix remain here.
   */
  validation: ValidateResult;
}

/**
 * The lines of `fixed` that differ from `src`. The autofixer rewrites lines
 * in place and, for a fence left open, adds the closing one, so a walk that
 * treats a mismatched line as an addition only when the input's line
 * reappears right after it recovers exactly what it did.
 */
function diffLines(src: string, fixed: string): FixChange[] {
  const before = src.split('\n');
  const after = fixed.split('\n');
  const changes: FixChange[] = [];
  let i = 0;
  for (let j = 0; j < after.length; j++) {
    if (i < before.length && before[i] === after[j]) {
      i++;
      continue;
    }
    const added =
      i >= before.length ||
      (after.length - j > before.length - i && before[i] === after[j + 1]);
    if (added) {
      changes.push({ line: j + 1, after: after[j] });
    } else {
      changes.push({ line: j + 1, before: before[i], after: after[j] });
      i++;
    }
  }
  return changes;
}

/**
 * Apply core's autofixer to Mermaid source — the same `fixText` call
 * `mermaid-lint --fix` makes, with the same `fences` — and return the
 * corrected text, what changed, and the verdict on the result. Nothing is
 * read or written: the caller decides what to do with `fixed`.
 *
 * The fixes are the mechanical ones `--fix` makes: flowchart `->` arrows
 * become `-->`, sequence messages missing a colon get one, and a fence left
 * open is closed; and the rule-backed ones (core's `FIXABLE_RULE_IDS`),
 * each where its rule would report under the config's `rules` and the
 * text's suppression directives. Anything else is left as it is and still
 * reported in `validation`.
 *
 * @param input - The source to fix, and whether warnings fail the verdict.
 * @param config - A project's mermaid-lint config, already checked with
 *   core's `validateConfig`. Its `fences` decides which blocks are fixed, as
 *   it does for `--fix`; the rest applies to `validation` only.
 * @param mermaid - The `mermaid` `validation` runs, as for
 *   {@link validateMermaid}. Fixing itself never parses.
 * @returns The corrected text, its changed lines, and its verdict.
 * @public
 */
export async function fixMermaid(
  input: FixInput,
  config: MermaidLintConfig = {},
  mermaid?: MermaidSource,
): Promise<FixResult> {
  const { diagram, strict } = input;
  const path = documentPath(diagram, input.path);
  const fixed = fixText(diagram, {
    path,
    fences: config.fences,
    rules: configRules(config),
    major: mermaidMajorOf(mermaid),
  });
  return {
    fixed,
    changed: fixed !== diagram,
    changes: diffLines(diagram, fixed),
    validation: await validateMermaid(
      { diagram: fixed, path, strict },
      config,
      mermaid,
    ),
  };
}
