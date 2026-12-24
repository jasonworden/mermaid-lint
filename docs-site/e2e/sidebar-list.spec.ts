import { type Locator, expect, test } from '@playwright/test';

// The list under the topics is rows from edge to edge, to match the tabs above
// it (src/styles/site.css).

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} not drawn`);
  return box;
}

/** Where the rows end: the pane's edge, or its scrollbar where one takes up room. */
function endOf(pane: Locator) {
  return pane.evaluate((el) => {
    const bar = el.scrollHeight > el.clientHeight;
    const line = Number.parseFloat(getComputedStyle(el).borderInlineEndWidth);
    const { left, right } = el.getBoundingClientRect();
    return bar ? left + el.clientWidth : right - line;
  });
}

for (const path of ['/docs/getting-started/', '/rules/', '/api/']) {
  test(`rows run from edge to edge and start under the logo on ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    const mark = await boxOf(page.locator('header .site-title img'));
    const pane = await boxOf(page.locator('.sidebar-pane'));
    const end = await endOf(page.locator('.sidebar-pane'));
    const list = page.locator('.sidebar-content .top-level').first();
    const current = list.locator('[aria-current="page"]');
    const title = list.locator('> li > details > summary').first();
    for (const row of [current, title]) {
      const box = await boxOf(row);
      expect(box.x).toBe(pane.x);
      expect(box.x + box.width).toBeCloseTo(end, 0);
      const label = await boxOf(row.locator('span').first());
      expect(Math.abs(label.x - mark.x)).toBeLessThan(1);
    }
    expect((await boxOf(title)).height).toBeGreaterThanOrEqual(44);
    await expect(current).toHaveCSS('border-inline-start-width', '3px');
  });
}

test("a section's title stays in view while its links scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/rules/');
  const pane = page.locator('.sidebar-pane');
  const title = page.locator('.sidebar-content .top-level summary').first();
  await pane.evaluate((el) => {
    el.scrollTop = 200;
  });
  expect((await boxOf(title)).y).toBe((await boxOf(pane)).y);
});

test("a focused link is not left under its section's title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/rules/');
  const pane = page.locator('.sidebar-pane');
  const section = page.locator('.sidebar-content .top-level > li').nth(1);
  const links = section.locator('a');
  await pane.evaluate((el) => {
    el.scrollTop = 260;
  });
  // Back up to a link that has scrolled away.
  await links.nth(8).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+Tab');
  await expect(links.nth(2)).toBeFocused();
  const title = await boxOf(section.locator('summary').first());
  expect((await boxOf(links.nth(2))).y).toBeGreaterThanOrEqual(
    title.y + title.height,
  );
});

test("opening a page far down the list shows its link below the section's title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/rules/');
  const last = page.locator('.sidebar-content .top-level ul a').last();
  await page.goto((await last.getAttribute('href')) ?? '');
  const link = page.locator('.sidebar-content [aria-current="page"]');
  const title = await boxOf(
    page
      .locator('.sidebar-content .top-level > li')
      .filter({ has: page.locator('[aria-current="page"]') })
      .locator('summary')
      .first(),
  );
  const box = await boxOf(link);
  expect(box.y).toBeGreaterThanOrEqual(title.y + title.height);
  expect(box.y + box.height).toBeLessThanOrEqual(600);
});

test("on a phone the rows fill the menu's width, right under the topics", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/docs/getting-started/');
  await page.locator('button[popovertarget="starlight__sidebar"]').click();
  const title = await boxOf(
    page.locator('.sidebar-content .top-level summary').first(),
  );
  const topics = await boxOf(
    page.locator('.sidebar-content > .starlight-sidebar-topics'),
  );
  expect(title.x).toBe(0);
  expect(title.width).toBeCloseTo(
    await endOf(page.locator('.sidebar-pane')),
    0,
  );
  expect(title.y).toBeCloseTo(topics.y + topics.height, 0);
});

test("on a phone a group's title inside a section is as large as the links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/api/');
  await page.locator('button[popovertarget="starlight__sidebar"]').click();
  const group = page.locator('.sidebar-content .top-level ul details').first();
  const size = (row: Locator) =>
    row.evaluate((el) => getComputedStyle(el).fontSize);
  expect(await size(group.locator('.large'))).toBe(
    await size(group.locator('a').first()),
  );
});
