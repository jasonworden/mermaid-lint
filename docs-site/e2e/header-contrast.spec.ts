import { type Page, expect, test } from '@playwright/test';

// The header buttons' contrast, by WCAG 2.1's formula, in both themes and on
// hover: text against the button at 4.5:1 or more (AA for normal text), and
// each icon against the button at 3:1 or more (non-text). AA does not ask a
// labelled button's fill to stand out from the header, so the hover tint is kept
// quiet and not checked against it.

type Rgb = [number, number, number];
interface Button {
  name: string;
  text: Rgb;
  fill: Rgb;
  icon: Rgb | null;
}

/** Every header button's colours, as rgb; `hover` hovers each first. */
async function colours(page: Page, hover: boolean): Promise<Button[]> {
  const buttons = page.locator('header .header-button:visible');
  const out: Button[] = [];
  for (const button of await buttons.all()) {
    if (hover) await button.hover();
    // Past the hover's fade.
    await button.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    out.push(
      await button.evaluate((el) => {
        // Normalise any CSS colour (color-mix included) to sRGB bytes.
        const ctx = document.createElement('canvas').getContext('2d');
        const rgb = (css: string): [number, number, number] => {
          if (!ctx) throw new Error('no canvas');
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = css;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          return [r, g, b];
        };
        const style = getComputedStyle(el);
        // At rest a button has no fill of its own: what shows is the header's.
        let filled: Element = el;
        while (
          filled.parentElement &&
          getComputedStyle(filled).backgroundColor === 'rgba(0, 0, 0, 0)'
        )
          filled = filled.parentElement;
        const svg = el.querySelector('svg');
        return {
          name: (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
          text: rgb(style.color),
          fill: rgb(getComputedStyle(filled).backgroundColor),
          icon: svg ? rgb(getComputedStyle(svg).color) : null,
        };
      }),
    );
  }
  await page.mouse.move(0, 400);
  return out;
}

function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const LAYOUTS = [
  // The home page has every header button.
  { where: 'header', width: 1280, names: ['Docs', 'Playground', 'llms.txt'] },
  // On a phone they are in the menu, solid.
  { where: 'phone menu', width: 375, names: ['Playground', 'llms.txt'] },
];

for (const theme of ['dark', 'light'] as const) {
  for (const { where, width, names } of LAYOUTS) {
    test(`${where} buttons meet contrast in the ${theme} theme`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.addInitScript((t) => {
        localStorage.setItem('starlight-theme', t);
      }, theme);
      await page.goto('/');
      if (where === 'phone menu')
        await page.locator('button[popovertarget="mermaid-lint-menu"]').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const hover of [false, true]) {
        const found = await colours(page, hover);
        expect(found.map((b) => b.name)).toEqual(names);
        for (const { name, text, fill, icon } of found) {
          const label = `${name}${hover ? ' (hover)' : ''}`;
          expect(contrast(text, fill), `${label}: text`).toBeGreaterThanOrEqual(
            4.5,
          );
          if (icon) {
            expect(
              contrast(icon, fill),
              `${label}: icon`,
            ).toBeGreaterThanOrEqual(3);
          }
        }
      }
    });
  }
}
