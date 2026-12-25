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

for (const theme of ['light', 'dark'] as const) {
  test(`a section's title is a label on the page's background, hovered or not, in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/docs/getting-started/');
    const body = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    // Not the section the current page is in, whose row is not tinted either.
    const title = page.locator('.sidebar-content .top-level summary').nth(1);
    const label = title.locator('.large');
    await expect(label).toHaveCSS('text-transform', 'uppercase');
    await expect(title).toHaveCSS('background-color', body);
    const plain = await label.evaluate((el) => getComputedStyle(el).color);
    await title.hover();
    await expect(title).toHaveCSS('background-color', body);
    await expect(label).not.toHaveCSS('color', plain);
  });
}

test('the line between two sections is as long as the text, and the first section has none', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  const sections = page.locator('.sidebar-content .top-level > li');
  const line = (index: number) =>
    sections.nth(index).evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      return {
        drawn: style.content !== 'none' && style.display !== 'none',
        width: Number.parseFloat(style.width),
        thickness: style.borderBlockStartWidth,
        row: el.getBoundingClientRect().width,
      };
    });
  expect((await line(0)).drawn).toBe(false);
  const second = await line(1);
  expect(second.drawn).toBe(true);
  expect(second.thickness).toBe('1px');
  // The row's padding at each end: 1.5rem.
  expect(second.width).toBe(second.row - 48);
});

test("no line stands under a link that is a row of its own, the Rules' index", async ({
  page,
}) => {
  await page.goto('/rules/');
  const sections = page.locator('.sidebar-content .top-level > li');
  await expect(sections.first().locator('> a')).toHaveAttribute(
    'aria-current',
    'page',
  );
  const drawn = (index: number) =>
    sections
      .nth(index)
      .evaluate((el) => getComputedStyle(el, '::before').display !== 'none');
  expect(await drawn(1)).toBe(false);
  expect(await drawn(2)).toBe(true);
});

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
  const title = await boxOf(section.locator('summary').first());
  for (let i = 7; i >= 0; i--) {
    await page.keyboard.press('Shift+Tab');
    await expect(links.nth(i)).toBeFocused();
    expect((await boxOf(links.nth(i))).y, `link ${i}`).toBeGreaterThanOrEqual(
      title.y + title.height,
    );
  }
});

test("opening a page far down the list shows its link below the section's title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/rules/');
  const last = page.locator('.sidebar-content .top-level ul a').last();
  await page.goto((await last.getAttribute('href')) ?? '');
  const link = page.locator('.sidebar-content [aria-current="page"]');
  expect((await boxOf(link)).y).toBeLessThan(600);

  // Starlight restores the list's scroll position. Leave the link just under
  // where the title sticks, so that only the title hides it, and load again.
  const pane = page.locator('.sidebar-pane');
  const row = page.locator('.sidebar-content .top-level > li').nth(1);
  const middle = row.locator('a').nth(4);
  await page.goto((await middle.getAttribute('href')) ?? '');
  await link.evaluate((el) => {
    const scroller = el.closest('.sidebar-pane');
    if (!scroller) throw new Error('no pane');
    scroller.scrollTop +=
      el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 6;
  });
  const left = await pane.evaluate((el) => el.scrollTop);
  await page.reload();
  expect(await pane.evaluate((el) => el.scrollTop)).not.toBe(left);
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

test("the current page's row stays put under the pointer, in a nested group too", async ({
  page,
}) => {
  await page.goto('/api/functions/lintmarkdown/');
  const current = page.locator('.sidebar-content [aria-current="page"]');
  const label = current.locator('span').first();
  const { x } = await boxOf(label);
  await current.hover();
  expect((await boxOf(label)).x).toBe(x);
});

test("on a phone no row shows beside the menu's bottom row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/rules/');
  await page.locator('button[popovertarget="starlight__sidebar"]').click();
  const bottom = await boxOf(
    page.locator('.sidebar-content > :has(> .mobile-preferences)'),
  );
  expect(bottom.x).toBe(0);
  expect(bottom.width).toBeCloseTo(
    await endOf(page.locator('.sidebar-pane')),
    0,
  );
});
