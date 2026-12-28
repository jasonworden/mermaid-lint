import { expect, type Page, test } from '@playwright/test';

// The style guide shows both themes at once, which nothing else on the site
// does: each panel must have its own theme's colors, whichever the page has.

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

/** Every color token of the site, as drawn inside an element. */
const colorsOf = (page: Page, selector: string) =>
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
      const colors: Record<string, Rgba> = {};
      for (const name of names) {
        probe.style.color = `var(${name})`;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(probe).color;
        ctx.fillRect(0, 0, 1, 1);
        colors[name] = [...ctx.getImageData(0, 0, 1, 1).data] as Rgba;
      }
      probe.remove();
      return colors;
    });

/** The tokens that differ by more than rounding: built CSS holds rounded hex. */
const differing = (a: Record<string, Rgba>, b: Record<string, Rgba>) =>
  Object.keys(a).filter((name) =>
    a[name]?.some((v, i) => Math.abs(v - (b[name]?.[i] ?? 999)) > 2),
  );

for (const theme of THEMES) {
  test(`each panel has its own theme's colors on a ${theme} page`, async ({
    page,
  }) => {
    await open(page, '/style-guide/', theme);
    // A story's panel, not a palette's cell or strip: a token that a theme lacks is read as the text
    // color around it, and a palette's heading cell has a quieter one than the page.
    const story = ':not(.sg-palette-cell, .sg-palette-strip)';
    const light = await colorsOf(page, `.sg-panel[data-theme="light"]${story}`);
    const dark = await colorsOf(page, `.sg-panel[data-theme="dark"]${story}`);
    expect(differing(light, dark).length).toBeGreaterThan(20);

    // What a page that is all one theme has on :root.
    for (const [name, panel] of Object.entries({ light, dark })) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, name);
      expect(differing(panel, await colorsOf(page, 'body')), name).toEqual([]);
    }
  });

  test(`every color has the contrast it needs, ${theme} page`, async ({
    page,
  }) => {
    await open(page, '/style-guide/', theme);
    // A badge, or a number in a palette.
    const measured = ':is(.sg-badge, .sg-ratio)';
    expect(await page.locator(measured).count()).toBeGreaterThan(20);
    await expect(page.locator(`${measured}:not([data-pass])`)).toHaveCount(0);
    await expect(page.locator(`${measured}[data-pass="false"]`)).toHaveCount(0);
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
      // Not a palette's theme names, which a narrow palette hides from the eye and clips to a pixel.
      .locator('.sg-panel:not(.sg-palette-label), .sg-main')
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
  for (const name of ['Logo colors', 'Navigation links', 'Contrast']) {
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

test('the footer is level with the end of the sidebar, each on one line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, '/style-guide/', 'dark');
  await page.locator('.sg-footer').scrollIntoViewIfNeeded();
  const end = await page.locator('.sg-sidebar-end').boundingBox();
  const footer = await page.locator('.sg-footer').boundingBox();
  expect(footer?.y).toBeCloseTo(end?.y ?? -1, 0);
  expect(footer?.height).toBeCloseTo(end?.height ?? -1, 0);
  const [home, word] = await Promise.all(
    ['.sample-home', '.sample-page-toggle'].map((part) =>
      page.locator(part).boundingBox(),
    ),
  );
  const middle = (box: typeof home) => (box ? box.y + box.height / 2 : -1);
  expect(middle(word)).toBeCloseTo(middle(home), 0);
  for (const row of ['.sample-home', '.sample-end'])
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
  // By its word, which is before the icon and part of what you press.
  const icon = await page
    .getByRole('switch', { name: 'Page Dark Theme' })
    .boundingBox();
  if (!icon) throw new Error('no page switch');
  await page.mouse.click(icon.x - 8, icon.y + icon.height / 2);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await ground('.sg-panel[data-theme="light"]')).toBe(before);
  expect(await ground('.sg-panel[data-theme="dark"]')).not.toBe(before);
});
