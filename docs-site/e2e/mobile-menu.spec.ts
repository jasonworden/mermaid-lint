import { expect, test } from '@playwright/test';

// The pages with no sidebar (the home page, the playground and the 404 page)
// get their own mobile menu (Header.astro), since Starlight's menu is the
// sidebar.
test.describe('mobile menu on pages with no sidebar', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ['/', '/playground/', '/no-such-page/']) {
    test(`opens and closes on ${path}`, async ({ page }) => {
      await page.goto(path);
      const button = page.locator('button[popovertarget="mermaid-lint-menu"]');
      const menu = page.locator('#mermaid-lint-menu');
      await expect(button).toBeVisible();
      await expect(menu).toBeHidden();

      await button.click();
      await expect(menu).toBeVisible();
      for (const [name, href] of [
        ['Docs', '/docs/getting-started/'],
        ['Rules', '/rules/'],
        ['Core API', '/api/'],
        ['Playground', '/playground/'],
        ['llms.txt', '/docs/ai-tools/#read-these-docs-from-an-ai-tool'],
      ]) {
        await expect(
          menu.getByRole('link', { name, exact: true }),
        ).toHaveAttribute('href', href);
      }

      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    });
  }

  test('leaves the docs pages to Starlight', async ({ page }) => {
    await page.goto('/docs/cli/');
    await expect(page.locator('#mermaid-lint-menu')).toHaveCount(0);
    await expect(
      page.locator('button[popovertarget="starlight__sidebar"]'),
    ).toBeVisible();
  });
});

test('hides the mobile menu on a desktop screen', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.locator('button[popovertarget="mermaid-lint-menu"]'),
  ).toBeHidden();
  await expect(page.locator('header .right-group')).toBeVisible();
});

test.describe('Docs link joined to the search box', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const path of ['/', '/playground/', '/no-such-page/']) {
    test(`is there on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(
        page.locator('header .search-group').getByRole('link', {
          name: 'Docs',
          exact: true,
        }),
      ).toHaveAttribute('href', '/docs/getting-started/');
    });
  }

  test('is not on a docs page, where the sidebar has the topics', async ({
    page,
  }) => {
    await page.goto('/docs/cli/');
    await expect(page.locator('header .search-group')).toHaveCount(0);
  });
});
