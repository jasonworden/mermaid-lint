/**
 * Name of the prompt that has the model make a diagram valid and formatted.
 *
 * @public
 */
export const TIDY_PROMPT_NAME = 'tidy_diagram';

/**
 * Arguments of the `tidy_diagram` prompt. Both are optional: with neither,
 * the prompt asks about whatever diagram the user names next.
 *
 * @public
 */
export interface TidyPromptArgs {
  /** Mermaid source: a bare diagram, or Markdown with fenced blocks. */
  diagram?: string;
  /** The file the diagram is in or will be saved to. */
  path?: string;
}

/**
 * The text of the `tidy_diagram` prompt: the steps to make a diagram valid
 * and formatted with this server's tools, ending only when validate_mermaid
 * reports `ok` and `formatted` both true. It calls no tool itself.
 *
 * @param args - The diagram, the file it belongs in, or both.
 * @returns The user message to send the model.
 * @public
 */
export function tidyPromptText({ diagram, path }: TidyPromptArgs): string {
  const pathArg = path ? `, with \`path\` set to \`${path}\`` : '';
  let subject: string;
  if (diagram !== undefined && path) {
    subject = `the Mermaid source below, which belongs in \`${path}\``;
  } else if (diagram !== undefined) {
    subject = 'the Mermaid source below';
  } else if (path) {
    subject = `the Mermaid diagrams in \`${path}\` (read the file's whole text first)`;
  } else {
    subject = 'the Mermaid diagram or file I name next';
  }
  const steps = `Make ${subject} valid and formatted, using the mermaid-lint MCP server's tools. Pass the whole text to every call${pathArg}${path ? '' : ' (and `path` when the text belongs in a file, so the project config applies)'}.

1. Call tidy_mermaid on the text. In one call it makes the mechanical fixes and the layout, exactly what \`mermaid-lint fix\` writes, and returns the finished \`text\` with \`validation\`, the validate_mermaid verdict on it.
2. If \`validation\` still reports errors (or warnings, when strict), they need a person's judgment: fix each in the text yourself. For a semantic rule, explain_rule or the \`mermaid-lint://rules/<ruleId>\` resource says what it catches and why. Then call tidy_mermaid again on the edited text.
3. Call validate_mermaid on the final text. Stop only when it reports both \`ok: true\` and \`formatted: true\`; otherwise go back to step 1 with that text. If \`diagramCount\` is 0, no diagram was found, so \`ok\` means nothing: check the fences and \`path\` instead.
4. ${path ? `Save the final text to \`${path}\`` : 'Show the final text, or save it where it belongs'}, and say what changed and anything you could not fix.

The tools never write files: tidy_mermaid returns text for you to save.`;
  if (diagram === undefined) return steps;
  // A fence longer than any backtick run in the source, so Markdown with its
  // own fences comes through whole.
  const longest = Math.max(
    0,
    ...(diagram.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const body = diagram.endsWith('\n') ? diagram : `${diagram}\n`;
  return `${steps}\n\n${fence}text\n${body}${fence}\n`;
}
