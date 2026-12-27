import postcss, { type AtRule, type Root, type Rule } from 'postcss';

// Starlight and this site set their colours on `:root`, dark first and then
// light over it, so a page has one theme. The style guide shows both at once:
// this repeats each of those rules for the panel of that theme. It reads the
// stylesheets at build time, so a token changed there changes here too.

/** The kit's sample panels (style-guide-kit/Story.astro). */
const PANEL = '.sg-panel';
const PANEL_RULE = /^\.sg-panel$/;
const THEME_RULE = /^\.sg-panel\[/;

function panelSelector(selector: string): string | undefined {
  if (selector === ':root') return PANEL;
  const theme = /^:root\[data-theme=(["']?)(light|dark)\1\]$/.exec(selector);
  return theme ? `${PANEL}[data-theme="${theme[2]}"]` : undefined;
}

/**
 * The custom properties that each stylesheet sets on `:root`, set on the style
 * guide's panels instead. They keep their `@layer` and `@media`, so they win
 * over each other as they do on `:root`.
 */
export function panelTokens(...stylesheets: string[]): string {
  const roots = stylesheets.map(panelTokensOf);
  resetThemeOnly(roots);
  return roots
    .map((root) => root.toString().trim())
    .filter(Boolean)
    .join('\n');
}

function panelTokensOf(stylesheet: string): Root {
  const root = postcss.parse(stylesheet);
  root.walkComments((comment) => {
    comment.remove();
  });
  root.walkRules((rule: Rule) => {
    const selectors = rule.selectors
      .map(panelSelector)
      .filter((selector) => selector !== undefined);
    rule.walkDecls((decl) => {
      if (!decl.prop.startsWith('--')) decl.remove();
    });
    if (selectors.length === 0 || rule.nodes.length === 0) rule.remove();
    else rule.selectors = selectors;
  });
  // What is left of an at-rule that held none of them, @keyframes included.
  const prune = (atRule: AtRule) => {
    atRule.each((node) => {
      if (node.type === 'atrule') prune(node);
    });
    if (!atRule.nodes?.length) atRule.remove();
  };
  root.each((node) => {
    if (node.type === 'atrule') prune(node);
  });
  return root;
}

/**
 * A token that only one theme sets, such as Starlight's `--sl-color-gray-7`,
 * is undefined in the other. A panel would inherit it from a page of that
 * theme, so every panel unsets it first.
 */
function resetThemeOnly(roots: Root[]): void {
  const shared = new Set<string>();
  for (const root of roots)
    root.walkRules(PANEL_RULE, (rule) => {
      rule.walkDecls((decl) => {
        shared.add(decl.prop);
      });
    });
  for (const root of roots)
    root.walkRules(THEME_RULE, (rule) => {
      const reset = postcss.rule({ selector: PANEL });
      rule.walkDecls(({ prop }) => {
        if (!shared.has(prop)) reset.append({ prop, value: 'initial' });
      });
      if (reset.nodes.length > 0) rule.before(reset);
    });
}
