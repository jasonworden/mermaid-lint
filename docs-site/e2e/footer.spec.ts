import { expect, test } from '@playwright/test';

// The home page's footer. Where it's wide, its links are a tree, and a link
// lights up with the branch that leads to it. On a phone they're a row, and the
// dashes between them only divide it.

for (const [width, lights] of [
  [1280, true],
  [390, false],
] as const)
  test(`at ${width}px a link in the footer ${lights ? 'lights up its own branch' : 'leaves the dashes as they are'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const rows = page.locator('.footer-nav li');
    const lit = () =>
      rows
        .locator('.footer-lit')
        .evaluateAll((lines) =>
          lines.map((line) => line.checkVisibility({ opacityProperty: true })),
        );
    const count = await rows.count();
    expect(count).toBeGreaterThan(1);
    const none = Array(count).fill(false);
    await expect.poll(lit).toEqual(none);
    for (let i = 0; i < count; i++) {
      const link = rows.nth(i).getByRole('link');
      const colour = () => link.evaluate((el) => getComputedStyle(el).color);
      const rest = await colour();
      for (const how of ['hover', 'focus'] as const) {
        await link[how]();
        await expect.poll(colour, how).not.toBe(rest);
        expect(await lit(), how).toEqual(lights ? none.with(i, true) : none);
        await page.mouse.move(0, 0);
        await link.blur();
        await expect.poll(colour).toBe(rest);
      }
    }
  });
