// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/palette.test.ts); keep in step with it.
import { describe, expect, it } from 'vitest';

import { DARK_PALETTE, LIGHT_PALETTE } from '../../src/mermaid/client/palette';

// Checks on this project's colours, which catch a palette edit that would make
// diagrams unreadable. How the colours reach Mermaid is tested in
// theme-variables.test.ts.

// Surfaces that Mermaid draws labels on.
const TEXT_SURFACES = [
  'node',
  'secondary',
  'tertiary',
  'edgeLabel',
  'cluster',
  'band',
  'bandAlt',
  'done',
  'critical',
  'excluded',
  'note',
  'rowOdd',
  'rowEven',
] as const;

function pick<T extends object, K extends keyof T>(
  obj: T,
  keys: readonly K[],
): Pick<T, K> {
  return Object.fromEntries(keys.map((k) => [k, obj[k]])) as Pick<T, K>;
}

// WCAG 2 relative luminance and contrast ratio for #rrggbb colours.
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

const palettes = [
  ['LIGHT_PALETTE', LIGHT_PALETTE],
  ['DARK_PALETTE', DARK_PALETTE],
] as const;

describe('palettes', () => {
  // Mermaid's colour engine (khroma) cannot parse oklch() or CSS variables.
  it.each(palettes)(
    '%s uses six-digit hex colours throughout',
    (_name, palette) => {
      for (const [role, value] of Object.entries(palette)) {
        for (const colour of [value].flat()) {
          expect(colour, role).toMatch(/^#[0-9a-f]{6}$/);
        }
      }
    },
  );

  it.each(palettes)(
    '%s has eight different series colours',
    (_name, palette) => {
      expect(palette.series).toHaveLength(8);
      expect(new Set(palette.series).size).toBe(8);
    },
  );

  // WCAG AA asks 4.5:1 for normal text. Labels sit on these surfaces; small
  // uppercase subgraph titles sit on the subgraph fill.
  it.each(palettes)(
    '%s gives every label at least 4.5:1 contrast',
    (_name, p) => {
      const surfaces = { ...pick(p, TEXT_SURFACES), page: p.page };
      for (const [surface, colour] of Object.entries(surfaces)) {
        expect(
          contrast(p.text, colour),
          `text on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrast(p.clusterTitle, p.cluster),
        'clusterTitle on cluster',
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('keeps dark surfaces dark, under the light text', () => {
    const { node, done, critical, note, rowOdd, rowEven, band, bandAlt } =
      DARK_PALETTE;
    for (const colour of [
      node,
      done,
      critical,
      note,
      rowOdd,
      rowEven,
      band,
      bandAlt,
    ]) {
      expect(colour).toMatch(/^#[1-4][0-9a-f]{5}$/);
    }
  });
});
