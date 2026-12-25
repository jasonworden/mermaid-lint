import { type Page, expect, test } from '@playwright/test';

// On pages with a sidebar, the sidebar's edge carries on up through the header
// (src/styles/site.css), and the logo has to fit beside it.

const DOCS = '/docs/getting-started/';

/** The divider's horizontal position, or null where the header has none. */
function dividerX(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const header = document.querySelector('header.header');
    if (!header) throw new Error('no header');
    const style = getComputedStyle(header, '::before');
    return style.content === 'none' ? null : Number.parseFloat(style.left);
  });
}

for (const width of [800, 1280]) {
  test(`the divider meets the sidebar and clears the logo at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(DOCS);
    const sidebar = await page.locator('.sidebar-pane').boundingBox();
    const logo = await page.locator('header .site-title').boundingBox();
    const search = await page
      .locator('header button[data-open-modal]')
      .boundingBox();
    if (!sidebar || !logo || !search)
      throw new Error('header or sidebar not drawn');
    const x = await dividerX(page);
    expect(x).toBe(sidebar.x + sidebar.width - 1);
    expect(logo.x + logo.width).toBeLessThan(sidebar.width - 8);
    expect(search.x).toBeCloseTo(sidebar.x + sidebar.width, 0);
  });
}

test('there is no divider without a sidebar beside the page', async ({
  page,
}) => {
  for (const path of ['/', '/playground/', '/no-such-page/']) {
    await page.goto(path);
    expect(await dividerX(page), path).toBeNull();
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(DOCS);
  expect(await dividerX(page)).toBeNull();
});

for (const width of [800, 1152, 1280, 1920]) {
  test(`search fills the header up to the buttons, from the text's edge, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(DOCS);
    const search = page.locator('header button[data-open-modal]');
    const box = await search.boundingBox();
    const icon = await search.locator('svg').first().boundingBox();
    const text = await page.locator('.sl-markdown-content').boundingBox();
    const buttons = await page.locator('header .right-group').boundingBox();
    const header = await page.locator('header.header').boundingBox();
    if (!box || !icon || !text || !buttons || !header)
      throw new Error('header or page not drawn');
    expect(Math.abs(icon.x - text.x)).toBeLessThan(1);
    expect(box.x + box.width).toBeCloseTo(buttons.x, 0);
    expect(box.y).toBe(0);
    expect(box.height).toBe(header.height - 1);

    // The far end opens search too, not just the label.
    await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
    await expect(page.locator('header dialog')).toBeVisible();
  });
}

// Starlight centers the text only from 72rem (1152px) up. Below that site.css does, and the header
// and the "On this page" bar follow it. The widths are on both sides of where the text gets to its
// full width, with and without the sidebar.
for (const path of [DOCS, '/']) {
  test(`the text is centered at every width (${path})`, async ({ page }) => {
    await page.goto(path);
    // A script writes the section being read into the bar.
    if (path !== '/')
      await expect(
        page.locator('mobile-starlight-toc .display-current'),
      ).not.toBeEmpty();
    for (const width of [375, 740, 776, 799, 800, 1000, 1100, 1130, 1151]) {
      await page.setViewportSize({ width, height: 900 });
      const gaps = await page.evaluate(() => {
        const box = (selector: string) => {
          const rect = [...document.querySelectorAll(selector)]
            .map((el) => el.getBoundingClientRect())
            .find(({ width }) => width > 0);
          if (!rect) throw new Error(`${selector} not drawn`);
          return rect;
        };
        const pane = box('.main-pane');
        const text = box('.sl-markdown-content');
        const hasBar = document.querySelector('mobile-starlight-toc') !== null;
        return {
          left: text.left - pane.left,
          right: pane.right - text.right,
          bar: hasBar
            ? box('mobile-starlight-toc .display-current').left - text.left
            : 0,
          search: box('header button[data-open-modal] svg').left - text.left,
        };
      });
      expect(
        Math.abs(gaps.left - gaps.right),
        `${width}px`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(gaps.bar),
        `"On this page" bar, ${width}px`,
      ).toBeLessThanOrEqual(1);
      // On a phone, and on a page with no sidebar, search is not over the text.
      if (width >= 800 && path !== '/') {
        expect(Math.abs(gaps.search), `search, ${width}px`).toBeLessThanOrEqual(
          1,
        );
      }
    }
  });
}

