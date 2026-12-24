import { expect, test } from '@playwright/test';

// Docs, Rules and Core API are tabs above the sidebar's list, and the current
// one, the list and the page are one surface (src/styles/site.css).

const CURRENT = '.sidebar-content .starlight-sidebar-topics-current';

for (const theme of ['light', 'dark'] as const) {
  test(`the current tab joins the list and the page in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    for (const path of ['/docs/getting-started/', '/rules/', '/api/']) {
      await page.goto(path);
      const tab = await page.locator(CURRENT).evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          page: getComputedStyle(document.body).backgroundColor,
          edge: style.borderInlineEndWidth,
          underline: style.borderBlockEndWidth,
          right: el.getBoundingClientRect().right,
        };
      });
      expect(tab.background, path).toBe(tab.page);
      // No line towards the page; one below, under every tab.
      expect(tab.edge, path).toBe('0px');
      expect(tab.underline, path).toBe('1px');
      const pane = page.locator('.sidebar-pane');
      await expect(pane, path).toHaveCSS('background-color', tab.page);
      const box = await pane.boundingBox();
      expect(tab.right, path).toBe((box?.x ?? 0) + (box?.width ?? 0));
    }
  });
}

test('the tabs fill the space above the list and stay put as it scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/rules/');
  const tabs = page.locator('.sidebar-content > .starlight-sidebar-topics');
  const before = await tabs.boundingBox();
  const header = await page.locator('header.header').boundingBox();
  const pane = await page.locator('.sidebar-pane').boundingBox();
  if (!before || !header || !pane) throw new Error('sidebar not drawn');
  expect(before.y).toBe(header.height);
  expect(before.y + before.height).toBe(pane.y);

  const scrolled = await page.locator('.sidebar-pane').evaluate((el) => {
    el.scrollTop = 300;
    return el.scrollTop;
  });
  expect(scrolled).toBe(300);
  expect(await tabs.boundingBox()).toEqual(before);
});

test("the logo's mark and name line up with the tabs' icons and labels", async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  const box = async (selector: string) => {
    const found = await page.locator(selector).first().boundingBox();
    if (!found) throw new Error(`${selector} not drawn`);
    return found;
  };
  const mark = await box('header .site-title img');
  const cell = await box('.sidebar-content .starlight-sidebar-topics-icon');
  const icon = await box('.sidebar-content .starlight-sidebar-topics-icon svg');
  expect(Math.abs(mark.x - icon.x)).toBeLessThan(1);
  // The line beside the icon is under the end of the mark.
  expect(mark.x + mark.width).toBeCloseTo(cell.x + cell.width, 0);
  const name = await box('header .wordmark');
  const label = await box(
    '.sidebar-content .starlight-sidebar-topics a > div:last-child',
  );
  expect(Math.abs(name.x - label.x)).toBeLessThan(1);
});

test('the first tab is as tall as the section bar beside it on a narrower screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await page.goto('/docs/getting-started/');
  const tab = await page.locator(CURRENT).boundingBox();
  const bar = await page.locator('mobile-starlight-toc summary').boundingBox();
  if (!tab || !bar) throw new Error('tab or section bar not drawn');
  expect(tab.y).toBe(bar.y);
  expect(tab.height).toBe(bar.height);
});

test("each tab's icon is in a box as tall as the tab, from the window's edge", async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  const tabs = page.locator('.sidebar-content .starlight-sidebar-topics a');
  await expect(tabs).toHaveCount(3);
  for (const tab of await tabs.all()) {
    const outer = await tab.boundingBox();
    const cell = tab.locator('.starlight-sidebar-topics-icon');
    const box = await cell.boundingBox();
    if (!outer || !box) throw new Error('tab not drawn');
    expect(box.x).toBe(0);
    expect(box.y).toBe(outer.y);
    // All but the line under the tab.
    expect(box.height).toBe(outer.height - 1);
    await expect(cell).toHaveCSS('border-inline-end-width', '1px');
  }
});

test('hovering another tab does not fill its icon', async ({ page }) => {
  await page.goto('/docs/getting-started/');
  const tab = page.locator('.sidebar-content .starlight-sidebar-topics a', {
    hasText: 'Rules',
  });
  await tab.hover();
  await expect(tab.locator('.starlight-sidebar-topics-icon')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
});

test('the line under the title fades out before the tabs and reaches the far edge', async ({
  page,
}) => {
  await page.goto('/api/');
  const panel = page.locator('.content-panel + .content-panel').first();
  await expect(panel).toHaveCSS('border-top-width', '0px');
  // Clear at the start of the column, where the current tab meets it.
  await expect(panel).toHaveCSS(
    'background-image',
    /^linear-gradient\(to right, rgba\(0, 0, 0, 0\)/,
  );
  await expect(panel).toHaveCSS('background-size', '100% 1px');
  const box = await panel.boundingBox();
  const toc = await page.locator('.right-sidebar').boundingBox();
  if (!box || !toc) throw new Error('page not drawn');
  expect(box.x + box.width).toBeCloseTo(toc.x, 0);
});

test('on a phone the topics stay at the top of the menu as its list scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/rules/');
  await page.locator('button[popovertarget="starlight__sidebar"]').click();
  const topics = page.locator('.sidebar-content > .starlight-sidebar-topics');
  await expect(topics).toBeVisible();
  const { before, after, scrolled } = await topics.evaluate((el) => {
    let pane = el.parentElement;
    while (pane && pane.scrollHeight <= pane.clientHeight)
      pane = pane.parentElement;
    if (!pane) throw new Error('the menu does not scroll');
    pane.scrollTop = 0;
    const start = el.getBoundingClientRect().top;
    pane.scrollTop = 300;
    return {
      before: start,
      after: el.getBoundingClientRect().top,
      scrolled: pane.scrollTop,
    };
  });
  expect(scrolled).toBe(300);
  expect(after).toBe(before);
});
