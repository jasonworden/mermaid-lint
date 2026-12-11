// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/palette-css.test.ts); keep in step with it.
import { describe, expect, it } from 'vitest';

import { DARK_PALETTE, LIGHT_PALETTE } from '../../src/mermaid/client/palette';
import { paletteCss } from '../../src/mermaid/client/palette-css';

const css = paletteCss(LIGHT_PALETTE, DARK_PALETTE);
const [, light = '', dark = ''] =
  /^:root\{(.*)\}html\[data-theme='dark'\]\{(.*)\}$/.exec(css) ?? [];

describe('paletteCss', () => {
  it('sets the light palette on :root and the dark one under data-theme', () => {
    expect(light).toContain(`--mermaid-accent:${LIGHT_PALETTE.accent};`);
    expect(dark).toContain(`--mermaid-accent:${DARK_PALETTE.accent};`);
  });

  it('names camelCase roles in kebab case', () => {
    expect(light).toContain(`--mermaid-edge-label:${LIGHT_PALETTE.edgeLabel};`);
    expect(dark).toContain(
      `--mermaid-critical-border:${DARK_PALETTE.criticalBorder};`,
    );
  });

  it('numbers the series hues from 0', () => {
    LIGHT_PALETTE.series.forEach((colour, i) => {
      expect(light).toContain(`--mermaid-series-${i}:${colour};`);
    });
  });

  it('writes one variable per colour in each mode', () => {
    const count =
      Object.keys(LIGHT_PALETTE).length - 1 + LIGHT_PALETTE.series.length;
    expect(light.match(/--mermaid-/g)).toHaveLength(count);
    expect(dark.match(/--mermaid-/g)).toHaveLength(count);
  });

  it('accepts another dark-mode selector', () => {
    expect(paletteCss(LIGHT_PALETTE, DARK_PALETTE, '.dark')).toContain(
      '}.dark{',
    );
  });
});
