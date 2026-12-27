import { expect, test } from '@playwright/test';

// "Copy for LLM" and "View as Markdown" under a page's title
// (src/components/PageActions.astro).

const PAGE = '/rules/duplicate-ids/';
const MARKDOWN = '/rules/duplicate-ids.md';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('Copy for LLM copies the page’s Markdown and says so', async ({
  page,
}) => {
  await page.goto(PAGE);
  const expected = await (await page.request.get(MARKDOWN)).text();
  expect(expected).toMatch(/^# duplicate-ids\n/);
  await page.getByRole('button', { name: 'Copy for LLM' }).click();
  await expect(page.locator('page-actions [role="status"]')).toHaveText(
    'Copied',
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    expected,
  );
  // The label comes back, so the button can be used again.
  await expect(
    page.getByRole('button', { name: 'Copy for LLM' }),
  ).toBeVisible();
});

test('a failed copy says so and leaves the clipboard alone', async ({
  page,
}) => {
  await page.goto(PAGE);
  await page.evaluate(() => navigator.clipboard.writeText('before'));
  await page.route(`**${MARKDOWN}`, (route) => route.fulfill({ status: 500 }));
  await page.getByRole('button', { name: 'Copy for LLM' }).click();
  await expect(page.locator('page-actions [role="status"]')).toHaveText(
    'Copy failed',
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'before',
  );
});

test('View as Markdown opens the page’s Markdown', async ({ page }) => {
  await page.goto(PAGE);
  await page.getByRole('link', { name: 'View as Markdown' }).click();
  await page.waitForURL(`**${MARKDOWN}`);
  // Shown as text, not downloaded.
  await expect(page.locator('body')).toContainText('# duplicate-ids');
});

for (const width of [1280, 320]) {
  test(`both fit under the title at ${width}px, and copying moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(PAGE);
    const title = await page.locator('h1').boundingBox();
    const link = page.getByRole('link', { name: 'View as Markdown' });
    const button = page.locator('page-actions button');
    const before = await link.boundingBox();
    const copy = await button.boundingBox();
    if (!title || !before || !copy) throw new Error('not laid out');
    expect(copy.y).toBeGreaterThanOrEqual(title.y + title.height);
    expect(before.x + before.width).toBeLessThanOrEqual(width);
    // One row, also on the narrowest phone.
    expect(Math.abs(before.y - copy.y)).toBeLessThan(2);
    await button.click();
    await expect(button).toHaveText('Copied');
    expect(await link.boundingBox()).toEqual(before);
  });
}
