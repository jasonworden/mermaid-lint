// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/palette-css.ts); keep in step with it.
// Writes the palette as CSS custom properties, so page styles around the
// diagrams (captions, subgraph titles, the lightbox) use the same colours as
// Mermaid without repeating them. Each role becomes `--mermaid-<role>`, in
// kebab case, and each series hue `--mermaid-series-<n>`, counted from 0.
//
// MermaidRuntime.astro calls this at build time and inlines the result, so the
// variables are in the HTML before any script runs.
import type { MermaidPalette } from './theme-variables';

function declarations(palette: MermaidPalette): string {
  const lines: string[] = [];
  for (const [role, value] of Object.entries(palette)) {
    const name = role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    if (typeof value === 'string') {
      lines.push(`--mermaid-${name}:${value};`);
    } else {
      (value as readonly string[]).forEach((colour, i) => {
        lines.push(`--mermaid-${name}-${i}:${colour};`);
      });
    }
  }
  return lines.join('');
}

/**
 * CSS that sets the light palette on `:root` and the dark one under
 * `darkSelector`, which should match how the page marks dark mode.
 */
export function paletteCss(
  light: MermaidPalette,
  dark: MermaidPalette,
  darkSelector = "html[data-theme='dark']",
): string {
  return `:root{${declarations(light)}}${darkSelector}{${declarations(dark)}}`;
}
