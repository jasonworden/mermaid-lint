import { expect, type Page, test } from '@playwright/test';

// The style guide shows both themes at once, which nothing else on the site
// does: each panel must have its own theme's colours, whichever the page has.

const THEMES = ['light', 'dark'] as const;

async function open(page: Page, path: string, theme: 'light' | 'dark') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((t) => {
    localStorage.setItem('starlight-theme', t);
  }, theme);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

type Rgba = [number, number, number, number];

/** Every colour token of the site, as drawn inside an element. */
const coloursOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const names = new Set<string>();
      const read = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if (rule instanceof CSSStyleRule && /:root/.test(rule.selectorText))
            for (const name of rule.style)
              if (/^--(sl-color|ml-(color|fill|shade|tint))/.test(name))
                names.add(name);
          if ('cssRules' in rule) read(rule.cssRules as CSSRuleList);
        }
      };
      for (const sheet of document.styleSheets) read(sheet.cssRules);
      const ctx = document
        .createElement('canvas')
        .getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no canvas');
      const probe = document.createElement('i');
      el.append(probe);
      const colours: Record<string, Rgba> = {};
      for (const name of names) {
        probe.style.color = `var(${name})`;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(probe).color;
        ctx.fillRect(0, 0, 1, 1);
        colours[name] = [...ctx.getImageData(0, 0, 1, 1).data] as Rgba;
      }
      probe.remove();
      return colours;
    });

/** The tokens that differ by more than rounding: built CSS holds rounded hex. */
const differing = (a: Record<string, Rgba>, b: Record<string, Rgba>) =>
  Object.keys(a).filter((name) =>
    a[name]?.some((v, i) => Math.abs(v - (b[name]?.[i] ?? 999)) > 2),
  );

for (const theme of THEMES) {
  test(`each panel has its own theme's colours on a ${theme} page`, async ({
    page,
  }) => {
    await open(page, '/style-guide/', theme);
    const light = await coloursOf(page, '.sg-panel[data-theme="light"]');
    const dark = await coloursOf(page, '.sg-panel[data-theme="dark"]');
    expect(differing(light, dark).length).toBeGreaterThan(20);

    // What a page that is all one theme has on :root.
    for (const [name, panel] of Object.entries({ light, dark })) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, name);
      expect(differing(panel, await coloursOf(page, 'body')), name).toEqual([]);
    }
  });

  test(`every colour has the contrast it needs, ${theme} page`, async ({
    page,
  }) => {
    await open(page, '/style-guide/', theme);
    const badges = page.locator('.sg-badge');
    expect(await badges.count()).toBeGreaterThan(20);
    await expect(page.locator('.sg-badge:not([data-pass])')).toHaveCount(0);
    await expect(page.locator('.sg-badge[data-pass="false"]')).toHaveCount(0);
  });
}

for (const theme of THEMES)
  test(`its text looks as a docs page's does, ${theme} theme`, async ({
    page,
  }) => {
    const look = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            font: `${s.fontWeight} ${s.fontSize}/${s.lineHeight} ${s.fontFamily}`,
            color: s.color,
            background: s.backgroundColor,
            padding: s.padding,
            underline: `${s.textDecorationLine} ${s.textDecorationThickness} ${s.textUnderlineOffset}`,
          };
        });
    await open(page, '/docs/cli/', theme);
    const docs = {
      text: await look('.sl-markdown-content > p'),
      code: await look('.sl-markdown-content > p > code'),
      link: await look('.sl-markdown-content > p > a'),
    };
    await page.goto('/style-guide/');
    expect(await look('.sg-note')).toEqual(docs.text);
    expect(await look('.sample-rules p')).toEqual(docs.text);
    expect(await look('.sg-note code')).toEqual(docs.code);
    expect(await look('.sg-note a')).toEqual(docs.link);
    // In a heading it is the heading's size, on the same ground.
    const { background, padding } = docs.code;
    expect(await look('.sample-rules h4 code')).toMatchObject({
      background,
      padding,
    });
  });

for (const width of [1280, 375]) {
  test(`no sample is wider than its panel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, '/style-guide/', 'dark');
    const wide = await page
      .locator('.sg-panel, .sg-main')
      .evaluateAll((all) =>
        all
          .filter((el) => el.scrollWidth > el.clientWidth)
          .map((el) => el.closest('[data-sg-story]')?.id ?? el.className),
      );
    expect(wide).toEqual([]);
  });
}

test('a sidebar link scrolls the content and leaves the toolbar in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, '/style-guide/', 'dark');
  const toolbar = page.locator('.sg-toolbar');
  for (const name of ['Logo colours', 'Navigation links', 'Contrast']) {
    await page.locator('.sg-nav').getByRole('link', { name }).click();
    await expect(
      page.getByRole('heading', { name, level: 3 }),
    ).toBeInViewport();
    expect((await toolbar.boundingBox())?.y, name).toBe(0);
  }
  // Nothing outside the kit's own scroll area can scroll.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    ),
  ).toBe(0);
});

test("the footer is level with the sidebar's links, each on one line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, '/style-guide/', 'dark');
  await page.locator('.sg-footer').scrollIntoViewIfNeeded();
  const links = await page.locator('.sg-links').boundingBox();
  const footer = await page.locator('.sg-footer').boundingBox();
  expect(footer?.y).toBeCloseTo(links?.y ?? -1, 0);
  expect(footer?.height).toBeCloseTo(links?.height ?? -1, 0);
  for (const row of ['.sample-links', '.sample-end'])
    expect(
      (await page.locator(row).boundingBox())?.height,
      row,
    ).toBeLessThanOrEqual(25);
});

test('the page switch changes the page and leaves the panels alone', async ({
  page,
}) => {
  await open(page, '/style-guide/', 'light');
  const ground = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  const before = await ground('.sg-panel[data-theme="light"]');
  // By its word, which is under the icon and part of what you press.
  const icon = await page
    .getByRole('switch', { name: 'Page Dark Theme' })
    .boundingBox();
  if (!icon) throw new Error('no page switch');
  await page.mouse.click(icon.x + icon.width / 2, icon.y + icon.height + 6);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await ground('.sg-panel[data-theme="light"]')).toBe(before);
  expect(await ground('.sg-panel[data-theme="dark"]')).not.toBe(before);
});

test("the lines between the sidebar's links stay as they are when a link lights up", async ({
  page,
}) => {
  await open(page, '/style-guide/', 'dark');
  const link = page.locator('.sample-links').getByRole('link').nth(1);
  const line = () =>
    link.evaluate(
      (el) =>
        getComputedStyle(el.parentElement as Element, '::before')
          .borderTopColor,
    );
  const colour = () => link.evaluate((el) => getComputedStyle(el).color);
  const [lineBefore, linkBefore] = [await line(), await colour()];
  await link.hover();
  await expect.poll(colour).not.toBe(linkBefore);
  expect(await line()).toBe(lineBefore);
  await page.mouse.move(0, 0);
  await expect.poll(colour).toBe(linkBefore);
  // By the keyboard, so that it gets its focus ring.
  await page.locator('.sample-links').getByRole('link').first().focus();
  await page.keyboard.press('Tab');
  await expect.poll(colour).not.toBe(linkBefore);
  expect(await line()).toBe(lineBefore);
});
