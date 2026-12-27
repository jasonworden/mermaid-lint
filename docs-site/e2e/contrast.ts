import type { Locator } from '@playwright/test';

export type Rgb = [number, number, number];

function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** The contrast of two colours, by WCAG 2.1's formula. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The contrast of one of an element's colours with what is behind it, its own
 * opacity and see-through backgrounds included. A border is measured against
 * the ground outside the element, text against the element's own.
 */
export async function contrastOf(
  locator: Locator,
  property: 'color' | 'borderTopColor' | 'textDecorationColor',
): Promise<number> {
  const [front, back] = await locator.evaluate((el, prop) => {
    const ctx = document
      .createElement('canvas')
      .getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no canvas');
    /** Paints the layers over white and reads the pixel. */
    const paint = (layers: [css: string, alpha: number][]) => {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 1, 1);
      for (const [css, alpha] of layers) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b] as [number, number, number];
    };
    const ground: [string, number][] = [];
    const start = prop === 'borderTopColor' ? el.parentElement : el;
    for (let n: Element | null = start; n; n = n.parentElement)
      ground.unshift([getComputedStyle(n).backgroundColor, 1]);
    const style = getComputedStyle(el);
    return [
      paint([...ground, [style[prop], Number(style.opacity)]]),
      paint(ground),
    ];
  }, property);
  return contrast(front, back);
}