for (const width of [800, 1280]) {
  test(`without a sidebar, search runs up to the Docs button at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const search = page.locator('header button[data-open-modal]');
    const box = await search.boundingBox();
    // The label: the narrowest header has no shortcut after it.
    const label = await search.locator('span').first().boundingBox();
    const docs = await page.locator('header .docs-link').boundingBox();
    const buttons = await page.locator('header .right-group').boundingBox();
    if (!box || !label || !docs || !buttons)
      throw new Error('header not drawn');
    expect(label.x + label.width).toBeLessThan(box.x + box.width);
    expect(docs.x).toBeCloseTo(box.x + box.width, 0);
    expect(docs.x + docs.width).toBeCloseTo(buttons.x, 0);
  });
}

for (const width of [1152, 1280, 1920]) {
  test(`the header divides as the page does at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(DOCS);
    const text = await page.locator('.sl-markdown-content').boundingBox();
    const github = await page
      .locator('header .right-group .icon-link svg')
      .last()
      .boundingBox();
    const theme = await page
      .locator('header .right-group theme-toggle')
      .boundingBox();
    const toc = await page.locator('.right-sidebar').boundingBox();
    const button = await page
      .locator('header .right-group theme-toggle button')
      .boundingBox();
    const sun = await page
      .locator('header .right-group theme-toggle .sun')
      .boundingBox();
    const heading = await page.locator('.right-sidebar h2').boundingBox();
    if (!text || !github || !theme || !toc || !button || !sun || !heading)
      throw new Error('header or page not drawn');
    expect(github.x + github.width).toBeCloseTo(text.x + text.width, 0);
    expect(theme.x).toBeCloseTo(toc.x, 0);
    expect(theme.x + theme.width).toBeCloseTo(width, 0);
    // Only the icon and the padding around it can be pressed, not the whole
    // column's width.
    expect(button.x).toBeCloseTo(theme.x + 1, 0);
    expect(button.width).toBeLessThan(80);
    expect(Math.abs(sun.x - heading.x)).toBeLessThanOrEqual(3);
  });
}

for (const width of [800, 900, 1152, 1280]) {
  test(`the header's boxes fill its height, evenly padded, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', DOCS]) {
      await page.goto(path);
      const header = await page.locator('header.header').boundingBox();
      const boxes = page.locator(
        'header :is(.header-button, .right-group .icon-link, .right-group theme-toggle button):visible',
      );
      // npm is the first to go as the window narrows.
      const npm = width >= (path === '/' ? 992 : 928);
      expect(await boxes.count(), path).toBe(
        (path === '/' ? 5 : 4) + (npm ? 1 : 0),
      );
      for (const box of await boxes.all()) {
        const rect = await box.boundingBox();
        expect(rect?.y, path).toBe(0);
        expect(rect?.height, path).toBe((header?.height ?? 0) - 1);
        // Over "On this page" the theme switch is as wide as the column.
        const isSwitch = (await box.getAttribute('role')) === 'switch';
        if (isSwitch && path === DOCS && width >= 1152) continue;
        const [start, end] = await box.evaluate((el) => {
          const { left, right } = el.getBoundingClientRect();
          // Its icon and its own text; the screen reader's label is in a <span>.
          const drawn = [...el.childNodes].flatMap((node) => {
            if (!(node instanceof SVGElement || node instanceof Text))
              return [];
            const range = document.createRange();
            range.selectNode(node);
            return [...range.getClientRects()].filter((r) => r.width > 0);
          });
          return [
            Math.min(...drawn.map((r) => r.left)) - left,
            right - Math.max(...drawn.map((r) => r.right)),
          ];
        });
        expect(Math.abs(start - end), `${path}: ${start}, ${end}`).toBeLessThan(
          2,
        );
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
}

test('under the pointer the theme switch brightens but its box is not filled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(DOCS);
  const button = page.locator('header .right-group theme-toggle button');
  const colour = () => button.evaluate((el) => getComputedStyle(el).color);
  const rest = await colour();
  await button.hover();
  await expect.poll(colour).not.toBe(rest);
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('the logo stays put between the home page and the docs', async ({
  page,
}) => {
  for (const path of ['/', DOCS]) {
    await page.goto(path);
    const logo = await page.locator('header .site-title').boundingBox();
    expect(logo?.x, path).toBe(24);
  }
});

test('as the window narrows the header stays roomy, and nothing collides', async ({
  page,
}) => {
  for (const path of ['/', DOCS]) {
    await page.goto(path);
    // Linux and Windows draw the labels wider than macOS does.
    if (process.platform === 'darwin') {
      await page.addStyleTag({
        content:
          'header :is(.header-button, button[data-open-modal]) { letter-spacing: 0.25px; }',
      });
    }
    for (let width = 800; width <= 1312; width += 16) {
      await page.setViewportSize({ width, height: 600 });
      const at = `${path} at ${width}px`;
      const drawn = await page.evaluate(() => {
        const rect = (el: Element) => el.getBoundingClientRect();
        const shown = (selector: string) =>
          [...document.querySelectorAll(selector)].filter(
            (el) => rect(el).width > 0,
          );
        const wordmark = document.querySelector('header .wordmark');
        const search = shown(
          'header button[data-open-modal] > :is(svg, span, kbd)',
        );
        const links = shown(
          'header :is(.header-button, .right-group .icon-link)',
        );
        return {
          searchEnd: Math.max(...search.map((el) => rect(el).right)),
          linksStart: Math.min(...links.map((el) => rect(el).left)),
          padding: links.map((el) =>
            Number.parseFloat(getComputedStyle(el).paddingInlineStart),
          ),
          glyphs: shown('header .header-button svg').length,
          buttons: shown('header .header-button').length,
          clipped: wordmark
            ? wordmark.scrollWidth - wordmark.clientWidth
            : Number.NaN,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      // Beside a sidebar the key is at the far end of search's box, with the
      // box's padding after it.
      expect(drawn.linksStart - drawn.searchEnd, at).toBeGreaterThanOrEqual(16);
      expect(Math.min(...drawn.padding), at).toBeGreaterThanOrEqual(16);
      expect(drawn.glyphs, at).toBe(drawn.buttons);
      expect(drawn.clipped, at).toBeLessThanOrEqual(1);
      expect(drawn.overflow, at).toBeLessThanOrEqual(0);
    }
  }
});
