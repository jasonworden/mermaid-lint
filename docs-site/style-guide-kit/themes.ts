export type Theme = 'light' | 'dark';

/** The attributes that each theme puts on `<html>`, and on a panel that shows that theme. */
export type Themes = Record<Theme, Record<string, string>>;

export const DEFAULT_THEMES: Themes = {
  light: { 'data-theme': 'light' },
  dark: { 'data-theme': 'dark' },
};

// `Astro.locals` lasts for one page, so a StyleGuide can hand its themes down to each Story.
const THEMES = Symbol.for('astro-style-guide-kit.themes');
type Locals = { [THEMES]?: Themes };

export function provideThemes(locals: object, themes: Themes): void {
  (locals as Locals)[THEMES] = themes;
}

export function themesOf(locals: object): Themes {
  const themes = (locals as Locals)[THEMES];
  if (!themes) throw new Error('A Story can only be used inside a StyleGuide.');
  return themes;
}

// For a quoted CSS string inside a <style> element: `<` could otherwise close the element.
const escapeString = (value: string) => value.replace(/["\\]/g, '\\$&').replace(/</g, '\\3C ');

function selector(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([name, value]) => {
      // Classes are matched one at a time, so that the element may hold others too.
      if (name === 'class') {
        return value
          .split(/\s+/)
          .filter(Boolean)
          .map((className) => `[class~="${escapeString(className)}"]`)
          .join('');
      }
      return `[${name}="${escapeString(value)}"]`;
    })
    .join('');
}

/** CSS that gives the style guide the color scheme of whichever theme `<html>` has. */
export function themeRules(themes: Themes): string {
  return Object.entries(themes)
    .map(
      ([theme, attributes]) =>
        // The id matches nothing. It lifts the rule above a site's element and state rules.
        `html${selector(attributes)} .sg-app:not(#sg-raise){color-scheme:${theme}}`,
    )
    .join('');
}
