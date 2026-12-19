import type { Block } from '../extract.js';
import type { RuleId } from '../rules.js';

export interface RuleContext {
  block: Block;
  lines: string[];
  /** 1-indexed body line of the diagram header (see `locateHeader`). */
  headerLine: number;
  /** Trimmed text of that header line, or `''` when there is none. */
  headerText: string;
  /**
   * Turn a body line into the file line to *name in a message*. Every rule
   * that writes "on line N" must route through this: a raw body line is a
   * different coordinate space from the `file:line` prefix the message is
   * printed behind, and inside a Markdown fence the two disagree (#137).
   *
   * `RuleFinding.line` deliberately stays body-relative — suppression indexes
   * body lines, and the adapter maps positions itself.
   */
  fileLine(bodyLine: number): number;
  /**
   * The major version of the mermaid that validates the block: 13 for the
   * bundled one, 12 for a project's legacy mermaid. A rule that holds on one
   * major only says so in its metadata (`majors` in `rules.ts`) and never
   * runs on the other; this is for a rule whose *message* differs, because
   * the two draw the defect differently.
   */
  major: number;
  /**
   * On mermaid 13, the body line of the `---` that opens a frontmatter block
   * only `%%` comments or blank lines precede. mermaid 13 reads such a block,
   * so `lines` has it blanked and `block` carries the type below it; mermaid
   * 12 does not, and there this is never set (the block types as `---`).
   */
  misplacedFrontmatterLine?: number;
  /**
   * Set for a diagram embedded in another: on mermaid 13, a flowchart or
   * state diagram's `mermaid <id> {` block (see `semantic/embedded.ts`).
   * `block`, `lines` and `fileLine` are then the inner diagram's own.
   */
  embedded?: true;
}

export interface RuleFinding {
  message: string;
  line?: number;
}

export interface Rule {
  id: RuleId;
  appliesTo(block: Block): boolean;
  evaluate(ctx: RuleContext): RuleFinding[];
}
