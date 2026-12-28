import { expect, test } from '@playwright/test';

// The home page's footer. Where it's wide, its links are a tree, and a link
// lights up with the branch that leads to it. On a phone they're a plain row,
// with no lines.

for (const [width, lights] of [
  [1280, true],
  [390, false],
] as const)
  test(`at ${width}px a link in the footer ${lights ? 'lights up its own branch' : 'only changes colour'}`, async ({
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

for (const width of [360, 390, 719])
  test(`at ${width}px the footer's links are on one line, with none drawn between them`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const bottoms = await page
      .locator('.footer-nav a')
      .evaluateAll((links) =>
        links.map((link) => Math.round(link.getBoundingClientRect().bottom)),
      );
    expect(bottoms).toHaveLength(5);
    expect(new Set(bottoms).size).toBe(1);
    const drawn = await page
      .locator('.footer-nav li')
      .evaluateAll((rows) =>
        rows.flatMap((row) =>
          ['::before', '::after'].map(
            (part) => getComputedStyle(row, part).content,
          ),
        ),
      );
    expect(new Set(drawn)).toEqual(new Set(['none']));
  });

// The small footer's line is the one under the page's title: from edge to edge
// of the page's column, fading out to the left.
for (const width of [1440, 1100, 820])
  test(`at ${width}px the small footer's line matches the one under the title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/docs/cli/');
    const { title, footer } = await page.evaluate(() => {
      const panel = document.querySelector('.content-panel + .content-panel');
      const credits = document.querySelector('.site-credits');
      if (!panel || !credits) throw new Error('page not drawn');
      const line = getComputedStyle(credits, '::before');
      const under = getComputedStyle(panel);
      return {
        title: {
          image: under.backgroundImage,
          width: panel.getBoundingClientRect().width,
        },
        footer: {
          image: line.backgroundImage,
          width: Number.parseFloat(line.width),
          border: getComputedStyle(credits).borderTopWidth,
          // Its top against the footer's own.
          offset:
            panel.getBoundingClientRect().top +
            Number.parseFloat(line.top) +
            Number.parseFloat(line.marginTop) -
            credits.getBoundingClientRect().top,
        },
      };
    });
    expect(footer.image).toMatch(/^linear-gradient/);
    expect(footer.image).toBe(title.image);
    expect(footer.width).toBeCloseTo(title.width, 0);
    expect(footer.border).toBe('0px');
    expect(Math.abs(footer.offset)).toBeLessThan(1);
  });

test('on a phone and with no sidebar the small footer keeps a plain line', async ({
  page,
}) => {
  await page.goto('/playground/');
  const credits = page.locator('.site-credits');
  await expect(credits).toHaveCSS('border-top-width', '1px');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/docs/cli/');
  await expect(credits).toHaveCSS('border-top-width', '1px');
});
