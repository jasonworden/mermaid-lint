import { type Page, expect, test } from '@playwright/test';

// The header buttons' contrast, by WCAG 2.1's formula: text against the
// button at 4.5:1 or more (AA for normal text) in both themes and on hover,
// and in dark mode each button against the header at 3:1 or more, so its
// shape reads. In light mode the grey buttons' fill is a step off the
// header by choice: their text, which AA asks for, is far above 4.5:1.

type Rgb = [number, number, number];

/** Every button's colours, as rgb, read in the page; `hover` hovers each. */
async function colours(page: Page, hover: boolean) {
  const buttons = page.locator('header .right-group .header-button');
  const out: { name: string; text: Rgb; fill: Rgb; header: Rgb }[] = [];
  for (const button of await buttons.all()) {
    if (hover) await button.hover();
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
        const header = document.querySelector('header.header');
        return {
          name: el.textContent?.trim() ?? '',
          text: rgb(style.color),
          fill: rgb(style.backgroundColor),
          header: rgb(header ? getComputedStyle(header).backgroundColor : ''),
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

test.use({ viewport: { width: 1280, height: 800 } });

for (const theme of ['dark', 'light'] as const) {
  test(`header buttons meet contrast in the ${theme} theme`, async ({
    page,
  }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('starlight-theme', t);
    }, theme);
    // The home page has all three buttons: Playground, Docs and llms.txt.
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const hover of [false, true]) {
      const found = await colours(page, hover);
      expect(found.map((b) => b.name)).toEqual([
        'Playground',
        'Docs',
        'llms.txt',
      ]);
      for (const { name, text, fill, header } of found) {
        const label = `${name}${hover ? ' (hover)' : ''}`;
        expect(contrast(text, fill), `${label} text`).toBeGreaterThanOrEqual(
          4.5,
        );
        if (theme === 'dark') {
          expect(
            contrast(fill, header),
            `${label} against the header`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
}
