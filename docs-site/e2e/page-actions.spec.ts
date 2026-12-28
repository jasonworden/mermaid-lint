import { expect, test } from '@playwright/test';

// "Copy page" and "View Markdown" under a page's title
// (src/components/PageActions.astro).

const PAGE = '/rules/duplicate-ids/';
const MARKDOWN = '/rules/duplicate-ids.md';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('Copy page copies the page’s Markdown and says so', async ({ page }) => {
  await page.goto(PAGE);
  const expected = await (await page.request.get(MARKDOWN)).text();
  expect(expected).toMatch(/^# duplicate-ids\n/);
  await page.getByRole('button', { name: 'Copy page' }).click();
  await expect(page.locator('page-actions [role="status"]')).toHaveText(
    'Copied',
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    expected,
  );
  // The label comes back, so the button can be used again.
  await expect(page.getByRole('button', { name: 'Copy page' })).toBeVisible();
});

test('a failed copy says so and leaves the clipboard alone', async ({
  page,
}) => {
  await page.goto(PAGE);
  await page.evaluate(() => navigator.clipboard.writeText('before'));
  await page.route(`**${MARKDOWN}`, (route) => route.fulfill({ status: 500 }));
  await page.getByRole('button', { name: 'Copy page' }).click();
  await expect(page.locator('page-actions [role="status"]')).toHaveText(
    'Copy failed',
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'before',
  );
});

test('View Markdown opens the page’s Markdown', async ({ page }) => {
  await page.goto(PAGE);
  await page.getByRole('link', { name: 'View Markdown' }).click();
  await page.waitForURL(`**${MARKDOWN}`);
  // Shown as text, not downloaded.
  await expect(page.locator('body')).toContainText('# duplicate-ids');
});

for (const width of [1600, 1280, 900, 390, 320]) {
  test(`both stand on the line under the title at ${width}px, and copying moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(PAGE);
    const phone = width < 800;
    const actions = page.locator('page-actions');
    const panel = await page
      .locator('.content-panel', { has: actions })
      .boundingBox();
    const title = await page.locator('h1').boundingBox();
    const link = page.getByRole('link', { name: 'View Markdown' });
    const button = actions.locator('button');
    const before = await link.boundingBox();
    const copy = await button.boundingBox();
    if (!panel || !title || !before || !copy) throw new Error('not laid out');
    expect(copy.y).toBeGreaterThanOrEqual(title.y + title.height);
    // One row, on the panel's bottom edge and up to its far side.
    expect(before.y).toBeCloseTo(copy.y, 0);
    expect(before.y + before.height).toBeCloseTo(panel.y + panel.height, 0);
    expect(before.x + before.width).toBeCloseTo(panel.x + panel.width, 0);
    // On a phone, two halves of the page, tall enough for a thumb.
    if (phone) {
      expect(copy.x).toBeCloseTo(0, 0);
      expect(Math.abs(copy.width - before.width)).toBeLessThan(2);
      expect(copy.height).toBeGreaterThanOrEqual(43);
    }
    await button.click();
    await expect(button).toHaveText('Copied');
    await expect(button.locator('.done')).toBeVisible();
    expect(await link.boundingBox()).toEqual(before);
    expect(await button.boundingBox()).toEqual(copy);
    // The longest label fits too.
    await page.route(`**${MARKDOWN}`, (route) =>
      route.fulfill({ status: 500 }),
    );
    await button.click();
    await expect(button).toHaveText('Copy failed');
    await expect(button.locator('.done')).toBeHidden();
    expect(await button.boundingBox()).toEqual(copy);
  });
}
