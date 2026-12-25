import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page, expect, test } from '@playwright/test';

// The search dialog is rows from edge to edge: the field at the top, which
// stays put, and "Load more results" at the end (src/styles/site.css). Its
// markup is Pagefind's, so a Starlight or Pagefind bump can break the styles.

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} not drawn`);
  return box;
}

/** Opens the dialog and searches for a word with more than one page of results. */
async function search(page: Page) {
  await page.goto('/docs/getting-started/');
  // Pagefind draws the field once the browser is idle.
  await expect(page.locator('.pagefind-ui__search-input')).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  await page.locator('.pagefind-ui__search-input').fill('config');
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
}

for (const { name, viewport } of [
  { name: 'a desktop', viewport: { width: 1280, height: 800 } },
  { name: 'a phone', viewport: { width: 375, height: 812 } },
]) {
  test(`the field stays put and the last row reaches both edges on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await search(page);
    const field = page.locator('.pagefind-ui__search-input');
    const more = page.locator('.pagefind-ui__button');
    const results = page.locator('.pagefind-ui__result');
    const before = await boxOf(field);
    const count = await results.count();

    await more.scrollIntoViewIfNeeded();
    expect(await boxOf(field)).toEqual(before);

    const frame = await boxOf(page.locator('.dialog-frame'));
    const row = await boxOf(more);
    expect(row.x).toBeCloseTo(frame.x, 0);
    // Less a scrollbar, where one takes up room.
    const width = await page
      .locator('.pagefind-ui__drawer')
      .evaluate((el) => el.clientWidth);
    expect(row.width).toBeCloseTo(width, 0);

    await more.click();
    await expect.poll(() => results.count()).toBeGreaterThan(count);
  });
}

test('the dialog does not flash small while it searches again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await search(page);
  const dialog = page.locator('site-search dialog');
  const { height } = await boxOf(dialog);
  // Hold the next query open, to look at the dialog while it runs.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/pagefind/**', async (route) => {
    await held;
    await route.continue();
  });
  await page.locator('.pagefind-ui__search-input').fill('sequence');
  await expect(page.locator('.pagefind-ui__results')).toHaveCount(0);
  expect((await boxOf(dialog)).height).toBe(height);
  release();
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
});

test('matched words are highlighted in the results', async ({ page }) => {
  await search(page);
  const mark = page.locator('.pagefind-ui__result-excerpt mark').first();
  await expect(mark).toBeVisible();
  await expect(mark).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('on a phone, clear and Cancel do not overlap', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await search(page);
  const clear = await boxOf(page.locator('.pagefind-ui__search-clear'));
  const cancel = await boxOf(page.locator('button[data-close-modal]'));
  expect(clear.x + clear.width).toBeLessThanOrEqual(cancel.x);
});

test('pages to start from show until something is typed', async ({ page }) => {
  await page.goto('/docs/getting-started/');
  const field = page.locator('.pagefind-ui__search-input');
  await expect(field).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  const start = page.getByRole('navigation', { name: 'Start here' });
  await expect(start).toBeVisible();
  // Straight from the field to the list: the clear button is not there yet.
  await expect(field).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(start.getByRole('link').first()).toBeFocused();

  const links = await start.getByRole('link').all();
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    const href = await link.getAttribute('href');
    expect((await page.request.get(href ?? '')).status(), `${href}`).toBe(200);
  }

  await field.fill('config');
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
  await expect(start).toBeHidden();
  await page.locator('.pagefind-ui__search-clear').click();
  await expect(start).toBeVisible();

  await start.getByRole('link', { name: 'Configuration' }).click();
  await expect(page).toHaveURL('/docs/configuration/');
});

for (const { name, viewport } of [
  { name: 'a phone on its side', viewport: { width: 667, height: 340 } },
  { name: 'a short window', viewport: { width: 1000, height: 320 } },
]) {
  test(`the pages to start from stay below the field on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/docs/getting-started/');
    const field = page.locator('.pagefind-ui__search-input');
    await expect(field).toBeAttached();
    await page.locator('button[data-open-modal]').click();
    const start = page.locator('.search-start');
    const { y, height } = await boxOf(field);
    const top = (await boxOf(start)).y;
    expect(top).toBeGreaterThanOrEqual(y + height);
    // And before Pagefind has drawn the field, they are already there.
    await page.locator('.pagefind-ui').evaluate((el) => el.remove());
    expect((await boxOf(start)).y).toBe(top);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds no violations in the dialog, ${theme} theme`, async ({
    page,
  }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('starlight-theme', t);
    }, theme);
    await search(page);
    const axe = () =>
      new AxeBuilder({ page })
        .include('site-search dialog')
        // Pagefind names its field with a title and a placeholder only.
        .disableRules(['label-title-only'])
        .analyze();
    expect((await axe()).violations).toEqual([]);
    // And before a search.
    await page.locator('.pagefind-ui__search-clear').click();
    await expect(page.locator('.search-start')).toBeVisible();
    expect((await axe()).violations).toEqual([]);
  });
}
