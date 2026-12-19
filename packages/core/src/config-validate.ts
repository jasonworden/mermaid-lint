// Kept apart from `config.ts` (which loads files with lilconfig) so the
// browser entry can check a config without any Node dependency.
import type { MermaidLintConfig } from './config.js';
import { isFenceMarker } from './fences.js';
import { isMermaidSetting } from './mermaid-types.js';
import { isMermaidWarningId, isRuleSeverity } from './rules.js';

const FORMATS: readonly string[] = ['text', 'json', 'sarif'];

/**
 * Check the values of a loaded config that decide a lint run: `format`,
 * `fences`, `mermaid`, `render`, `rules` and `fmt`. A config file is untyped input, so a value can be
 * anything despite what {@link MermaidLintConfig} declares.
 *
 * Every integration that honors a project config reports the same problem in
 * the same words by calling this, rather than each checking for itself.
 *
 * @param config - A config as `loadConfig` returned it.
 * @returns What is wrong with the first invalid value, or `undefined` when
 *   the config is usable.
 * @public
 */
export function validateConfig(config: MermaidLintConfig): string | undefined {
  const { format, fences, mermaid, render, rules, fmt } = config as Record<
    string,
    unknown
  >;
  if (format !== undefined && !FORMATS.includes(format as string)) {
    return `format must be "text", "json", or "sarif", got: "${format}"`;
  }
  if (
    fences !== undefined &&
    !(Array.isArray(fences) && fences.every(isFenceMarker))
  ) {
    return 'fences must be an array of "backtick" and/or "tilde"';
  }
  if (mermaid !== undefined && !isMermaidSetting(mermaid)) {
    return `mermaid must be "bundled" or "project", got: "${mermaid}"`;
  }
  if (render !== undefined && typeof render !== 'boolean') {
    return `render must be true or false, got: ${JSON.stringify(render)}`;
  }
  if (rules !== undefined) {
    if (typeof rules !== 'object' || rules === null) {
      return 'rules must be an object';
    }
    for (const [rule, severity] of Object.entries(rules)) {
      // Any `mermaid/<CODE>` is accepted (the codes are mermaid's, an open
      // set), but one that cannot be a code is a typo that would match none.
      if (rule.startsWith('mermaid/') && !isMermaidWarningId(rule)) {
        return `rules has an unknown rule id "${rule}": a mermaid warning code is written mermaid/ and the code in capitals, e.g. "mermaid/SANKEY_INVALID_VALUE"`;
      }
      if (!isRuleSeverity(severity)) {
        return `rules.${rule} must be "off", "warn", or "error", got: ${JSON.stringify(severity)}`;
      }
    }
  }
  if (fmt !== undefined) {
    if (typeof fmt !== 'object' || fmt === null || Array.isArray(fmt)) {
      return 'fmt must be an object';
    }
    const { indent } = fmt as Record<string, unknown>;
    if (
      indent !== undefined &&
      indent !== 'tab' &&
      !(
        Number.isInteger(indent) &&
        (indent as number) >= 1 &&
        (indent as number) <= 8
      )
    ) {
      return `fmt.indent must be a number of spaces from 1 to 8, or "tab", got: ${JSON.stringify(indent)}`;
    }
  }
  return undefined;
}
